import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, CheckCircle2, ChevronRight, CircleX, File as FileIcon, Folder, FolderPlus, HeartPulse, LoaderCircle, MinusCircle, Plus, RefreshCw, Save, Trash2, TriangleAlert } from "lucide-react";
import { ApiError, loadN8nStatus, loadSystemHealthProgressive, wsDelete, wsList, wsMkdir, wsRead, wsWrite, type HealthItem, type N8nStatus, type SystemHealth, type WsListing } from "./api";
import { useBackend, useProject } from "./App";
import { ErrorDetail } from "./RunPanels";
import { WorkspaceExplorer } from "./WorkspaceExplorer";
import type { HealthStatus, ProviderPolicy } from "./types";

const ICON = { ok: <CheckCircle2 size={16} className="status-ok" />, warn: <TriangleAlert size={16} className="status-warn" />, error: <CircleX size={16} className="status-bad" />, off: <MinusCircle size={16} /> };

/** One shared health report for the whole UI: a single in-flight request, one cached result, one source of truth. Before this,
 *  every consumer (header chip, starter prompts, browser panel, health page) fired its own slow request and showed "Checking". */
const HEALTH_TIMEOUT_MS = 30000;
interface HealthSnapshot { health: SystemHealth | null; partial: HealthItem[]; error: unknown; loading: boolean; checkedAt: number }
let healthSnapshot: HealthSnapshot = { health: null, partial: [], error: null, loading: false, checkedAt: 0 };
let healthInflight: Promise<void> | null = null;
const healthListeners = new Set<() => void>();
const emitHealth = () => healthListeners.forEach((listener) => listener());

function refreshSystemHealth(): Promise<void> {
  if (healthInflight) return healthInflight;
  healthSnapshot = { ...healthSnapshot, partial: [], loading: true };
  emitHealth();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
  healthInflight = loadSystemHealthProgressive((item) => { healthSnapshot = { ...healthSnapshot, partial: [...healthSnapshot.partial.filter((p) => p.id !== item.id), item] }; emitHealth(); }, controller.signal)
    .then((health) => { healthSnapshot = { health, partial: [], error: null, loading: false, checkedAt: Date.now() }; })
    .catch((cause: unknown) => {
      const timedOut = cause instanceof DOMException && cause.name === "AbortError";
      // keep the last good report visible (stale) instead of blanking the page
      healthSnapshot = { ...healthSnapshot, error: timedOut ? new Error("The health report took too long to answer.") : cause, loading: false, partial: [] };
    })
    .finally(() => { window.clearTimeout(timer); healthInflight = null; emitHealth(); });
  return healthInflight;
}

export function useSystemHealth(intervalMs = 60000) {
  const [snapshot, setSnapshot] = useState(healthSnapshot);
  const refresh = useCallback(() => { void refreshSystemHealth(); }, []);
  useEffect(() => {
    const listener = () => setSnapshot(healthSnapshot);
    healthListeners.add(listener);
    listener();
    if (!healthSnapshot.health || Date.now() - healthSnapshot.checkedAt > intervalMs) refresh();
    const timer = window.setInterval(refresh, intervalMs);
    return () => { healthListeners.delete(listener); window.clearInterval(timer); };
  }, [refresh, intervalMs]);
  return { health: snapshot.health, partial: snapshot.partial, error: snapshot.error, loading: snapshot.loading, refresh, checkedAt: snapshot.checkedAt };
}

export type BackendLevel = "connected" | "degraded" | "disconnected" | "checking";
export interface BackendStatus { level: BackendLevel; label: string; detail: string }

/** The single definition of "is the backend OK", shared by the header, the sidebar card and the System health page. */
export function describeBackend(api: HealthStatus, system: SystemHealth | null, systemError: unknown): BackendStatus {
  if (api.pending) return { level: "checking", label: "Checking", detail: "Contacting the backend" };
  if (!api.connected) return { level: "disconnected", label: "Offline", detail: "Start FastAPI on 127.0.0.1:8000" };
  if (system && system.overall !== "ok") return { level: "degraded", label: "Degraded", detail: system.overall === "off" ? "Some features are switched off" : "Some checks need attention" };
  if (!system && systemError) return { level: "degraded", label: "Degraded", detail: "API reachable, health report unavailable" };
  return { level: "connected", label: "Online", detail: system ? "FastAPI is reachable" : "FastAPI is reachable, health report loading" };
}

/** Compact top-bar chip: green / amber / red for the whole system, links to the details page. */
export function HealthChip() {
  const { health, error } = useSystemHealth();
  const overall = error && !health ? "error" : health?.overall ?? "off";
  const label = error && !health ? "Health unknown" : overall === "ok" ? "System OK" : overall === "warn" ? "Needs attention" : overall === "error" ? "Problem" : "Checking…";
  return <Link to="/health" className={`health-chip health-${overall}`} title="Open System Health"><HeartPulse size={13} /> {label}</Link>;
}

const HEALTH_GROUPS: { title: string; ids: string[] }[] = [
  { title: "Models and providers", ids: ["ollama", "cloud"] },
  { title: "Storage", ids: ["database", "workspace", "memory"] },
  { title: "Execution", ids: ["backend", "execution", "network_tools", "browser", "search"] },
  { title: "Integrations", ids: ["automation_studio", "mcp"] },
];
/** Skeleton rows shown while the first health report is still loading. */
function HealthSkeleton() {
  return <div className="health-skeleton" aria-hidden="true">{HEALTH_GROUPS.map((group) => <div className="health-skeleton-group" key={group.title}>
    <div className="skeleton-line skeleton-title" /><div className="skeleton-line" /><div className="skeleton-line skeleton-short" />
  </div>)}</div>;
}

const SUMMARY: Record<string, { label: string; text: string }> = {
  ok: { label: "All systems working", text: "Everything Chiro needs is available." },
  warn: { label: "Working, with items to check", text: "Chiro can run, but some features need attention." },
  error: { label: "Something needs fixing", text: "At least one required feature is not working." },
  off: { label: "Checking", text: "Waiting for the first health report." },
};

export function SystemHealthPage() {
  const { health, partial, error, loading, refresh, checkedAt } = useSystemHealth(30000);
  const { health: api } = useBackend();
  const backend = describeBackend(api, health, error);
  const shownItems = health?.items ?? partial;
  const byId = new Map(shownItems.map((item) => [item.id, item]));
  const known = new Set(HEALTH_GROUPS.flatMap((g) => g.ids));
  const groups = [...HEALTH_GROUPS, { title: "Other", ids: shownItems.map((i) => i.id).filter((id) => !known.has(id)) }]
    .map((g) => ({ title: g.title, items: g.ids.map((id) => byId.get(id)).filter((i): i is HealthItem => Boolean(i)) }))
    .filter((g) => g.items.length);
  const worst = (items: HealthItem[]) => items.some((i) => i.status === "error") ? "error" : items.some((i) => i.status === "warn") ? "warn" : items.every((i) => i.status === "off") ? "off" : "ok";
  const problems = shownItems.filter((i) => i.status === "error" || i.status === "warn");
  const summary = SUMMARY[error && !health ? "error" : health?.overall ?? "off"];
  return <div className="page-stack">
    <div className="page-heading"><div><div className="eyebrow">DIAGNOSTICS</div><h1>System health</h1><p>Whether each part of Chiro can run right now, and how to fix it when it cannot. Secrets are never shown.</p></div>
      <div className="heading-actions"><button className="secondary-button" onClick={refresh} disabled={loading}><RefreshCw size={14} className={loading ? "spin" : ""} /> {loading ? "Checking…" : "Re-check"}</button></div></div>
    <section className={`health-summary health-${backend.level === "connected" ? "ok" : backend.level === "degraded" ? "warn" : backend.level === "disconnected" ? "error" : "off"}`} aria-live="polite">
      <span className="health-icon">{backend.level === "connected" ? ICON.ok : backend.level === "degraded" ? ICON.warn : backend.level === "disconnected" ? ICON.error : <LoaderCircle size={16} className="spin" />}</span>
      <div><strong>Backend API: {backend.label}</strong><p>{backend.detail}{checkedAt ? ` · last full report ${new Date(checkedAt).toLocaleTimeString()}` : ""}</p></div>
    </section>
    {error !== null && <ErrorDetail error={error} onRetry={refresh} />}
    {error !== null && health && <div className="subtle-note">Showing the last successful report; the latest check failed.</div>}
    {loading && !health && !error && !partial.length ? <><div className="subtle-note" role="status">Running checks… this can take a few seconds.</div><HealthSkeleton /></> : (health || partial.length > 0) && <>
      {!health && <div className="subtle-note" role="status">Running checks… {partial.length} done; results appear as each finishes.</div>}
      {health && <section className={`health-summary health-${health.overall}`} aria-live="polite">
        <span className="health-icon">{ICON[health.overall]}</span>
        <div><strong>{summary.label}</strong><p>{problems.length ? `${problems.length} item${problems.length === 1 ? "" : "s"} to look at: ${problems.map((p) => p.label).join(", ")}.` : summary.text}</p></div>
      </section>}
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
  const { activeProject } = useProject();
  const displayName = !activeProject || activeProject.id === "default" || activeProject.id.startsWith("u_") ? "My Workspace" : activeProject.name;
  return <div className="page-stack workspace-page">
    <div className="page-heading"><div><h1>Workspace</h1><p>{displayName} files</p></div></div>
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
