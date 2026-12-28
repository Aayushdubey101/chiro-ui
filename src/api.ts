import { DEMO_CONFIG, DEMO_HISTORY, DEMO_MODELS, DEMO_STATS, runDemoQuery } from "./demo";
import type { HealthStatus, HistoryRecord, JsonRecord, MCPServerItem, MCPToolItem, MemorySearchResultItem, MemoryStatusData, ModelRecord, ModelsStatus, ProjectData, ProjectExecutionRecord, ProjectSourceRecord, ProviderStatus, QueryOptions, RunErrorInfo, RunOutcome, RunSummary, RunTask, SearchResponseData, SearchResultItem, StreamEvent, WorkspaceItem, WorkspaceKind } from "./types";
import { asArray, asNumber, asRecord, asText } from "./types";
import { csrfHeaders } from "@/auth/csrf";

/** Backend/proxy error with the structured fields the backend sends (code, hint, pull commands, providers). */
export class ApiError extends Error {
  status?: number;
  code?: string;
  hint?: string;
  providers?: string[];
  pullCommands?: string[];
  errors?: string[];
  constructor(message: string, extra: { status?: number; code?: string; hint?: string; providers?: string[]; pullCommands?: string[]; errors?: string[] } = {}) {
    super(message);
    this.name = "ApiError";
    Object.assign(this, extra);
  }
}

// Optional credentials: no login screen yet, but a token/API key placed in sessionStorage is attached.
const TOKEN_KEY = "chiro.auth.token";
const API_KEY_KEY = "chiro.auth.api-key";

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  try {
    const token = window.sessionStorage.getItem(TOKEN_KEY);
    const apiKey = window.sessionStorage.getItem(API_KEY_KEY);
    if (token) headers.Authorization = `Bearer ${token}`;
    if (apiKey) headers["X-API-Key"] = apiKey;
  } catch {
    // storage unavailable: send no credentials
  }
  return headers;
}

async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(input, { ...init, headers: { ...authHeaders(), ...csrfHeaders(), ...(init.headers as Record<string, string> | undefined) } });
  // A 401 on a data call means the server session ended: drop the UI back to the login screen.
  if (response.status === 401) window.dispatchEvent(new Event("chiro:session-expired"));
  return response;
}

async function failure(response: Response, fallback: string): Promise<ApiError> {
  let message = fallback;
  const extra: ConstructorParameters<typeof ApiError>[1] = { status: response.status };
  try {
    const body = asRecord(await response.json());
    const detail = body.detail;
    if (typeof detail === "string") message = detail;
    else if (detail && typeof detail === "object") {
      const d = asRecord(detail);
      if (typeof d.message === "string") message = d.message;
      if (typeof d.code === "string") extra.code = d.code;
      if (typeof d.hint === "string") extra.hint = d.hint;
      extra.providers = asArray(d.providers).map(String);
      extra.pullCommands = asArray(d.pull_commands).map(String);
      if (Array.isArray(d.errors)) extra.errors = d.errors.map(String);
    } else if (typeof body.error === "string") message = body.error;
  } catch {
    // not JSON: keep the fallback
  }
  return new ApiError(message, extra);
}

async function readJson(path: string, signal?: AbortSignal): Promise<unknown> {
  const response = await apiFetch(path, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw await failure(response, `Request failed (${response.status}) for ${path}`);
  return response.json();
}

export async function getHealth(signal?: AbortSignal): Promise<HealthStatus> {
  try {
    const data = asRecord(await readJson("/api/health", signal));
    return {
      connected: data.connected === true,
      demoMode: data.demoMode === true,
      message: typeof data.message === "string" ? data.message : undefined,
      checkedAt: typeof data.checkedAt === "string" ? data.checkedAt : undefined,
    };
  } catch (error) {
    return { connected: false, demoMode: false, message: error instanceof Error ? error.message : "Health check failed" };
  }
}

function firstPresent(record: JsonRecord, keys: string[]): unknown {
  for (const key of keys) if (record[key] !== undefined && record[key] !== null) return record[key];
  return undefined;
}

function toCapabilities(value: unknown): Record<string, number> {
  const record = asRecord(value);
  return Object.fromEntries(Object.entries(record).flatMap(([key, raw]) => {
    const score = asNumber(raw);
    return score === undefined ? [] : [[key, score]];
  }));
}

function normalizeModel(value: unknown, index: number): ModelRecord {
  const row = asRecord(value);
  const capabilities = firstPresent(row, ["capabilities", "capability_scores", "scores"]);
  return {
    id: asText(firstPresent(row, ["id", "model", "name"]), `model-${index + 1}`),
    provider: asText(firstPresent(row, ["provider", "provider_name"]), "Unknown provider"),
    backend: asText(firstPresent(row, ["backend", "runtime"]), "—"),
    loaded: firstPresent(row, ["loaded", "is_loaded"]) === true,
    isApi: firstPresent(row, ["is_api", "isApi"]) === true,
    role: asText(firstPresent(row, ["role_hint", "role"]), "—"),
    contextLength: asNumber(firstPresent(row, ["context_length", "contextLength"])),
    costPer1k: asNumber(firstPresent(row, ["cost_per_1k_tokens", "cost_per_1k", "costPer1k"])),
    vramGb: asNumber(firstPresent(row, ["vram_gb", "vramGb"])),
    avgLatencyMs: asNumber(firstPresent(row, ["avg_latency_ms", "avgLatencyMs"])),
    routingExcluded: firstPresent(row, ["routing_excluded", "routingExcluded"]) === true,
    capabilities: toCapabilities(capabilities),
    installed: typeof row.installed === "boolean" ? row.installed : null,
    available: typeof row.available === "boolean" ? row.available : undefined,
    keyStatus: typeof row.key_status === "string" ? row.key_status : undefined,
    unavailableReason: typeof row.unavailable_reason === "string" ? row.unavailable_reason : null,
    pullCommand: typeof row.pull_command === "string" ? row.pull_command : null,
    raw: row,
  };
}

function normalizeProvider(value: unknown): ProviderStatus {
  const row = asRecord(value);
  return {
    id: asText(row.id, "unknown"),
    kind: row.kind === "local" ? "local" : "cloud",
    keyEnv: typeof row.key_env === "string" ? row.key_env : null,
    keyStatus: asText(row.key_status, "n/a"),
    available: row.available === true,
    reachable: typeof row.reachable === "boolean" ? row.reachable : null,
    modelIds: asArray(row.model_ids).map(String),
  };
}

/** GET /models with installed/key status, active mode and Ollama reachability (backend B1). */
export async function loadModelsStatus(demoMode: boolean, signal?: AbortSignal): Promise<ModelsStatus> {
  if (demoMode) {
    return { models: DEMO_MODELS, llmMode: "demo", allowOllama: true, allowCloud: true, parallelEnabled: true, authEnabled: false, localNetworkTools: false, ollamaReachable: null, installedOllama: [], providers: [], missingLocal: [] };
  }
  const data = asRecord(await readJson("/api/models", signal));
  const ollama = asRecord(data.ollama);
  return {
    models: extractArray(data, ["models", "items", "data"]).map(normalizeModel),
    llmMode: asText(data.llm_mode, "unknown"),
    allowOllama: data.allow_ollama !== false,
    allowCloud: data.allow_cloud === true,
    parallelEnabled: data.parallel_execution_enabled !== false,
    authEnabled: data.auth_enabled === true,
    localNetworkTools: data.local_network_tools === true,
    ollamaReachable: typeof ollama.reachable === "boolean" ? ollama.reachable : null,
    installedOllama: asArray(ollama.installed).map(String),
    providers: asArray(data.providers).map(normalizeProvider),
    missingLocal: asArray(data.missing_local).map((item) => {
      const row = asRecord(item);
      return { id: asText(row.id, ""), ollamaName: asText(row.ollama_name, ""), pullCommand: asText(row.pull_command, "") };
    }),
  };
}

function parseErrorInfo(value: unknown): RunErrorInfo | null {
  const row = asRecord(value);
  if (typeof row.code !== "string") return null;
  return {
    code: row.code,
    provider: typeof row.provider === "string" ? row.provider : null,
    message: asText(row.message, ""),
    hint: typeof row.hint === "string" ? row.hint : null,
    task_id: typeof row.task_id === "string" ? row.task_id : undefined,
  };
}

/** Normalizes the backend `run` summary (same shape for all four query endpoints and the stream's `done`). */
export function parseRun(value: unknown): RunSummary | undefined {
  const row = asRecord(value);
  if (!Array.isArray(row.tasks) || typeof row.execution_id !== "string") return undefined;
  const tasks: RunTask[] = row.tasks.map((item) => {
    const t = asRecord(item);
    return {
      id: asText(t.id, "task"),
      description: asText(t.description, ""),
      agent: typeof t.agent === "string" ? t.agent : null,
      model: typeof t.model === "string" ? t.model : null,
      provider: typeof t.provider === "string" ? t.provider : null,
      status: asText(t.status, "UNKNOWN"),
      latencyMs: asNumber(t.latency_ms),
      attempts: asNumber(t.attempts) ?? 1,
      fallback: t.fallback === true,
      excludedModels: asArray(t.excluded_models).map(String),
      error: typeof t.error === "string" ? t.error : null,
      errorInfo: parseErrorInfo(t.error_info),
      dependsOn: asArray(t.depends_on).map(String),
      group: asNumber(t.group) ?? null,
    };
  });
  const outcomes = ["completed", "completed_with_notes", "partial", "failed"];
  const quality = asRecord(row.quality);
  return {
    outcome: typeof row.outcome === "string" && outcomes.includes(row.outcome) ? (row.outcome as RunOutcome) : null,
    outcomeReason: typeof row.outcome_reason === "string" ? row.outcome_reason : null,
    quality: typeof quality.state === "string" ? { state: quality.state, score: asNumber(quality.score) ?? null, summary: asText(quality.summary, "") } : null,
    stages: Array.isArray(row.stages) ? row.stages.map((s) => {
      const r = asRecord(s);
      return { id: asText(r.id, ""), status: asText(r.status, "not_run"), durationMs: asNumber(r.duration_ms) ?? null, attempts: asNumber(r.attempts) ?? null, note: typeof r.note === "string" ? r.note : null };
    }) : null,
    executionId: row.execution_id,
    projectId: asText(row.project_id, "default"),
    executionMode: asText(row.execution_mode, "chat"),
    providerPolicy: asText(row.provider_policy, "hybrid"),
    executionStrategy: asText(row.execution_strategy, "sequential"),
    durationMs: asNumber(row.duration_ms),
    finalResponse: typeof row.final_response === "string" ? row.final_response : null,
    validationPassed: typeof row.validation_passed === "boolean" ? row.validation_passed : null,
    validation: row.validation && typeof row.validation === "object" ? asRecord(row.validation) : null,
    metaModel: typeof row.meta_model === "string" ? row.meta_model : null,
    metaProvider: typeof row.meta_provider === "string" ? row.meta_provider : null,
    groups: Array.isArray(row.groups) ? row.groups.map((g) => asArray(g).map(String)) : null,
    reflectionCycles: asNumber(row.reflection_cycles) ?? null,
    tasks,
    errors: asArray(row.errors).map(parseErrorInfo).filter((e): e is RunErrorInfo => e !== null),
    files: asArray(row.files).map((f) => { const r = asRecord(f); return { op: asText(r.op, "write"), path: asText(r.path, ""), bytes: asNumber(r.bytes) ?? null }; }),
    searches: asArray(row.searches).map((p) => { const r = asRecord(p); return { query: asText(r.query, ""), provider: typeof r.provider === "string" ? r.provider : null, results: asNumber(r.results) ?? 0, error: typeof r.error === "string" ? r.error : null }; }),
    pages: asArray(row.pages).map((p) => { const r = asRecord(p); return { url: asText(r.url, ""), status: asNumber(r.status) ?? null, title: typeof r.title === "string" ? r.title : "", blocked: r.blocked === true }; }),
    automation: asArray(row.automation).map((a) => { const r = asRecord(a); return { webhook_path: asText(r.webhook_path, ""), ok: r.ok === true, code: typeof r.code === "string" ? r.code : null }; }),
    skills: asArray(row.skills).map((s) => { const r = asRecord(s); return { id: asText(r.id, ""), name: asText(r.name, ""), matched: asArray(r.matched).map(String) }; }),
  };
}

function parseWorkspaceItem(value: unknown): WorkspaceItem {
  const row = asRecord(value);
  return {
    id: asText(row.id, ""),
    kind: asText(row.kind, ""),
    projectId: asText(row.project_id, "default"),
    title: asText(row.title, "Untitled"),
    content: typeof row.content === "string" ? row.content : "",
    createdAt: asText(row.created_at, ""),
    metadata: asRecord(row.metadata),
  };
}

export async function listWorkspaceItems(kind: WorkspaceKind, projectId: string, signal?: AbortSignal): Promise<WorkspaceItem[]> {
  const data = asRecord(await readJson(`/api/${kind}?project_id=${encodeURIComponent(projectId)}&limit=100`, signal));
  return asArray(data.items).map(parseWorkspaceItem);
}

export async function createWorkspaceItem(
  kind: WorkspaceKind,
  input: { title: string; content: string; projectId: string; metadata?: JsonRecord },
): Promise<WorkspaceItem> {
  const response = await apiFetch(`/api/${kind}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ title: input.title, content: input.content, project_id: input.projectId, metadata: input.metadata ?? {} }),
  });
  if (!response.ok) throw await failure(response, `Could not save (${response.status}).`);
  return parseWorkspaceItem(await response.json());
}

export async function deleteWorkspaceItem(kind: WorkspaceKind, id: string): Promise<void> {
  const response = await apiFetch(`/api/${kind}/${encodeURIComponent(id)}`, { method: "DELETE", headers: { Accept: "application/json" } });
  if (!response.ok) throw await failure(response, `Could not delete (${response.status}).`);
}

function extractArray(value: unknown, keys: string[]): unknown[] {
  if (Array.isArray(value)) return value;
  const record = asRecord(value);
  for (const key of keys) if (Array.isArray(record[key])) return record[key] as unknown[];
  return [];
}

export async function loadModels(demoMode: boolean, signal?: AbortSignal): Promise<ModelRecord[]> {
  if (demoMode) return DEMO_MODELS;
  const data = await readJson("/api/models", signal);
  return extractArray(data, ["models", "items", "data"]).map(normalizeModel);
}

function normalizeHistory(value: unknown, index: number): HistoryRecord {
  const row = asRecord(value);
  return {
    id: asText(firstPresent(row, ["id", "task_id", "run_id"]), `record-${index + 1}`),
    description: asText(firstPresent(row, ["description", "prompt", "objective", "user_query"]), "No description provided"),
    modelUsed: asText(firstPresent(row, ["model_used", "model", "selected_model"]), "—"),
    confidence: asNumber(firstPresent(row, ["confidence", "score"])),
    passed: typeof firstPresent(row, ["passed", "success", "validation_passed"]) === "boolean" ? firstPresent(row, ["passed", "success", "validation_passed"]) as boolean : undefined,
    createdAt: typeof firstPresent(row, ["created_at", "timestamp", "createdAt"]) === "string" ? String(firstPresent(row, ["created_at", "timestamp", "createdAt"])) : undefined,
    raw: row,
  };
}

export async function loadHistory(limit: number, demoMode: boolean, signal?: AbortSignal, projectId?: string): Promise<HistoryRecord[]> {
  if (demoMode) return DEMO_HISTORY.slice(0, limit);
  const q = new URLSearchParams({ limit: String(limit) });
  if (projectId) q.set("project_id", projectId);
  const data = await readJson(`/api/history?${q.toString()}`, signal);
  // With auth on, GET /history returns the user's runs in `executions` and leaves `records` (memory rows) empty.
  const executions = asArray(asRecord(data).executions);
  if (executions.length) return executions.map((row, index) => normalizeHistory({ model_used: asRecord(asRecord(row).metadata).meta_model, ...asRecord(row) }, index));
  return extractArray(data, ["history", "items", "records", "tasks", "data"]).map(normalizeHistory);
}

export async function loadMemoryStats(demoMode: boolean, signal?: AbortSignal): Promise<JsonRecord> {
  if (demoMode) return DEMO_STATS;
  return asRecord(await readJson("/api/memory/stats", signal));
}

export async function loadConfig(demoMode: boolean, signal?: AbortSignal): Promise<JsonRecord> {
  if (demoMode) return DEMO_CONFIG;
  return asRecord(await readJson("/api/config", signal));
}

function parseSseBlock(block: string): StreamEvent | null {
  let eventId: string | undefined;
  const dataLines = block.split("\n").flatMap((line) => {
    const normalized = line.endsWith("\r") ? line.slice(0, -1) : line;
    if (normalized.startsWith("id:")) eventId = normalized.slice(3).trimStart();
    return normalized.startsWith("data:") ? [normalized.slice(5).trimStart()] : [];
  });
  if (!dataLines.length) return null;
  const text = dataLines.join("\n");
  try {
    const parsed = asRecord(JSON.parse(text));
    return {
      node: asText(parsed.node, "message"),
      data: asRecord(parsed.data),
      id: typeof parsed.id === "string" ? parsed.id : eventId,
      receivedAt: Date.now(),
    };
  } catch {
    return { node: "error", data: { message: "The backend sent an unreadable SSE event." }, receivedAt: Date.now() };
  }
}

export async function streamQuery(
  prompt: string,
  onEvent: (event: StreamEvent) => void,
  signal: AbortSignal,
  options?: QueryOptions,
): Promise<void> {
  const payload: Record<string, unknown> = { user_query: prompt };
  if (options?.execution_mode) payload.execution_mode = options.execution_mode;
  if (options?.provider_policy) payload.provider_policy = options.provider_policy;
  if (options?.network_tools === false) payload.network_tools = false;
  if (options?.execution_strategy) payload.execution_strategy = options.execution_strategy;
  if (options?.project_id) payload.project_id = options.project_id;

  const endpoint = options?.execution_strategy === "parallel"
    ? "/api/query/parallel/stream"
    : "/api/query/stream";

  const response = await apiFetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify(payload),
    signal,
  });
  if (!response.ok) throw await failure(response, `Query request failed (${response.status}).`);
  if (!response.body) throw new Error("The backend returned no streaming response body.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;
  let terminalEvent = false;
  try {
    while (!finished && !terminalEvent) {
      const result = await reader.read();
      finished = result.done;
      if (result.value) buffer += decoder.decode(result.value, { stream: !finished });
      else if (finished) buffer += decoder.decode();
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? "";
      for (const block of blocks) {
        const event = parseSseBlock(block);
        if (!event) continue;
        onEvent(event);
        if (event.node === "done" || event.node === "error") {
          terminalEvent = true;
          break;
        }
      }
    }
    if (!terminalEvent && buffer.trim()) {
      const event = parseSseBlock(buffer);
      if (event) {
        onEvent(event);
        terminalEvent = event.node === "done" || event.node === "error";
      }
    }
    if (!terminalEvent) throw new Error("The SSE stream ended before a terminal event. The run may still be active; Chiro cannot safely replay this POST without a backend resume protocol. Check run history before starting a new request.");
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export async function executeQuery(
  prompt: string,
  onEvent: (event: StreamEvent) => void,
  signal: AbortSignal,
  demoMode: boolean,
  options?: QueryOptions,
): Promise<void> {
  if (demoMode) return runDemoQuery(prompt, onEvent, signal, options);
  return streamQuery(prompt, onEvent, signal, options);
}


export function eventText(event: StreamEvent): string | undefined {
  const data = event.data;
  const direct = data.final_response ?? data.response ?? data.output ?? data.content ?? data.message;
  if (typeof direct === "string") return direct;
  if (direct && typeof direct === "object") {
    const record = asRecord(direct);
    const text = record.text ?? record.content ?? record.final_response;
    if (typeof text === "string") return text;
  }
  const nested = asArray(data.outputs).map(asRecord).find((item) => typeof item.output === "string");
  return nested && typeof nested.output === "string" ? nested.output : undefined;
}


export async function performSearch(
  query: string,
  signal?: AbortSignal,
  limit: number = 5,
  provider?: string,
): Promise<SearchResponseData> {
  const payload: Record<string, unknown> = { query, limit };
  if (provider) payload.provider = provider;

  const response = await apiFetch("/api/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    let detail = `Search request failed (${response.status}).`;
    try {
      const err = await response.json();
      if (err && typeof err.detail === "string") detail = err.detail;
      else if (err && typeof err.error === "string") detail = err.error;
    } catch {
      // not JSON
    }
    throw new Error(detail);
  }

  const data = await response.json();
  const rec = asRecord(data);
  const rawResults = asArray(rec.results);
  const results: SearchResultItem[] = rawResults.map((item) => {
    const row = asRecord(item);
    return {
      title: asText(row.title, "Untitled"),
      url: asText(row.url, ""),
      snippet: asText(row.snippet, ""),
      source: asText(row.source, "web"),
      timestamp: typeof row.timestamp === "string" ? row.timestamp : undefined,
      metadata: asRecord(row.metadata),
    };
  });

  return {
    query: asText(rec.query, query),
    results,
    provider: asText(rec.provider, "unknown"),
    total_results: typeof rec.total_results === "number" ? rec.total_results : results.length,
    status: (asText(rec.status, "success") as SearchResponseData["status"]),
    error: typeof rec.error === "string" ? rec.error : undefined,
  };
}

export async function getMemoryStatus(projectId?: string, signal?: AbortSignal): Promise<MemoryStatusData> {
  const query = projectId ? `?project_id=${encodeURIComponent(projectId)}` : "";
  const data = asRecord(await readJson(`/api/memory/status${query}`, signal));
  return {
    enabled: data.enabled === true,
    chroma_status: asText(data.chroma_status, "unknown"),
    postgres_status: asText(data.postgres_status, "unknown"),
    pgvector_status: asText(data.pgvector_status, "unknown"),
    structured_store_type: asText(data.structured_store_type, "none"),
    total_executions: typeof data.total_executions === "number" ? data.total_executions : 0,
    total_subtasks: typeof data.total_subtasks === "number" ? data.total_subtasks : 0,
    total_sources: typeof data.total_sources === "number" ? data.total_sources : 0,
    active_project_id: asText(data.active_project_id, "default"),
  };
}

export async function loadProjects(signal?: AbortSignal): Promise<ProjectData[]> {
  const data = asRecord(await readJson("/api/projects", signal));
  return asArray(data.projects).map((item) => {
    const row = asRecord(item);
    return {
      id: asText(row.id, "default"),
      name: asText(row.name, "Default Project"),
      description: asText(row.description, ""),
      created_at: asText(row.created_at, ""),
      metadata: asRecord(row.metadata),
    };
  });
}

export async function createProject(
  project: { id: string; name: string; description?: string; metadata?: JsonRecord },
  signal?: AbortSignal,
): Promise<ProjectData> {
  const response = await apiFetch("/api/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      id: project.id.trim(),
      name: project.name.trim(),
      description: project.description?.trim() ?? "",
      metadata: project.metadata ?? {},
    }),
    signal,
  });
  if (!response.ok) {
    let detail = `Failed to create project (${response.status}).`;
    try {
      const err = await response.json();
      if (err && typeof err.detail === "string") detail = err.detail;
      else if (err && typeof err.error === "string") detail = err.error;
    } catch {}
    throw new Error(detail);
  }
  const row = asRecord(await response.json());
  return {
    id: asText(row.id, project.id),
    name: asText(row.name, project.name),
    description: asText(row.description, ""),
    created_at: asText(row.created_at, new Date().toISOString()),
    metadata: asRecord(row.metadata),
  };
}

export async function deleteProject(projectId: string, signal?: AbortSignal): Promise<boolean> {
  const response = await apiFetch(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: "DELETE",
    headers: { Accept: "application/json" },
    signal,
  });
  if (!response.ok) {
    let detail = `Failed to delete project (${response.status}).`;
    try {
      const err = await response.json();
      if (err && typeof err.detail === "string") detail = err.detail;
      else if (err && typeof err.error === "string") detail = err.error;
    } catch {}
    throw new Error(detail);
  }
  const data = asRecord(await response.json());
  return data.deleted === true;
}

export async function loadProjectHistory(
  projectId: string,
  limit: number = 20,
  signal?: AbortSignal,
): Promise<ProjectExecutionRecord[]> {
  const data = asRecord(await readJson(`/api/projects/${encodeURIComponent(projectId)}/history?limit=${encodeURIComponent(limit)}`, signal));
  const rawExecutions = asArray(data.executions);
  return rawExecutions.map((item) => {
    const row = asRecord(item);
    return {
      id: asText(row.id, ""),
      project_id: asText(row.project_id, projectId),
      user_query: asText(row.user_query, "—"),
      execution_mode: asText(row.execution_mode, "chat"),
      provider_policy: asText(row.provider_policy, "hybrid"),
      execution_strategy: asText(row.execution_strategy, "sequential"),
      final_response: typeof row.final_response === "string" ? row.final_response : null,
      validation_passed: typeof row.validation_passed === "boolean" ? row.validation_passed : null,
      created_at: asText(row.created_at, ""),
      metadata: asRecord(row.metadata),
    };
  });
}

export async function loadProjectSources(
  projectId: string,
  limit: number = 50,
  signal?: AbortSignal,
): Promise<ProjectSourceRecord[]> {
  const data = asRecord(await readJson(`/api/projects/${encodeURIComponent(projectId)}/sources?limit=${encodeURIComponent(limit)}`, signal));
  const rawSources = asArray(data.sources);
  return rawSources.map((item) => {
    const row = asRecord(item);
    return {
      id: asText(row.id, ""),
      execution_id: asText(row.execution_id, ""),
      subtask_id: typeof row.subtask_id === "string" ? row.subtask_id : null,
      project_id: asText(row.project_id, projectId),
      title: asText(row.title, "Untitled Source"),
      url: asText(row.url, ""),
      snippet: asText(row.snippet, ""),
      provider: asText(row.provider, "web"),
      retrieved_at: asText(row.retrieved_at, ""),
      metadata: asRecord(row.metadata),
    };
  });
}

export async function searchMemory(
  query: string,
  projectId: string = "default",
  limit: number = 5,
  signal?: AbortSignal,
): Promise<MemorySearchResultItem[]> {
  const response = await apiFetch("/api/memory/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query, project_id: projectId, limit }),
    signal,
  });
  if (!response.ok) {
    let detail = `Memory search failed (${response.status}).`;
    try {
      const err = await response.json();
      if (err && typeof err.detail === "string") detail = err.detail;
      else if (err && typeof err.error === "string") detail = err.error;
    } catch {}
    throw new Error(detail);
  }
  const data = asRecord(await response.json());
  const rawResults = asArray(data.results);
  return rawResults.map((item) => {
    const row = asRecord(item);
    const rawSources = asArray(row.sources);
    const sources: ProjectSourceRecord[] = rawSources.map((s) => {
      const sRow = asRecord(s);
      return {
        id: asText(sRow.id, ""),
        execution_id: asText(sRow.execution_id, ""),
        subtask_id: typeof sRow.subtask_id === "string" ? sRow.subtask_id : null,
        project_id: asText(sRow.project_id, projectId),
        title: asText(sRow.title, "Untitled"),
        url: asText(sRow.url, ""),
        snippet: asText(sRow.snippet, ""),
        provider: asText(sRow.provider, "web"),
        retrieved_at: asText(sRow.retrieved_at, ""),
        metadata: asRecord(sRow.metadata),
      };
    });
    return {
      record_id: asText(row.record_id, ""),
      project_id: asText(row.project_id, projectId),
      subtask_id: typeof row.subtask_id === "string" ? row.subtask_id : undefined,
      description: asText(row.description, ""),
      content: asText(row.content, ""),
      model_used: asText(row.model_used, "—"),
      confidence: typeof row.confidence === "number" ? row.confidence : 0.5,
      score: typeof row.score === "number" ? row.score : 0.0,
      sources,
    };
  });
}

export async function loadMCPServers(signal?: AbortSignal): Promise<MCPServerItem[]> {
  const data = asRecord(await readJson("/api/plugins/servers", signal));
  const rawList = asArray(data.servers);
  return rawList.map((item) => {
    const row = asRecord(item);
    return {
      id: asText(row.id, ""),
      name: asText(row.name, "Unnamed Server"),
      transport: asText(row.transport, "http"),
      url: typeof row.url === "string" ? row.url : undefined,
      status: (["connected", "disconnected", "error", "disabled"].includes(String(row.status))
        ? String(row.status)
        : "disconnected") as MCPServerItem["status"],
      error_message: typeof row.error_message === "string" ? row.error_message : undefined,
      tool_count: typeof row.tool_count === "number" ? row.tool_count : 0,
      enabled: row.enabled !== false,
      trusted: row.trusted === true,
      managed: row.managed === true,
      last_checked: typeof row.last_checked === "string" ? row.last_checked : null,
    };
  });
}

export interface McpPreview { id: string; name: string; transport: string; url: string | null; command: string[] | null; env_names: string[]; header_names: string[]; enabled: boolean; trusted: boolean; allowed_tools: string[] | null; timeout_seconds: number; allow_local: boolean; managed: boolean }
export interface McpValidation { valid: boolean; errors: string[]; warnings: string[]; preview: McpPreview | null }
export interface McpTestResult { ok: boolean; error: string | null; tool_count: number; tools: { name: string; description: string }[]; warnings: string[]; elapsed_ms: number }
export interface McpServerDetails { config: McpPreview; status: MCPServerItem | null; tools: { id: string; name: string; description: string; enabled: boolean; requires_admin_approval: boolean }[] }

const parsePreview = (v: unknown): McpPreview | null => {
  const r = asRecord(v);
  if (typeof r.id !== "string") return null;
  return { id: r.id, name: asText(r.name, r.id), transport: asText(r.transport, "stdio"), url: typeof r.url === "string" ? r.url : null, command: Array.isArray(r.command) ? r.command.map(String) : null,
    env_names: asArray(r.env_names).map(String), header_names: asArray(r.header_names).map(String), enabled: r.enabled === true, trusted: r.trusted === true,
    allowed_tools: Array.isArray(r.allowed_tools) ? r.allowed_tools.map(String) : null, timeout_seconds: asNumber(r.timeout_seconds) ?? 10, allow_local: r.allow_local === true, managed: r.managed === true };
};
const parseServerItem = (v: unknown): MCPServerItem => {
  const row = asRecord(v);
  return { id: asText(row.id, ""), name: asText(row.name, "Unnamed Server"), transport: asText(row.transport, "stdio"), url: typeof row.url === "string" ? row.url : undefined,
    status: (["connected", "disconnected", "error", "disabled"].includes(String(row.status)) ? String(row.status) : "disconnected") as MCPServerItem["status"],
    error_message: typeof row.error_message === "string" ? row.error_message : undefined, tool_count: asNumber(row.tool_count) ?? 0, enabled: row.enabled !== false,
    trusted: row.trusted === true, managed: row.managed === true, last_checked: typeof row.last_checked === "string" ? row.last_checked : null };
};
export async function validateMcpServer(config: JsonRecord): Promise<McpValidation> {
  const d = await sendJson("/api/plugins/servers/validate", jsonInit("POST", { config }), "Could not validate the configuration.");
  return { valid: d.valid === true, errors: asArray(d.errors).map(String), warnings: asArray(d.warnings).map(String), preview: parsePreview(d.preview) };
}
export async function testMcpServer(config: JsonRecord): Promise<McpTestResult> {
  const d = await sendJson("/api/plugins/servers/test", jsonInit("POST", { config, confirm: true }), "Could not test the connection.");
  return { ok: d.ok === true, error: typeof d.error === "string" ? d.error : null, tool_count: asNumber(d.tool_count) ?? 0, warnings: asArray(d.warnings).map(String), elapsed_ms: asNumber(d.elapsed_ms) ?? 0,
    tools: asArray(d.tools).map((t) => { const r = asRecord(t); return { name: asText(r.name, ""), description: asText(r.description, "") }; }) };
}
export async function saveMcpServer(config: JsonRecord): Promise<{ warnings: string[]; server: McpPreview | null }> {
  const d = await sendJson("/api/plugins/servers", jsonInit("POST", { config, confirm: true }), "Could not save the server.");
  return { warnings: asArray(d.warnings).map(String), server: parsePreview(d.server) };
}
export async function loadMcpServerDetails(id: string, signal?: AbortSignal): Promise<McpServerDetails> {
  const d = asRecord(await readJson(`/api/plugins/servers/${encodeURIComponent(id)}`, signal));
  return { config: parsePreview(d.config) as McpPreview, status: d.status ? parseServerItem(d.status) : null,
    tools: asArray(d.tools).map((t) => { const r = asRecord(t); return { id: asText(r.id, ""), name: asText(r.name, ""), description: asText(r.description, ""), enabled: r.enabled === true, requires_admin_approval: r.requires_admin_approval === true }; }) };
}
export async function connectMcpServer(id: string, reconnect = false): Promise<{ connected: boolean; error: string | null; status: MCPServerItem | null }> {
  const d = await sendJson(`/api/plugins/servers/${encodeURIComponent(id)}/connect`, jsonInit("POST", { confirm: true, reconnect }), "Could not connect the server.");
  return { connected: d.connected === true, error: typeof d.error === "string" ? d.error : null, status: d.status ? parseServerItem(d.status) : null };
}
export async function disconnectMcpServer(id: string): Promise<void> {
  await sendJson(`/api/plugins/servers/${encodeURIComponent(id)}/disconnect`, jsonInit("POST", {}), "Could not disconnect the server.");
}
export async function deleteMcpServer(id: string): Promise<void> {
  await sendJson(`/api/plugins/servers/${encodeURIComponent(id)}`, jsonInit("DELETE"), "Could not remove the server.");
}

export interface McpCatalogField { key: string; label: string; kind: "text" | "path" | "secret"; required: boolean; help: string; default: string }
export interface McpCatalogItem { id: string; name: string; purpose: string; category: string; transport: string; package: string; registry: string; status: "listed" | "deprecated"; note: string; auth: string; requirements: string; fields: McpCatalogField[]; configured: boolean }
export interface McpDocServer { id: string; valid: boolean; errors: string[]; warnings: string[]; replaces: boolean; preview: McpPreview | null; saved?: boolean; connected?: boolean; connect_error?: string | null; tool_count?: number }

export async function loadMcpCatalog(signal?: AbortSignal): Promise<McpCatalogItem[]> {
  const d = asRecord(await readJson("/api/plugins/catalog", signal));
  return asArray(d.items).map((v) => {
    const r = asRecord(v);
    return { id: asText(r.id, ""), name: asText(r.name, ""), purpose: asText(r.purpose, ""), category: asText(r.category, "Other"), transport: asText(r.transport, "stdio"), package: asText(r.package, ""), registry: asText(r.registry, ""),
      status: r.status === "deprecated" ? "deprecated" : "listed", note: asText(r.note, ""), auth: asText(r.auth, ""), requirements: asText(r.requirements, ""), configured: r.configured === true,
      fields: asArray(r.fields).map((f) => { const x = asRecord(f); return { key: asText(x.key, ""), label: asText(x.label, ""), kind: (["path", "secret"].includes(String(x.kind)) ? x.kind : "text") as McpCatalogField["kind"], required: x.required === true, help: asText(x.help, ""), default: asText(x.default, "") }; }) };
  });
}
export async function buildCatalogDocument(id: string, values: Record<string, string>): Promise<JsonRecord> {
  const d = await sendJson(`/api/plugins/catalog/${encodeURIComponent(id)}/build`, jsonInit("POST", { values }), "Could not build the configuration.");
  return asRecord(d.document);
}
export async function exportMcpConfig(): Promise<JsonRecord> {
  return asRecord(asRecord(await readJson("/api/plugins/config")).document);
}
const parseDocServer = (v: unknown): McpDocServer => {
  const r = asRecord(v);
  return { id: asText(r.id, ""), valid: r.valid === true, errors: asArray(r.errors).map(String), warnings: asArray(r.warnings).map(String), replaces: r.replaces === true, preview: parsePreview(r.preview),
    saved: r.saved === true, connected: r.connected === true, connect_error: typeof r.connect_error === "string" ? r.connect_error : null, tool_count: asNumber(r.tool_count) ?? 0 };
};
export async function validateMcpDocument(document: JsonRecord): Promise<{ valid: boolean; servers: McpDocServer[] }> {
  const d = await sendJson("/api/plugins/config/validate", jsonInit("POST", { document }), "Could not validate the configuration.");
  return { valid: d.valid === true, servers: asArray(d.servers).map(parseDocServer) };
}
export async function applyMcpDocument(document: JsonRecord, connect: boolean): Promise<McpDocServer[]> {
  const d = await sendJson("/api/plugins/config/apply", jsonInit("POST", { document, confirm: true, connect }), "Could not save the configuration.");
  return asArray(d.servers).map(parseDocServer);
}

export interface SkillItem { id: string; name: string; description: string; category: string; triggers: string[]; enabled: boolean; status: "active" | "disabled"; updated_at: number; size: number }
export interface SkillList { skills: SkillItem[]; invalid: string[] }
export interface SkillValidation { valid: boolean; errors: string[]; preview: { id: string; name: string; description: string; category: string; triggers: string[]; instruction_chars: number } | null }

const parseSkill = (v: unknown): SkillItem => {
  const r = asRecord(v);
  return { id: asText(r.id, ""), name: asText(r.name, ""), description: asText(r.description, ""), category: asText(r.category, "General"), triggers: asArray(r.triggers).map(String),
    enabled: r.enabled !== false, status: r.enabled === false ? "disabled" : "active", updated_at: asNumber(r.updated_at) ?? 0, size: asNumber(r.size) ?? 0 };
};
const skillUrl = (projectId: string, id = "", suffix = "") => `/api/plugins/skills${id ? `/${encodeURIComponent(id)}` : ""}${suffix}?project_id=${encodeURIComponent(projectId)}`;

export async function loadSkills(projectId: string, signal?: AbortSignal): Promise<SkillList> {
  const d = asRecord(await readJson(skillUrl(projectId), signal));
  return { skills: asArray(d.skills).map(parseSkill), invalid: asArray(d.invalid).map(String) };
}
export async function loadSkillDocument(projectId: string, id: string): Promise<{ skill: SkillItem; document: string }> {
  const d = asRecord(await readJson(skillUrl(projectId, id)));
  return { skill: parseSkill(d), document: asText(d.document, "") };
}
export async function validateSkill(projectId: string, document: string): Promise<SkillValidation> {
  const d = await sendJson(skillUrl(projectId, "", "").replace("/skills?", "/skills/validate?"), jsonInit("POST", { document }), "Could not check the skill.");
  const p = asRecord(d.preview);
  return { valid: d.valid === true, errors: asArray(d.errors).map(String),
    preview: d.preview ? { id: asText(p.id, ""), name: asText(p.name, ""), description: asText(p.description, ""), category: asText(p.category, "General"), triggers: asArray(p.triggers).map(String), instruction_chars: asNumber(p.instruction_chars) ?? 0 } : null };
}
export async function createSkill(projectId: string, document: string, id?: string): Promise<SkillItem> {
  return parseSkill(await sendJson(skillUrl(projectId), jsonInit("POST", { document, id: id || undefined }), "Could not save the skill."));
}
export async function updateSkill(projectId: string, id: string, document: string): Promise<SkillItem> {
  return parseSkill(await sendJson(skillUrl(projectId, id), jsonInit("PUT", { document }), "Could not save the skill."));
}
export async function deleteSkill(projectId: string, id: string): Promise<void> {
  await sendJson(skillUrl(projectId, id), jsonInit("DELETE"), "Could not delete the skill.");
}
export async function toggleSkill(projectId: string, id: string, enabled: boolean): Promise<SkillItem> {
  return parseSkill(await sendJson(skillUrl(projectId, id, "/toggle"), jsonInit("POST", { enabled }), "Could not change the skill."));
}

export async function loadMCPTools(signal?: AbortSignal, refresh = false): Promise<MCPToolItem[]> {
  const data = asRecord(await readJson(`/api/plugins/tools${refresh ? "?refresh=true" : ""}`, signal));
  const rawList = asArray(data.tools);
  return rawList.map((item) => {
    const row = asRecord(item);
    return {
      id: asText(row.id, ""),
      server_id: asText(row.server_id, ""),
      original_name: asText(row.original_name, ""),
      description: asText(row.description, ""),
      input_schema: asRecord(row.input_schema),
      output_schema: row.output_schema ? asRecord(row.output_schema) : undefined,
      enabled: row.enabled !== false,
      requires_admin_approval: row.requires_admin_approval === true,
      capabilities: asArray(row.capabilities).map(String),
    };
  });
}

export async function toggleMCPServer(serverId: string, enabled: boolean): Promise<MCPServerItem> {
  const response = await apiFetch(`/api/plugins/servers/${encodeURIComponent(serverId)}/toggle`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ enabled }),
  });
  if (!response.ok) {
    let detail = `Failed to update server status (${response.status}).`;
    try {
      const err = await response.json();
      if (err && typeof err.detail === "string") detail = err.detail;
    } catch {}
    throw new Error(detail);
  }
  return response.json();
}

export async function toggleMCPTool(toolId: string, enabled: boolean): Promise<MCPToolItem> {
  const response = await apiFetch(`/api/plugins/tools/${encodeURIComponent(toolId)}/toggle`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ enabled }),
  });
  if (!response.ok) {
    let detail = `Failed to update tool status (${response.status}).`;
    try {
      const err = await response.json();
      if (err && typeof err.detail === "string") detail = err.detail;
    } catch {}
    throw new Error(detail);
  }
  return response.json();
}

// ---- workspace files, system health, n8n -----------------------------------------

export interface WsEntry { name: string; type: "file" | "dir"; size: number | null; modified: number }
export interface WsListing { path: string; entries: WsEntry[]; truncated: boolean; usage: { bytes: number; files: number; max_bytes: number; max_files: number } }
export interface HealthItem { id: string; label: string; status: "ok" | "warn" | "error" | "off"; detail: string; hint: string | null }
export interface SystemHealth { overall: "ok" | "warn" | "error" | "off"; items: HealthItem[]; checked_at: number }
export interface N8nStatus { url: string; reachable: boolean; api_key: string; webhook_secret: string; mode: string; allowed_webhooks: string[]; auth: string; error: string | null; hint: string | null }

const jsonInit = (method: string, body?: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json", Accept: "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

async function sendJson(path: string, init: RequestInit, fallback: string): Promise<JsonRecord> {
  const response = await apiFetch(path, init);
  if (!response.ok) throw await failure(response, fallback);
  return asRecord(await response.json());
}

const pq = (projectId: string, extra: Record<string, string> = {}) => new URLSearchParams({ project_id: projectId, ...extra }).toString();

export async function wsList(path: string, projectId: string, signal?: AbortSignal): Promise<WsListing> {
  const d = asRecord(await readJson(`/api/workspace/files?${pq(projectId, { path })}`, signal));
  return { path: asText(d.path, ""), truncated: d.truncated === true,
    entries: asArray(d.entries).map((e) => { const r = asRecord(e); return { name: asText(r.name, ""), type: r.type === "dir" ? "dir" : "file", size: asNumber(r.size) ?? null, modified: asNumber(r.modified) ?? 0 } as WsEntry; }),
    usage: { bytes: asNumber(asRecord(d.usage).bytes) ?? 0, files: asNumber(asRecord(d.usage).files) ?? 0, max_bytes: asNumber(asRecord(d.usage).max_bytes) ?? 0, max_files: asNumber(asRecord(d.usage).max_files) ?? 0 } };
}
export async function wsRead(path: string, projectId: string): Promise<string> {
  return asText(asRecord(await readJson(`/api/workspace/file?${pq(projectId, { path })}`)).content, "");
}
export async function wsWrite(path: string, content: string, projectId: string): Promise<void> {
  await sendJson("/api/workspace/file", jsonInit("PUT", { project_id: projectId, path, content }), "Could not save the file.");
}
export async function wsMkdir(path: string, projectId: string): Promise<void> {
  await sendJson("/api/workspace/dir", jsonInit("POST", { project_id: projectId, path }), "Could not create the folder.");
}
export async function wsDelete(path: string, projectId: string): Promise<void> {
  await sendJson(`/api/workspace/file?${pq(projectId, { path })}`, { method: "DELETE", headers: { Accept: "application/json" } }, "Could not delete.");
}

const HEALTH_RANK = ["ok", "warn", "error", "off"];
function parseHealthItem(i: unknown): HealthItem {
  const r = asRecord(i);
  return { id: asText(r.id, ""), label: asText(r.label, ""), status: (HEALTH_RANK.includes(String(r.status)) ? r.status : "warn") as HealthItem["status"], detail: asText(r.detail, ""), hint: typeof r.hint === "string" ? r.hint : null };
}

export async function loadSystemHealth(signal?: AbortSignal): Promise<SystemHealth> {
  const d = asRecord(await readJson("/api/system/health", signal));
  return { overall: (HEALTH_RANK.includes(String(d.overall)) ? d.overall : "warn") as SystemHealth["overall"], checked_at: asNumber(d.checked_at) ?? 0, items: asArray(d.items).map(parseHealthItem) };
}

/** Runs each health check on its own request and reports each result as it arrives; falls back to the combined report on older backends. */
export async function loadSystemHealthProgressive(onItem: (item: HealthItem) => void, signal?: AbortSignal): Promise<SystemHealth> {
  let ids: string[];
  try {
    ids = asArray(asRecord(await readJson("/api/system/health/checks", signal)).checks).map((c) => asText(c, "")).filter(Boolean);
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 404) {
      const combined = await loadSystemHealth(signal);
      combined.items.forEach(onItem);
      return combined;
    }
    throw cause;
  }
  const settled = await Promise.allSettled(ids.map(async (id) => {
    const item = parseHealthItem(await readJson(`/api/system/health/check/${encodeURIComponent(id)}`, signal));
    onItem(item);
    return item;
  }));
  const items = settled.flatMap((r) => r.status === "fulfilled" ? [r.value] : []);
  if (!items.length) throw (settled.find((r) => r.status === "rejected") as PromiseRejectedResult).reason;
  const failed = settled.length - items.length;
  const rank = { error: 3, warn: 2, ok: 1, off: 0 } as const;
  const overall = items.reduce<HealthItem["status"]>((w, i) => rank[i.status] > rank[w] ? i.status : w, "off");
  return { overall: failed && rank[overall] < rank.warn ? "warn" : overall, items, checked_at: Math.floor(Date.now() / 1000) };
}

export async function loadN8nStatus(signal?: AbortSignal): Promise<N8nStatus> {
  const d = asRecord(await readJson("/api/integrations/n8n/status", signal));
  return { url: asText(d.url, ""), reachable: d.reachable === true, api_key: asText(d.api_key, "not set"), webhook_secret: asText(d.webhook_secret, "not set"),
    mode: asText(d.mode, "webhook-only"), allowed_webhooks: asArray(d.allowed_webhooks).map(String), auth: asText(d.auth, ""),
    error: typeof d.error === "string" ? d.error : null, hint: typeof d.hint === "string" ? d.hint : null };
}
export async function triggerN8n(webhookPath: string, payload: JsonRecord, projectId: string): Promise<JsonRecord> {
  return sendJson("/api/integrations/n8n/trigger", jsonInit("POST", { webhook_path: webhookPath, payload, project_id: projectId }), "n8n trigger failed.");
}
export interface N8nExecution { id: string; status: string; mode: string; started_at: string | null; stopped_at: string | null; duration_ms: number | null; workflow_id?: string }
export interface N8nWorkflowSummary { id: string; name: string; active: boolean; trigger: string; node_count: number; updated_at: string | null; last_execution: N8nExecution | null; can_run: boolean; owned: boolean; webhook_paths: string[] }
export interface N8nWorkflowList { mode: string; workflows: N8nWorkflowSummary[]; allowed_webhooks: string[]; editor_base: string | null; note: string | null }
export interface N8nNode { id: string; name: string; type: string; position: [number, number]; disabled: boolean; notes: string | null; webhook_path: string | null; http_method: string | null; credential_types: string[] }
export interface N8nWorkflowDetail { id: string; name: string; active: boolean; trigger: string; created_at: string | null; updated_at: string | null; nodes: N8nNode[]; edges: { from: string; to: string }[]; webhook_paths: string[]; can_run: boolean; editor_base: string }

function parseN8nExecution(value: unknown): N8nExecution {
  const r = asRecord(value);
  return { id: asText(r.id, ""), status: asText(r.status, "unknown"), mode: asText(r.mode, ""), started_at: typeof r.started_at === "string" ? r.started_at : null,
    stopped_at: typeof r.stopped_at === "string" ? r.stopped_at : null, duration_ms: asNumber(r.duration_ms) ?? null, workflow_id: typeof r.workflow_id === "string" ? r.workflow_id : undefined };
}
export async function loadN8nWorkflows(signal?: AbortSignal): Promise<N8nWorkflowList> {
  const d = asRecord(await readJson("/api/integrations/n8n/workflows", signal));
  return { mode: asText(d.mode, "webhook-only"), allowed_webhooks: asArray(d.allowed_webhooks).map(String), editor_base: typeof d.editor_base === "string" ? d.editor_base : null,
    note: typeof d.note === "string" ? d.note : null,
    workflows: asArray(d.workflows).map((w) => { const r = asRecord(w); return { id: asText(r.id, ""), name: asText(r.name, "Untitled workflow"), active: r.active === true, trigger: asText(r.trigger, "None"),
      node_count: asNumber(r.node_count) ?? 0, updated_at: typeof r.updated_at === "string" ? r.updated_at : null, last_execution: r.last_execution ? parseN8nExecution(r.last_execution) : null,
      can_run: r.can_run === true, owned: r.owned === true, webhook_paths: asArray(r.webhook_paths).map(String) }; }) };
}
export async function loadN8nWorkflow(id: string, signal?: AbortSignal): Promise<N8nWorkflowDetail> {
  const d = asRecord(await readJson(`/api/integrations/n8n/workflows/${encodeURIComponent(id)}`, signal));
  return { id: asText(d.id, id), name: asText(d.name, "Untitled workflow"), active: d.active === true, trigger: asText(d.trigger, "None"), created_at: typeof d.created_at === "string" ? d.created_at : null,
    updated_at: typeof d.updated_at === "string" ? d.updated_at : null, webhook_paths: asArray(d.webhook_paths).map(String), can_run: d.can_run === true, editor_base: asText(d.editor_base, ""),
    nodes: asArray(d.nodes).map((n) => { const r = asRecord(n); const pos = asArray(r.position); return { id: asText(r.id, ""), name: asText(r.name, ""), type: asText(r.type, ""),
      position: [asNumber(pos[0]) ?? 0, asNumber(pos[1]) ?? 0] as [number, number], disabled: r.disabled === true, notes: typeof r.notes === "string" ? r.notes : null,
      webhook_path: typeof r.webhook_path === "string" ? r.webhook_path : null, http_method: typeof r.http_method === "string" ? r.http_method : null,
      credential_types: asArray(r.credential_types).map(String) }; }),
    edges: asArray(d.edges).map((e) => { const r = asRecord(e); return { from: asText(r.from, ""), to: asText(r.to, "") }; }) };
}
export async function loadN8nWorkflowExecutions(id: string, signal?: AbortSignal): Promise<N8nExecution[]> {
  const d = asRecord(await readJson(`/api/integrations/n8n/workflows/${encodeURIComponent(id)}/executions?limit=20`, signal));
  return asArray(d.executions).map(parseN8nExecution);
}
export async function loadN8nRecentExecutions(signal?: AbortSignal): Promise<N8nExecution[]> {
  const d = asRecord(await readJson("/api/integrations/n8n/executions?limit=30", signal));
  return asArray(d.executions).map(parseN8nExecution);
}
export async function setN8nWorkflowActive(id: string, active: boolean, projectId: string): Promise<{ id: string; active: boolean }> {
  const d = await sendJson(`/api/integrations/n8n/workflows/${encodeURIComponent(id)}/${active ? "activate" : "deactivate"}`, jsonInit("POST", { project_id: projectId }), "Could not change the workflow state.");
  return { id: asText(d.id, id), active: d.active === true };
}
export async function loadN8nAudit(projectId: string, signal?: AbortSignal): Promise<{ title: string; created_at: string; outcome: string }[]> {
  const d = asRecord(await readJson(`/api/integrations/n8n/audit?${pq(projectId)}`, signal));
  return asArray(d.items).map((i) => { const r = asRecord(i); return { title: asText(r.title, ""), created_at: asText(r.created_at, ""), outcome: asText(asRecord(r.metadata).outcome, "") }; });
}

/** Creates an inactive workflow in n8n, owned by the signed-in user (the n8n API key stays on the server). */
export async function deployN8nWorkflow(workflow: { name: string; nodes: unknown[]; connections: unknown }): Promise<{ id: string; name: string }> {
  const d = asRecord(await sendJson("/api/integrations/n8n/workflows", jsonInit("POST", workflow), "Could not deploy the workflow to n8n."));
  if (typeof d.id !== "string") throw new Error("n8n did not return a workflow id.");
  return { id: d.id, name: typeof d.name === "string" ? d.name : workflow.name };
}

export async function deleteN8nWorkflow(id: string): Promise<void> {
  await sendJson(`/api/integrations/n8n/workflows/${encodeURIComponent(id)}`, { method: "DELETE" }, "Could not delete the workflow.");
}

// ---- PostgreSQL-backed personal memory & user settings ----------------------------------

export type MemoryScope = "all" | "chat" | "computer" | "coder" | "research" | "automations";

export interface MemoryFact {
  id: string;
  text: string;
  scope: MemoryScope;
  created_at: string;
}

export interface AgentScopeSetting {
  enabled: boolean;
  prompt: string;
}

export interface MemoryProfileResponse {
  about_role: string;
  preferred_tone: string;
  system_prompt: string;
  memory_enabled: boolean;
  facts: MemoryFact[];
  agent_scopes: Record<Exclude<MemoryScope, "all">, AgentScopeSetting>;
  storage: string;
  updated_at: string | null;
}

export interface UserSettingsData {
  theme: "light" | "system";
  language: string;
  default_mode: "local_only" | "hybrid" | "cloud";
  default_strategy: "sequential" | "parallel";
  enter_to_send: boolean;
  stream_responses: boolean;
  web_search_default: boolean;
  show_citations: boolean;
  auto_save_memory: boolean;
}

export interface UserSettingsResponse {
  settings: UserSettingsData;
  storage: string;
  updated_at: string | null;
}

export async function loadMemoryProfile(signal?: AbortSignal): Promise<MemoryProfileResponse> {
  return (await readJson("/api/preferences/memory", signal)) as MemoryProfileResponse;
}

export async function saveMemoryProfile(payload: {
  about_role: string;
  preferred_tone: string;
  system_prompt: string;
  memory_enabled: boolean;
  agent_scopes: Record<string, AgentScopeSetting>;
}): Promise<MemoryProfileResponse> {
  return (await sendJson("/api/preferences/memory", jsonInit("PUT", payload), "Could not save memory profile.")) as unknown as MemoryProfileResponse;
}

export async function addMemoryFact(text: string, scope: MemoryScope): Promise<MemoryProfileResponse> {
  return (await sendJson("/api/preferences/memory/facts", jsonInit("POST", { text, scope }), "Could not save memory.")) as unknown as MemoryProfileResponse;
}

export async function deleteMemoryFact(factId: string): Promise<MemoryProfileResponse> {
  return (await sendJson(`/api/preferences/memory/facts/${encodeURIComponent(factId)}`, { method: "DELETE" }, "Could not delete memory.")) as unknown as MemoryProfileResponse;
}

export async function clearMemoryProfile(): Promise<MemoryProfileResponse> {
  return (await sendJson("/api/preferences/memory", { method: "DELETE" }, "Could not clear memory.")) as unknown as MemoryProfileResponse;
}

export async function loadUserSettings(signal?: AbortSignal): Promise<UserSettingsResponse> {
  return (await readJson("/api/preferences/settings", signal)) as unknown as UserSettingsResponse;
}

export async function saveUserSettings(settings: UserSettingsData): Promise<UserSettingsResponse> {
  return (await sendJson("/api/preferences/settings", jsonInit("PUT", settings), "Could not save settings.")) as unknown as UserSettingsResponse;
}

// ---- Native CHIRO Automation Studio ----------------------------------------------------

export interface StudioNodeCatalogItem {
  type: string;
  category: string;
  label: string;
  description: string;
  color: string;
  outputs?: string[];
  defaults: Record<string, unknown>;
}

export interface StudioNode {
  id: string;
  type: string;
  label: string;
  x: number;
  y: number;
  config: Record<string, unknown>;
  retries?: number;
  timeout_seconds?: number;
}

export interface StudioEdge {
  id: string;
  source: string;
  target: string;
  source_handle?: string;
}

export interface StudioTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  trigger_type: "manual" | "schedule" | "webhook";
  trigger_config: Record<string, unknown>;
  nodes: StudioNode[];
  edges: StudioEdge[];
}

export interface StudioWorkflow {
  id: string;
  name: string;
  description: string;
  active: boolean;
  trigger_type: "manual" | "schedule" | "webhook";
  trigger_config: Record<string, unknown>;
  webhook_token: string | null;
  nodes: StudioNode[];
  edges: StudioEdge[];
  pinned_data: Record<string, unknown>;
  version: number;
  next_run_at: string | null;
  last_run_at: string | null;
  last_status: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface StudioNodeLog {
  node_id: string;
  node_type: string;
  label: string;
  status: string;
  attempts: number;
  duration_ms: number;
  output: unknown;
  error: string | null;
}

export interface StudioRun {
  id: string;
  workflow_id: string | null;
  workflow_name: string;
  workflow_description?: string;
  workflow_deleted?: boolean;
  snapshot?: {
    name?: string;
    description?: string;
    nodes?: StudioNode[];
    edges?: StudioEdge[];
    pinned_data?: Record<string, unknown>;
  };
  status: string;
  trigger_source: string;
  dry_run: boolean;
  input: Record<string, unknown>;
  output: Record<string, unknown>;
  node_logs: StudioNodeLog[];
  error_message: string | null;
  duration_ms: number | null;
  started_at: string | null;
  finished_at: string | null;
}

export interface StudioCredential {
  id: string;
  name: string;
  provider: "smtp" | "whatsapp" | "telegram" | "slack" | "discord" | "http_bearer" | "api_key";
  config: Record<string, unknown>;
  has_secret: boolean;
  updated_at: string | null;
}

export interface StudioAppPreset {
  id: string;
  name: string;
  category: string;
  description: string;
  color: string;
  node: {
    type: string;
    label: string;
    config: Record<string, unknown>;
  };
}

export async function loadStudioCatalog(signal?: AbortSignal): Promise<{ nodes: StudioNodeCatalogItem[]; templates: StudioTemplate[]; presets: StudioAppPreset[] }> {
  return (await readJson("/api/automation-studio/catalog", signal)) as unknown as { nodes: StudioNodeCatalogItem[]; templates: StudioTemplate[]; presets: StudioAppPreset[] };
}

export async function generateStudioWorkflow(prompt: string): Promise<{
  name: string;
  description: string;
  nodes: StudioNode[];
  edges: StudioEdge[];
  source: string;
  model?: string;
}> {
  return (await sendJson("/api/automation-studio/generate", jsonInit("POST", { prompt }), "Could not generate workflow.")) as unknown as {
    name: string;
    description: string;
    nodes: StudioNode[];
    edges: StudioEdge[];
    source: string;
    model?: string;
  };
}

export async function loadStudioWorkflows(signal?: AbortSignal): Promise<StudioWorkflow[]> {
  const data = asRecord(await readJson("/api/automation-studio/workflows", signal));
  return (data.workflows ?? []) as unknown as StudioWorkflow[];
}

export async function createStudioWorkflow(payload: {
  name: string;
  description?: string;
  trigger_type: "manual" | "schedule" | "webhook";
  trigger_config?: Record<string, unknown>;
  nodes: StudioNode[];
  edges: StudioEdge[];
  pinned_data?: Record<string, unknown>;
  active?: boolean;
}): Promise<StudioWorkflow> {
  return (await sendJson("/api/automation-studio/workflows", jsonInit("POST", payload), "Could not create workflow.")) as unknown as StudioWorkflow;
}

export async function updateStudioWorkflow(
  id: string,
  payload: Partial<{
    name: string;
    description: string;
    trigger_type: "manual" | "schedule" | "webhook";
    trigger_config: Record<string, unknown>;
    nodes: StudioNode[];
    edges: StudioEdge[];
    pinned_data: Record<string, unknown>;
    active: boolean;
  }>,
): Promise<StudioWorkflow> {
  return (await sendJson(`/api/automation-studio/workflows/${encodeURIComponent(id)}`, jsonInit("PUT", payload), "Could not update workflow.")) as unknown as StudioWorkflow;
}

export async function deleteStudioWorkflow(id: string): Promise<void> {
  await sendJson(`/api/automation-studio/workflows/${encodeURIComponent(id)}`, { method: "DELETE" }, "Could not delete workflow.");
}

export async function runStudioWorkflow(id: string, input: Record<string, unknown> = {}, dryRun = false): Promise<StudioRun> {
  return (await sendJson(`/api/automation-studio/workflows/${encodeURIComponent(id)}/run`, jsonInit("POST", { input, dry_run: dryRun }), "Could not run workflow.")) as unknown as StudioRun;
}

export async function testStudioNode(node: StudioNode, input: Record<string, unknown> = {}, dryRun = true): Promise<{ status: string; duration_ms: number; output?: unknown; error?: string }> {
  return (await sendJson("/api/automation-studio/test-node", jsonInit("POST", { node, input, dry_run: dryRun }), "Node test failed.")) as unknown as { status: string; duration_ms: number; output?: unknown; error?: string };
}

export async function loadStudioRuns(limit = 40, signal?: AbortSignal): Promise<StudioRun[]> {
  const data = asRecord(await readJson(`/api/automation-studio/runs?limit=${limit}`, signal));
  return (data.runs ?? []) as unknown as StudioRun[];
}

export async function decideStudioRun(runId: string, decision: "approve" | "reject"): Promise<StudioRun> {
  return (await sendJson(`/api/automation-studio/runs/${encodeURIComponent(runId)}/decision`, jsonInit("POST", { decision }), "Could not record decision.")) as unknown as StudioRun;
}

export async function deleteStudioRun(runId: string, cascade = false): Promise<void> {
  const qs = cascade ? "?cascade=true" : "";
  await sendJson(`/api/automation-studio/runs/${encodeURIComponent(runId)}${qs}`, { method: "DELETE" }, "Could not delete history entry.");
}

export async function clearStudioHistory(): Promise<{ cleared: number }> {
  return (await sendJson("/api/automation-studio/runs", { method: "DELETE" }, "Could not clear history.")) as unknown as { cleared: number };
}

export async function loadStudioCredentials(signal?: AbortSignal): Promise<StudioCredential[]> {
  const data = asRecord(await readJson("/api/automation-studio/credentials", signal));
  return (data.credentials ?? []) as unknown as StudioCredential[];
}

export async function createStudioCredential(payload: {
  name: string;
  provider: StudioCredential["provider"];
  config: Record<string, unknown>;
  secret: string;
}): Promise<StudioCredential> {
  return (await sendJson("/api/automation-studio/credentials", jsonInit("POST", payload), "Could not save credential.")) as unknown as StudioCredential;
}

export async function deleteStudioCredential(id: string): Promise<void> {
  await sendJson(`/api/automation-studio/credentials/${encodeURIComponent(id)}`, { method: "DELETE" }, "Could not delete credential.");
}

