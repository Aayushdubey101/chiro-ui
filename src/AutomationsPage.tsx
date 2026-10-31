import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CheckCircle2, CircleX, Clock3, History, Info, LoaderCircle, Play, Plus, Power, RefreshCw, Workflow, Zap } from "lucide-react";
import {
  deleteN8nWorkflow, loadN8nRecentExecutions, loadN8nWorkflows, setN8nWorkflowActive,
  type N8nExecution, type N8nStatus, type N8nWorkflowList, type N8nWorkflowSummary,
} from "./api";
import { useAuth } from "@/auth/AuthContext";
import { useProject } from "./App";
import { ErrorDetail } from "./RunPanels";
import { N8nStatusPanel } from "./SystemPanels";
import { AutomationBuilder } from "./AutomationBuilder";

type Tab = "overview" | "builder" | "workflows" | "executions";
const TABS: { id: Tab; label: string }[] = [{ id: "overview", label: "Overview" }, { id: "builder", label: "Builder" }, { id: "workflows", label: "Workflows" }, { id: "executions", label: "Executions" }];

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "—");
function ago(iso: string | null): string {
  if (!iso) return "never";
  const seconds = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} h ago`;
  return `${Math.round(seconds / 86400)} d ago`;
}
const took = (ms: number | null) => (ms === null ? "" : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);
const tone = (status: string) => (status === "success" ? "tone-ok" : status === "error" || status === "crashed" ? "tone-bad" : status === "running" || status === "waiting" || status === "new" ? "tone-note" : "tone-warn");

function ExecutionChip({ execution }: { execution: N8nExecution | null }) {
  if (!execution) return <span className="status-chip tone-note"><Info size={14} /> No runs yet</span>;
  const Icon = execution.status === "success" ? CheckCircle2 : execution.status === "error" || execution.status === "crashed" ? CircleX : Clock3;
  return <span className={`status-chip ${tone(execution.status)}`}><Icon size={14} />{execution.status}</span>;
}

function Empty({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return <div className="module-empty"><span className="module-empty-icon">{icon}</span><strong>{title}</strong><p>{body}</p></div>;
}

function ExecutionList({ rows, names, selected, onSelect }: { rows: N8nExecution[]; names: Map<string, string>; selected: string | null; onSelect: (row: N8nExecution) => void }) {
  if (!rows.length) return <Empty icon={<History size={20} />} title="No executions yet" body="When a workflow runs, each execution shows up here." />;
  return <div className="history-rows exec-list">{rows.map((row) => <button type="button" className={`history-row exec-row ${selected === row.id ? "active" : ""}`} key={row.id} onClick={() => onSelect(row)} aria-pressed={selected === row.id}>
    <strong>{row.workflow_id ? (names.get(row.workflow_id) ?? `Workflow ${row.workflow_id}`) : `Execution ${row.id}`}</strong>
    <span className={`status-chip ${tone(row.status)}`}>{row.status}</span>
    <small>#{row.id} · {row.mode}{row.duration_ms !== null ? ` · ${took(row.duration_ms)}` : ""} · {when(row.started_at)}</small>
  </button>)}</div>;
}

/** The real n8n UI, served same-origin through the Chiro server's /n8n proxy (n8n keeps its own login). */
const N8N_BASE = "/n8n";
function N8nFrame({ path, title }: { path: string; title: string }) {
  const [loaded, setLoaded] = useState(false);
  const { user } = useAuth();
  useEffect(() => setLoaded(false), [path]);
  // n8n is a single shared instance: its raw editor shows every user's workflows, so the server only serves it to administrators.
  if (user?.role !== "admin") return <section className="workspace-module-card"><Empty icon={<Info size={20} />} title="The n8n editor is for administrators" body="Create and manage your own workflows from the Builder and Overview tabs. Your workflows are private to your account." /></section>;
  return <div className="n8n-frame-wrap">
    {!loaded && <div className="loading-panel"><LoaderCircle className="spin" size={18} /> Loading n8n…</div>}
    <iframe key={path} title={title} src={`${N8N_BASE}${path}`} onLoad={() => setLoaded(true)} data-testid="n8n-frame"
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals" referrerPolicy="same-origin" />
  </div>;
}

function WorkflowsView({ list, error, loading, reload, onOpen, onDelete }: { list: N8nWorkflowList | null; error: unknown; loading: boolean; reload: () => void; onOpen: (id: string) => void; onDelete: (wf: N8nWorkflowSummary) => void }) {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  if (error !== null) return <ErrorDetail error={error} onRetry={reload} />;
  if (loading && !list) return <div className="loading-panel"><LoaderCircle className="spin" size={20} /> Loading workflows from n8n…</div>;
  if (!list) return null;
  if (list.mode === "webhook-only") return <section className="workspace-module-card"><Empty icon={<Info size={20} />} title="Workflow listing needs the n8n API key" body={list.note ?? "Set N8N_API_KEY in the server environment to list workflows. Triggering works with allow-listed webhooks only."} />{list.allowed_webhooks.length > 0 && <p className="subtle-note" style={{ padding: "0 18px 18px" }}>Allow-listed webhooks: {list.allowed_webhooks.join(", ")}</p>}</section>;
  if (!list.workflows.length) return <section className="workspace-module-card"><Empty icon={<Workflow size={20} />} title="You have no workflows yet" body="Describe one in the Builder tab and it will appear here. Workflows are private to your account." /></section>;
  return <div className="item-grid wf-grid">{list.workflows.map((wf: N8nWorkflowSummary) => <article className="item-card wf-card" key={wf.id}>
    <div className="wf-card-head"><strong>{wf.name}</strong><span className={`status-chip ${wf.active ? "tone-ok" : "tone-note"}`}>{wf.active ? "Active" : "Inactive"}</span></div>
    <div className="wf-meta"><span className="status-chip tone-note"><Zap size={14} /> {wf.trigger}</span><small>{wf.node_count} nodes</small></div>
    <div className="wf-last"><small>Last execution</small><div><ExecutionChip execution={wf.last_execution} /> <small>{wf.last_execution ? `${ago(wf.last_execution.started_at)}${wf.last_execution.duration_ms !== null ? ` · ${took(wf.last_execution.duration_ms)}` : ""}` : ""}</small></div></div>
    <div className="item-actions">
      {isAdmin && <button className="primary-button" onClick={() => onOpen(wf.id)}>Open in editor</button>}
      {wf.owned && <button className="secondary-button" onClick={() => onDelete(wf)}>Delete</button>}
    </div>
  </article>)}</div>;
}

export function AutomationsPage({ demoMode = false }: { demoMode?: boolean }) {
  const { currentProjectId } = useProject();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((t) => t.id === params.get("tab"))?.id ?? "overview") as Tab;
  const workflowId = params.get("workflow");
  const [n8n, setN8n] = useState<N8nStatus | null>(null);
  const [list, setList] = useState<N8nWorkflowList | null>(null);
  const [listError, setListError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [recent, setRecent] = useState<N8nExecution[] | null>(null);
  const [recentError, setRecentError] = useState<unknown>(null);
  const [selectedExec, setSelectedExec] = useState<N8nExecution | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toggleError, setToggleError] = useState<unknown>(null);
  const isAdmin = useAuth().user?.role === "admin";

  const loadList = useCallback(() => {
    if (demoMode) return;
    setLoading(true); setListError(null);
    void loadN8nWorkflows().then(setList).catch(setListError).finally(() => setLoading(false));
  }, [demoMode]);
  useEffect(() => { loadList(); }, [loadList]);
  useEffect(() => {
    if (demoMode || tab !== "executions") return;
    const c = new AbortController();
    setRecent(null); setRecentError(null); setSelectedExec(null);
    void loadN8nRecentExecutions(c.signal).then(setRecent).catch((cause: unknown) => { if (!(cause instanceof DOMException && cause.name === "AbortError")) setRecentError(cause); });
    return () => c.abort();
  }, [tab, demoMode]);

  const toggleActive = async (wf: N8nWorkflowSummary) => {
    setBusyId(wf.id); setToggleError(null);
    try {
      const r = await setN8nWorkflowActive(wf.id, !wf.active, currentProjectId);
      setList((cur) => (cur ? { ...cur, workflows: cur.workflows.map((w) => (w.id === wf.id ? { ...w, active: r.active } : w)) } : cur));
    } catch (cause) { setToggleError(cause); } finally { setBusyId(null); }
  };
  const removeWorkflow = async (wf: N8nWorkflowSummary) => {
    if (!window.confirm(`Delete "${wf.name}"? This also deletes it from n8n and cannot be undone.`)) return;
    setBusyId(wf.id); setToggleError(null);
    try { await deleteN8nWorkflow(wf.id); loadList(); } catch (cause) { setToggleError(cause); } finally { setBusyId(null); }
  };
  const names = new Map((list?.workflows ?? []).map((w) => [w.id, w.name]));
  const go = (next: Partial<Record<"tab" | "workflow", string | null>>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) { if (v) p.set(k, v); else p.delete(k); }
    setParams(p);
  };

  return <div className={`page-stack workspace-module-page ${tab === "workflows" || tab === "executions" || tab === "builder" ? "is-wide" : ""}`}>
    <div className="page-heading"><div><div className="eyebrow">AUTOMATIONS</div><h1>Automations</h1><p>Work with the workflows in your n8n instance, and keep reusable Chiro tasks next to them.</p></div>
      <div className="heading-actions"><button className="secondary-button" onClick={loadList}><RefreshCw size={14} className={loading ? "spin" : ""} /> Refresh</button></div></div>
    {!demoMode && <N8nStatusPanel onStatus={setN8n} />}
    <div className="tab-bar" role="tablist" aria-label="Automations views">
      {TABS.map((t) => <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "active" : ""} onClick={() => go({ tab: t.id === "overview" ? null : t.id, workflow: null })}>{t.label}</button>)}
    </div>
    {demoMode ? <Empty icon={<Info size={20} />} title="DEMO DATA mode" body="Workflows and executions need the backend. Start FastAPI and run with CHIRO_DEMO_MODE unset." />
      : n8n !== null && !n8n.reachable ? <section className="workspace-module-card"><Empty icon={<Workflow size={20} />} title="n8n is not running" body="Start n8n and press Refresh to see workflows and executions. Saved Chiro automations keep working without it." /></section>
      : tab === "overview" || (tab === "workflows" && !isAdmin) ? <WorkflowsView list={list} error={listError} loading={loading} reload={loadList} onOpen={(id) => go({ tab: "workflows", workflow: id })} onDelete={(wf) => void removeWorkflow(wf)} />
      : tab === "workflows" ? <>
        <div className="n8n-toolbar"><button className="secondary-button" onClick={() => go({ tab: "workflows", workflow: null })}><Workflow size={15} /> All workflows</button><button className="primary-button" onClick={() => go({ tab: "workflows", workflow: "new" })}><Plus size={15} /> New workflow</button></div>
        <N8nFrame path={workflowId ? `/workflow/${encodeURIComponent(workflowId)}` : "/home/workflows"} title="n8n workflows" /></>
      : tab === "builder" ? <AutomationBuilder demoMode={demoMode} onOpen={(id) => go({ tab: "workflows", workflow: id })} onDeployed={loadList} />
      : <div className="page-stack">
        <div className="n8n-split">
          <div className="n8n-split-list">
          <section className="workspace-module-card"><div className="workspace-module-head"><div><h2>Automations</h2><p>Activate to start one, stop to pause it.</p></div></div>
            {toggleError !== null && <div style={{ padding: 12 }}><ErrorDetail error={toggleError} /></div>}
            {!list?.workflows.length ? <Empty icon={<Workflow size={20} />} title="No automations yet" body="Build one in the Builder tab." /> : <div className="history-rows">{list.workflows.map((wf) => <div className="history-row auto-row" key={wf.id}>
              <strong>{wf.name}</strong><span className={`status-chip ${wf.active ? "tone-ok" : "tone-note"}`}>{wf.active ? "Running" : "Stopped"}</span>
              <button type="button" className={wf.active ? "secondary-button" : "primary-button"} disabled={busyId === wf.id} onClick={() => void toggleActive(wf)}>{busyId === wf.id ? <LoaderCircle size={14} className="spin" /> : wf.active ? <Power size={14} /> : <Play size={14} />} {wf.active ? "Stop" : "Activate"}</button>
            </div>)}</div>}</section>
          <section className="workspace-module-card"><div className="workspace-module-head"><div><h2>Recent executions</h2><p>Pick one to inspect it in n8n.</p></div></div>
            {recentError !== null ? <div style={{ padding: 12 }}><ErrorDetail error={recentError} /></div> : recent === null ? <div className="module-loading"><LoaderCircle className="spin" size={16} /> Loading…</div> : <ExecutionList rows={recent} names={names} selected={selectedExec?.id ?? null} onSelect={setSelectedExec} />}</section></div>
          {selectedExec?.workflow_id ? <N8nFrame path={`/workflow/${encodeURIComponent(selectedExec.workflow_id)}/executions/${encodeURIComponent(selectedExec.id)}`} title={`n8n execution ${selectedExec.id}`} />
            : <section className="workspace-module-card"><Empty icon={<History size={20} />} title="Select an execution" body="Its full run — every node's input and output — opens here in n8n." /></section>}
        </div>
      </div>}
  </div>;
}
