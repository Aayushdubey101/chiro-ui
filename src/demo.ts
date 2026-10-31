import type { HistoryRecord, ModelRecord, QueryOptions, StreamEvent } from "./types";

export const DEMO_MODELS: ModelRecord[] = [
  {
    id: "qwen2.5-coder:7b",
    provider: "Ollama",
    backend: "ollama",
    loaded: true,
    isApi: false,
    role: "task",
    contextLength: 32768,
    costPer1k: 0,
    vramGb: 5.1,
    avgLatencyMs: 840,
    routingExcluded: false,
    capabilities: { coding: 0.94, reasoning: 0.82, math: 0.78, research: 0.62, writing: 0.65, planning: 0.72, tool_use: 0.77 },
    raw: {},
  },
  {
    id: "gemma3:4b",
    provider: "Ollama",
    backend: "ollama",
    loaded: false,
    isApi: false,
    role: "task",
    contextLength: 8192,
    costPer1k: 0,
    vramGb: 3.2,
    avgLatencyMs: 610,
    routingExcluded: false,
    capabilities: { coding: 0.72, reasoning: 0.73, math: 0.69, research: 0.58, writing: 0.76, planning: 0.69, tool_use: 0.54 },
    raw: {},
  },
  {
    id: "claude-3-5-sonnet",
    provider: "Anthropic",
    backend: "litellm",
    loaded: false,
    isApi: true,
    role: "meta",
    contextLength: 200000,
    costPer1k: 0.003,
    avgLatencyMs: 1250,
    routingExcluded: false,
    capabilities: { coding: 0.94, reasoning: 0.95, math: 0.88, research: 0.93, writing: 0.94, planning: 0.96, tool_use: 0.92 },
    raw: {},
  },
  {
    id: "gpt-4o-mini",
    provider: "OpenAI",
    backend: "litellm",
    loaded: false,
    isApi: true,
    role: "critic",
    contextLength: 128000,
    costPer1k: 0.0006,
    avgLatencyMs: 720,
    routingExcluded: false,
    capabilities: { coding: 0.84, reasoning: 0.88, math: 0.83, research: 0.85, writing: 0.85, planning: 0.86, tool_use: 0.88 },
    raw: {},
  },
];

export const DEMO_HISTORY: HistoryRecord[] = [
  { id: "run-demo-01", description: "Compare model routing policies for a multi-step coding task", modelUsed: "qwen2.5-coder:7b", confidence: 0.94, passed: true, createdAt: "Today · 10:42", raw: {} },
  { id: "run-demo-02", description: "Summarize evaluator feedback from the latest benchmark", modelUsed: "claude-3-5-sonnet", confidence: 0.89, passed: true, createdAt: "Today · 09:18", raw: {} },
  { id: "run-demo-03", description: "Inspect a retry loop in the verification stage", modelUsed: "gpt-4o-mini", confidence: 0.61, passed: false, createdAt: "Yesterday · 16:07", raw: {} },
  { id: "run-demo-04", description: "Draft a tool-use test matrix for Chiro", modelUsed: "gemma3:4b", confidence: 0.86, passed: true, createdAt: "Yesterday · 14:31", raw: {} },
];

export const DEMO_STATS = {
  total_records: 128,
  pass_rate: 0.91,
  embedding_model: "nomic-embed-text",
  collection: "chiro_task_memory",
  demo: true,
};

export const DEMO_CONFIG = {
  environment_status: {
    OPENAI_API_KEY: "set",
    ANTHROPIC_API_KEY: "set",
    GEMINI_API_KEY: "not set",
    GROQ_API_KEY: "not set",
    OPENROUTER_API_KEY: "not set",
    HF_TOKEN: "not set",
    LANGFUSE_PUBLIC_KEY: "not set",
    OLLAMA_BASE: "set",
    CHROMA_HTTP_HOST: "set",
  },
  thresholds: {
    routing_policy: "quality_first",
    min_confidence: 0.72,
    critic_retry_budget: 2,
    model_failure_cooldown_seconds: 300,
  },
  tools: ["python_sandbox", "sympy", "pandas", "web_search"],
  model_registry: DEMO_MODELS.map(({ id, provider, role, backend }) => ({ id, provider, role, backend })),
  llm_mode: "hybrid",
  allow_ollama: true,
  allow_cloud: true,
};

const pause = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = window.setTimeout(resolve, ms);
  signal.addEventListener("abort", () => {
    window.clearTimeout(timer);
    reject(new DOMException("Run cancelled", "AbortError"));
  }, { once: true });
});

export async function runDemoQuery(
  prompt: string,
  onEvent: (event: StreamEvent) => void,
  signal: AbortSignal,
  options?: QueryOptions,
): Promise<void> {
  const isComputer = options?.execution_mode === "computer";
  const stages: Array<{ node: string; data: Record<string, unknown> }> = [
    { node: "planner", data: { subtasks: [{ id: "t1", description: prompt, capability: "reasoning", depends_on: [] }], meta_model: isComputer ? "qwen2.5-coder:7b" : "claude-3-5-sonnet", meta_provider: isComputer ? "Ollama" : "Anthropic" } },
    { node: "router", data: { model_assignments: [{ task_id: "t1", model: "qwen2.5-coder:7b", provider: "Ollama", score: 0.92 }] } },
    { node: "executor", data: { outputs: [{ task_id: "t1", confidence: 0.91, output: `Preview run only (${options?.execution_mode ?? "chat"} · ${options?.provider_policy ?? "hybrid"}). No model was called because the FastAPI backend is not connected.` }] } },
    { node: "critic", data: { passed: true, critique: "Preview simulation: the orchestration UI is displaying a sample verification event." } },
    { node: "verifier", data: { passed: true, confidence: 0.91 } },
    { node: "assembler", data: { final_response: `This is a simulated Chiro preview for ${isComputer ? "Computer (local-only parallel)" : "Chat"} mode. Connect the FastAPI backend to process real tasks and stream real model output.` } },
    { node: "done", data: { demo: true, execution_mode: options?.execution_mode, provider_policy: options?.provider_policy } },
  ];


  for (const stage of stages) {
    await pause(stage.node === "done" ? 180 : 520, signal);
    onEvent({ ...stage, receivedAt: Date.now() });
  }
}
