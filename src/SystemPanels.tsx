import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, CheckCircle2, ChevronRight, CircleX, File as FileIcon, Folder, FolderPlus, HeartPulse, LoaderCircle, MinusCircle, Plus, RefreshCw, Save, Trash2, TriangleAlert } from "lucide-react";
import { ApiError, loadN8nStatus, loadSystemHealth, wsDelete, wsList, wsMkdir, wsRead, wsWrite, type HealthItem, type N8nStatus, type SystemHealth, type WsListing } from "./api";
import { useProject } from "./App";
import { ErrorDetail } from "./RunPanels";
import { WorkspaceExplorer } from "./WorkspaceExplorer";
import type { ProviderPolicy } from "./types";

const ICON = { ok: <CheckCircle2 size={16} className="status-ok" />, warn: <TriangleAlert size={16} className="status-warn" />, error: <CircleX size={16} className="status-bad" />, off: <MinusCircle size={16} /> };

export function useSystemHealth(intervalMs = 60000) {
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(() => {
    setLoading(true);
    void loadSystemHealth().then((h) => { setHealth(h); setError(null); }).catch(setError).finally(() => setLoading(false));
  }, []);
  useEffect(() => { refresh(); const timer = window.setInterval(refresh, intervalMs); return () => window.clearInterval(timer); }, [refresh, intervalMs]);
  return { health, error, loading, refresh };
}

/** Compact top-bar chip: green / amber / red for the whole system, links to the details page. */
export function HealthChip() {
  const { health, error } = useSystemHealth();
  const overall = error ? "error" : health?.overall ?? "off";
  const label = error ? "Health unknown" : overall === "ok" ? "System OK" : overall === "warn" ? "Needs attention" : overall === "error" ? "Problem" : "Checking…";
  return <Link to="/health" className={`health-chip health-${overall}`} title="Open System Health"><HeartPulse size={13} /> {label}</Link>;
}

const HEALTH_GROUPS: { title: string; ids: string[] }[] = [
  { title: "Models and providers", ids: ["ollama", "cloud"] },
  { title: "Storage", ids: ["workspace", "memory"] },
  { title: "Execution", ids: ["backend", "execution", "network_tools", "browser", "search"] },
  { title: "Integrations", ids: ["n8n", "mcp"] },
];
const SUMMARY: Record<string, { label: string; text: string }> = {
  ok: { label: "All systems working", text: "Everything Chiro needs is available." },
  warn: { label: "Working, with items to check", text: "Chiro can run, but some features need attention." },
  error: { label: "Something needs fixing", text: "At least one required feature is not working." },
  off: { label: "Checking", text: "Waiting for the first health report." },
};

export function SystemHealthPage() {
  const { health, error, loading, refresh } = useSystemHealth(30000);
  const byId = new Map((health?.items ?? []).map((item) => [item.id, item]));
  const known = new Set(HEALTH_GROUPS.flatMap((g) => g.ids));
  const groups = [...HEALTH_GROUPS, { title: "Other", ids: (health?.items ?? []).map((i) => i.id).filter((id) => !known.has(id)) }]
    .map((g) => ({ title: g.title, items: g.ids.map((id) => byId.get(id)).filter((i): i is HealthItem => Boolean(i)) }))
    .filter((g) => g.items.length);
  const worst = (items: HealthItem[]) => items.some((i) => i.status === "error") ? "error" : items.some((i) => i.status === "warn") ? "warn" : items.every((i) => i.status === "off") ? "off" : "ok";
  const problems = (health?.items ?? []).filter((i) => i.status === "error" || i.status === "warn");
  const summary = SUMMARY[error ? "error" : health?.overall ?? "off"];
  return <div className="page-stack">
    <div className="page-heading"><div><div className="eyebrow">DIAGNOSTICS</div><h1>System health</h1><p>Whether each part of Chiro can run right now, and how to fix it when it cannot. Secrets are never shown.</p></div>
      <div className="heading-actions"><button className="secondary-button" onClick={refresh}><RefreshCw size={14} /> Re-check</button></div></div>
    {error !== null && <ErrorDetail error={error} onRetry={refresh} />}
    {loading && !health ? <div className="loading-panel"><LoaderCircle className="spin" size={20} /> Checking…</div> : health && <>
      <section className={`health-summary health-${health.overall}`} aria-live="polite">
        <span className="health-icon">{ICON[health.overall]}</span>
        <div><strong>{summary.label}</strong><p>{problems.length ? `${problems.length} item${problems.length === 1 ? "" : "s"} to look at: ${problems.map((p) => p.label).join(", ")}.` : summary.text}</p></div>
      </section>
      {groups.map((group) => <details className={`health-group health-${worst(group.items)}`} key={group.title} open={worst(group.items) === "error" || worst(group.items) === "warn"}>
        <summary><span className="health-icon">{ICON[worst(group.items)]}</span><strong>{group.title}</strong><span className="health-count">{group.items.length} check{group.items.length === 1 ? "" : "s"}</span><ChevronRight size={16} className="health-chevron" /></summary>
        <div className="health-list">
          {group.items.map((item: HealthItem) => <div className={`health-row health-${item.status}`} key={item.id}>
            <span className="health-icon">{ICON[item.status]}</span>
            <div className="health-copy"><strong>{item.label}</strong><span>{item.detail}</span>{item.hint && <small>Fix: {item.hint}</small>}</div>
            <span className="health-state">{item.status === "ok" ? "OK" : item.status === "off" ? "OFF" : item.status === "warn" ? "CHECK" : "PROBLEM"}</span>
          </div>)}
        </div>
      </details>)}
    </>}
  </div>;
}

export function WorkspacePage() {
  const { currentProjectId } = useProject();
  return <div className="page-stack workspace-page">
    <div className="page-heading"><div><div className="eyebrow">PROJECT FILES</div><h1>Workspace</h1><p>The sandboxed folder for project “{currentProjectId}”. Chiro can read and write only here; files it creates show up in the list.</p></div></div>
    <WorkspaceExplorer layout="split" />
  </div>;
}

export function N8nStatusPanel({ onStatus }: { onStatus?: (s: N8nStatus | null) => void }) {
  const [status, setStatus] = useState<N8nStatus | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => { void loadN8nStatus().then((s) => { setStatus(s); onStatus?.(s); }).catch((e: unknown) => { setError(e); onStatus?.(null); }); }, [onStatus]);
  if (error) return <ErrorDetail error={error} />;
  if (!status) return <div className="module-loading"><LoaderCircle className="spin" size={16} /> Checking n8n…</div>;
  return <div className={`n8n-status ${status.reachable ? "n8n-up" : "n8n-down"}`}>
    {status.reachable ? <CheckCircle2 size={15} className="status-ok" /> : <AlertCircle size={15} className="status-warn" />}
    <span><strong>{status.reachable ? `n8n reachable at ${status.url}` : status.error ?? `n8n not reachable at ${status.url}`}</strong>
      <small>{status.reachable ? `${status.mode} mode · allow-listed webhooks: ${status.allowed_webhooks.length ? status.allowed_webhooks.join(", ") : "none (set N8N_ALLOWED_WEBHOOKS)"}` : status.hint}</small></span>
  </div>;
}

const STARTERS: { title: string; prompt: string; needs: string | null; tag: string }[] = [
  { title: "Create a file", prompt: "Create a file notes.md with three bullet points about why caching matters, then read it back to me.", needs: "workspace", tag: "files" },
  { title: "Read a file", prompt: "List the files in my workspace and read the first one aloud (summarize it).", needs: "workspace", tag: "files" },
  { title: "Browse a URL", prompt: "Open https://example.com and tell me what the page says.", needs: "browser", tag: "browser" },
  { title: "Research", prompt: "Find three recent developments in open-source LLM tooling and give me source links.", needs: "browser", tag: "browser + search" },
  { title: "Write code", prompt: "Write a Python function fibonacci(n) that returns the n-th Fibonacci number iteratively, with a docstring and two example calls.", needs: "ollama_or_cloud", tag: "coding" },
  { title: "Math with the Python tool", prompt: "Use the Python tool to compute the sum of the squares of the integers from 1 to 100 and tell me the result.", needs: "ollama_or_cloud", tag: "math + tool" },
  { title: "Parallel multi-step", prompt: "Plan a small todo web app: (1) list its core features, (2) propose a SQLite schema, (3) write the main REST route for creating a todo, (4) summarise the top 3 risks.", needs: "execution", tag: "parallel" },
  { title: "Trigger n8n", prompt: "Trigger the n8n workflow chiro-notify with the message 'hello from Chiro'.", needs: "n8n", tag: "n8n" },
  { title: "Memory recall", prompt: "What did I ask you to do earlier in this project? Summarise the previous tasks.", needs: "memory", tag: "memory" },
];

/** Clickable example prompts per feature; entries whose dependency is down are disabled with the reason. */
export function StarterPrompts({ onPick, policy, localNetworkTools }: { onPick: (prompt: string) => void; policy?: ProviderPolicy; localNetworkTools?: boolean }) {
  const { health } = useSystemHealth(60000);
  const byId = new Map((health?.items ?? []).map((i) => [i.id, i]));
  const blocked = (needs: string | null): string | null => {
    if (!needs || !health) return null;
    const down = (id: string) => { const i = byId.get(id); return i && (i.status === "error" || i.status === "off") ? `${i.label}: ${i.detail}` : null; };
    if (needs === "ollama_or_cloud") { const a = byId.get("ollama"), c = byId.get("cloud"); return (a?.status === "ok" || a?.status === "warn" || c?.status === "ok") ? null : "No model available: start Ollama or set a cloud key"; }
    if (needs === "n8n") { const i = byId.get("n8n"); return i && i.status !== "ok" ? `${i.detail}${i.hint ? ` — ${i.hint}` : ""}` : null; }
    if (needs === "browser") {
      const serverLocal = byId.get("network_tools")?.status === "off";
      return !localNetworkTools && (policy === "local_only" || serverLocal) ? "Network tools are disabled in local-only mode (set CHIRO_LOCAL_NETWORK_TOOLS=true or use Hybrid/Cloud)" : null;
    }
    return down(needs);
  };
  return <div className="starter-grid">{STARTERS.map((s) => {
    const reason = blocked(s.needs);
    return <button key={s.title} className="starter-card" disabled={reason !== null} title={reason ?? s.prompt} onClick={() => onPick(s.prompt)}>
      <strong>{s.title}</strong><small>needs: {s.tag}</small>{reason && <em>{reason}</em>}
    </button>;
  })}</div>;
}

export function BrowserStatusLine() {
  const { health } = useSystemHealth(60000);
  const item = health?.items.find((i) => i.id === "browser");
  return <div className="subtle-note">Browser tool: {item ? `${item.detail}${item.hint ? ` (${item.hint})` : ""}` : "checking…"}</div>;
}
