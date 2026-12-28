import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle, Bot, ChevronDown, ChevronRight, Cloud, Cpu, GitBranch,
  Layers3, LoaderCircle, RefreshCw, Search, ShieldCheck, Sparkles, Zap,
} from "lucide-react";
import { loadModelsStatus } from "../api";
import type { ModelRecord, ModelsStatus } from "../types";

const AGENT_ROLES = [
  { id: "planner", name: "Planner", desc: "Breaks your goal into clear, ordered subtasks.", icon: <Sparkles size={16} /> },
  { id: "router", name: "Router", desc: "Picks the best local or cloud model for each step.", icon: <GitBranch size={16} /> },
  { id: "executor", name: "Executor", desc: "Runs tasks, tools, and code generation.", icon: <Zap size={16} /> },
  { id: "critic", name: "Critic", desc: "Reviews drafts for accuracy and completeness.", icon: <Search size={16} /> },
  { id: "verifier", name: "Verifier", desc: "Checks quality gates before answering.", icon: <ShieldCheck size={16} /> },
  { id: "assembler", name: "Assembler", desc: "Combines verified outputs into one clean reply.", icon: <Layers3 size={16} /> },
];

function modelStatusLabel(model: ModelRecord): { text: string; tone: "ok" | "idle" | "bad" } {
  if (model.available === false) {
    const map: Record<string, string> = {
      key_not_set: "API key missing",
      not_installed: "Not pulled",
      ollama_unreachable: "Ollama offline",
      cloud_disabled_by_mode: "Cloud off",
      local_disabled_by_mode: "Local off",
    };
    return { text: map[model.unavailableReason ?? ""] ?? "Unavailable", tone: "bad" };
  }
  if (model.isApi) return { text: model.keyStatus === "set" ? "Cloud ready" : "Cloud API", tone: "ok" };
  return model.loaded
    ? { text: "Loaded", tone: "ok" }
    : { text: model.installed ? "Installed" : "Idle", tone: "idle" };
}

export function ModelsHub({ demoMode }: { demoMode: boolean }) {
  const [models, setModels] = useState<ModelRecord[]>([]);
  const [status, setStatus] = useState<ModelsStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "local" | "api" | "loaded">("all");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void loadModelsStatus(demoMode, controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        setStatus(next);
        setModels(next.models);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted || (cause instanceof DOMException && cause.name === "AbortError")) return;
        setError(cause instanceof Error ? cause.message : "Could not load models.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [demoMode, reload]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return models.filter((m) => {
      if (q && !`${m.id} ${m.provider} ${m.role}`.toLowerCase().includes(q)) return false;
      if (filter === "local") return !m.isApi;
      if (filter === "api") return m.isApi;
      if (filter === "loaded") return m.loaded;
      return true;
    });
  }, [models, search, filter]);

  const availableCount = models.filter((m) => m.available !== false).length;
  const localCount = models.filter((m) => !m.isApi).length;
  const cloudCount = models.filter((m) => m.isApi).length;

  return (
    <div className="page-stack hub-page">
      <div className="hub-head">
        <div>
          <h1>Agents & models</h1>
          <p>Manage the specialist agent roles and see which local or cloud models are ready to use.</p>
        </div>
        <div className="hub-head-actions">
          <Link to="/memory" className="secondary-button">Agent rules</Link>
          <button type="button" className="secondary-button" onClick={() => setReload((v) => v + 1)}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      <div className="hub-stat-strip">
        <div className="hub-stat-card">
          <span>Available now</span>
          <strong>{loading ? "—" : availableCount}</strong>
        </div>
        <div className="hub-stat-card">
          <span>Local models</span>
          <strong>{loading ? "—" : localCount}</strong>
        </div>
        <div className="hub-stat-card">
          <span>Cloud models registered</span>
          <strong>{loading ? "—" : cloudCount}</strong>
        </div>
      </div>

      <section className="hub-card">
        <div className="hub-section-head">
          <div>
            <h2>Specialist agents</h2>
            <p className="hub-card-sub" style={{ marginBottom: 0 }}>
              Every task moves through these focused roles automatically.
            </p>
          </div>
          <span className="hub-tag"><Bot size={12} /> 6 roles</span>
        </div>
        <div className="hub-role-grid">
          {AGENT_ROLES.map((r) => (
            <div className="hub-role-card" key={r.id}>
              <span className="hub-agent-icon">{r.icon}</span>
              <div>
                <strong>{r.name}</strong>
                <small>{r.desc}</small>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="hub-card">
        <div className="hub-toolbar" style={{ marginBottom: 14 }}>
          <div className="hub-chips" role="tablist" aria-label="Filter models">
            {(["all", "local", "api", "loaded"] as const).map((f) => (
              <button
                key={f}
                type="button"
                role="tab"
                aria-selected={filter === f}
                className={`hub-chip ${filter === f ? "active" : ""}`}
                onClick={() => setFilter(f)}
              >
                {f === "all" ? "All models" : f === "local" ? "Local" : f === "api" ? "Cloud" : "Loaded"}
              </button>
            ))}
          </div>
          <label className="pl-search hub-search">
            <Search size={14} />
            <input
              type="text"
              placeholder="Search models…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        </div>

        {status && status.ollamaReachable === false && (
          <div className="error-banner" style={{ marginBottom: 12 }}>
            <AlertCircle size={16} />
            <span>Ollama is not reachable right now. Start Ollama locally to use local models.</span>
          </div>
        )}

        {error && (
          <div className="error-banner" style={{ marginBottom: 12 }}>
            <AlertCircle size={16} /><span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="loading-panel"><LoaderCircle className="spin" size={18} /> Loading models…</div>
        ) : visible.length === 0 ? (
          <div className="hub-inline-empty">No models match this filter.</div>
        ) : (
          <div className="hub-model-list">
            {visible.map((model) => {
              const badge = modelStatusLabel(model);
              const isOpen = expanded === model.id;
              return (
                <article className="hub-model-row" key={model.id}>
                  <button
                    type="button"
                    className="hub-model-main"
                    onClick={() => setExpanded(isOpen ? null : model.id)}
                    aria-expanded={isOpen}
                  >
                    <span className={`hub-model-icon ${model.isApi ? "cloud" : "local"}`}>
                      {model.isApi ? <Cloud size={16} /> : <Cpu size={16} />}
                    </span>
                    <div className="hub-model-ident">
                      <strong>{model.id}</strong>
                      <small>{model.provider} · {model.role.replaceAll("_", " ")}</small>
                    </div>
                    <span className={`hub-pill ${badge.tone}`}>{badge.text}</span>
                    <span className="hub-model-meta">
                      {model.contextLength ? `${Math.round(model.contextLength / 1000)}k ctx` : "—"}
                    </span>
                    {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                  </button>
                  {isOpen && (
                    <div className="hub-model-detail">
                      <div><small>Runtime</small><strong>{model.backend}</strong></div>
                      <div><small>Latency</small><strong>{model.avgLatencyMs ? `${model.avgLatencyMs} ms` : "—"}</strong></div>
                      <div><small>Cost / 1k</small><strong>{model.costPer1k === undefined ? "Free / local" : `$${model.costPer1k.toFixed(4)}`}</strong></div>
                      <div><small>Routing</small><strong>{model.routingExcluded ? "Excluded" : "Eligible"}</strong></div>
                      {model.pullCommand && model.installed === false && (
                        <div className="hub-model-cmd"><small>Install</small><code>{model.pullCommand}</code></div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
