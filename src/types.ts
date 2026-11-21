export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonRecord = Record<string, unknown>;

export interface HealthStatus {
  connected: boolean;
  demoMode: boolean;
  /** True until the first backend probe has answered, so the UI can say "Checking" exactly once. */
  pending?: boolean;
  message?: string;
  checkedAt?: string;
}

export type ExecutionMode = "chat" | "computer";
export type ProviderPolicy = "cloud" | "hybrid" | "local_only";
export type ExecutionStrategy = "sequential" | "parallel";

export interface QueryOptions {
  execution_mode?: ExecutionMode;
  provider_policy?: ProviderPolicy;
  execution_strategy?: ExecutionStrategy;
  project_id?: string;
  network_tools?: boolean;
}

export interface MemoryStatusData {
  enabled: boolean;
  chroma_status: string;
  postgres_status: string;
  pgvector_status: string;
  structured_store_type: string;
  total_executions: number;
  total_subtasks: number;
  total_sources: number;
  active_project_id: string;
}

export interface ProjectData {
  id: string;
  name: string;
  description: string;
  created_at: string;
  metadata?: JsonRecord;
}

export interface StreamEvent {
  node: string;
  data: JsonRecord;
  id?: string;
  receivedAt: number;
}

export interface ProjectExecutionRecord {
  id: string;
  project_id: string;
  user_query: string;
  execution_mode: string;
  provider_policy: string;
  execution_strategy: string;
  final_response?: string | null;
  validation_passed?: boolean | null;
  created_at: string;
  metadata?: JsonRecord;
}

export interface ProjectSourceRecord {
  id: string;
  execution_id: string;
  subtask_id?: string | null;
  project_id: string;
  title: string;
  url: string;
  snippet?: string;
  provider?: string;
  retrieved_at: string;
  metadata?: JsonRecord;
}

export interface MemorySearchResultItem {
  record_id: string;
  project_id: string;
  subtask_id?: string;
  description: string;
  content: string;
  model_used: string;
  confidence: number;
  score: number;
  sources: ProjectSourceRecord[];
}


export interface ModelRecord {
  id: string;
  provider: string;
  backend: string;
  loaded: boolean;
  isApi: boolean;
  role: string;
  contextLength?: number;
  costPer1k?: number;
  vramGb?: number;
  avgLatencyMs?: number;
  routingExcluded: boolean;
  capabilities: Record<string, number>;
  installed?: boolean | null;
  available?: boolean;
  keyStatus?: string;
  unavailableReason?: string | null;
  pullCommand?: string | null;
  raw: JsonRecord;
}

export interface RunErrorInfo {
  code: string;
  provider?: string | null;
  message: string;
  hint?: string | null;
  task_id?: string;
}

export interface RunTask {
  id: string;
  description: string;
  agent?: string | null;
  model?: string | null;
  provider?: string | null;
  status: string;
  latencyMs?: number;
  attempts: number;
  fallback: boolean;
  excludedModels: string[];
  error?: string | null;
  errorInfo?: RunErrorInfo | null;
  dependsOn: string[];
  group?: number | null;
}

export type RunOutcome = "completed" | "completed_with_notes" | "partial" | "failed";

export interface RunStage {
  id: string;
  status: string;
  durationMs: number | null;
  attempts: number | null;
  note: string | null;
}

export interface RunQuality {
  state: string;
  score: number | null;
  summary: string;
}

export interface RunSummary {
  /** Backend-provided. Absent on older backends: the UI then derives a status from tasks + validation. */
  outcome?: RunOutcome | null;
  outcomeReason?: string | null;
  quality?: RunQuality | null;
  stages?: RunStage[] | null;
  executionId: string;
  projectId: string;
  executionMode: string;
  providerPolicy: string;
  executionStrategy: string;
  durationMs?: number;
  finalResponse?: string | null;
  validationPassed?: boolean | null;
  validation?: JsonRecord | null;
  metaModel?: string | null;
  metaProvider?: string | null;
  groups?: string[][] | null;
  reflectionCycles?: number | null;
  tasks: RunTask[];
  errors: RunErrorInfo[];
  files: { op: string; path: string; bytes?: number | null }[];
  pages: { url: string; status?: number | null; title?: string; blocked?: boolean }[];
  searches: { query: string; provider?: string | null; results?: number; error?: string | null }[];
  automation: { webhook_path: string; ok: boolean; code?: string | null }[];
  skills?: { id: string; name: string; matched: string[] }[];
}

export interface StoredRun {
  run: RunSummary;
  query: string;
  savedAt: number;
}

export interface ProviderStatus {
  id: string;
  kind: "local" | "cloud";
  keyEnv?: string | null;
  keyStatus: string;
  available: boolean;
  reachable?: boolean | null;
  modelIds: string[];
}

export interface ModelsStatus {
  models: ModelRecord[];
  llmMode: string;
  allowOllama: boolean;
  allowCloud: boolean;
  parallelEnabled: boolean;
  authEnabled: boolean;
  localNetworkTools: boolean;
  ollamaReachable: boolean | null;
  installedOllama: string[];
  providers: ProviderStatus[];
  missingLocal: { id: string; ollamaName: string; pullCommand: string }[];
}

export type WorkspaceKind = "automations" | "library" | "creations";

export interface WorkspaceItem {
  id: string;
  kind: string;
  projectId: string;
  title: string;
  content: string;
  createdAt: string;
  metadata: JsonRecord;
}

export interface HistoryRecord {
  id: string;
  description: string;
  modelUsed: string;
  confidence?: number;
  passed?: boolean;
  createdAt?: string;
  raw: JsonRecord;
}

export interface SearchResultItem {
  title: string;
  url: string;
  snippet: string;
  source: string;
  timestamp?: string;
  metadata?: JsonRecord;
}

export interface SearchResponseData {
  query: string;
  results: SearchResultItem[];
  provider: string;
  total_results: number;
  status: "success" | "no_results" | "error" | "unconfigured" | "rate_limited";
  error?: string;
}

export interface MCPServerItem {
  id: string;
  name: string;
  transport: string;
  url?: string;
  status: "connected" | "disconnected" | "error" | "disabled";
  error_message?: string;
  tool_count: number;
  enabled: boolean;
  trusted: boolean;
  managed?: boolean;
  last_checked?: string | null;
}

export interface MCPToolItem {
  id: string;
  server_id: string;
  original_name: string;
  description: string;
  input_schema: JsonRecord;
  output_schema?: JsonRecord;
  enabled: boolean;
  requires_admin_approval: boolean;
  capabilities: string[];
}

export function asRecord(value: unknown): JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : {};
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function asText(value: unknown, fallback = "—"): string {
  if (typeof value === "string" && value.trim()) return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return fallback;
}

export function asNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return undefined;
}

export function asBoolean(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (value === "true" || value === 1) return true;
  if (value === "false" || value === 0) return false;
  return undefined;
}

export function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}
