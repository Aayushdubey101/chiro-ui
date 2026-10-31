import { AlertTriangle, CheckCircle2, CircleX, Clock3, Cpu, GitBranch, Lock, RotateCcw, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { Link } from "react-router-dom";
import { ApiError } from "./api";
import type { ExecutionStrategy, ProviderPolicy, RunSummary, RunTask } from "./types";

export interface ModeAvailability {
  allowOllama?: boolean;
  allowCloud?: boolean;
  parallelEnabled?: boolean;
}

/** Policy that follows the backend mode (ollama -> local_only, cloud -> cloud, hybrid -> hybrid). */
export function defaultPolicy(a: ModeAvailability): ProviderPolicy {
  if (a.allowCloud === false) return "local_only";
  if (a.allowOllama === false) return "cloud";
  return "hybrid";
}

/** Keep `policy` if the server allows it, otherwise fall back to the backend default (never a disabled option). */
export function usablePolicy(policy: ProviderPolicy, a: ModeAvailability): ProviderPolicy {
  const ok = policy === "local_only" ? a.allowOllama !== false : policy === "cloud" ? a.allowCloud !== false : a.allowCloud !== false && a.allowOllama !== false;
  return ok ? policy : defaultPolicy(a);
}

export function DemoDataBadge() {
  return <span className="demo-data-badge"><Sparkles size={11} /> DEMO DATA</span>;
}

export function LocalOnlyBadge() {
  return <span className="local-only-badge" title="Computer Mode never sends anything to a cloud provider"><Lock size={11} /> LOCAL-ONLY</span>;
}

/** Provider policy + execution strategy selectors, disabled per what the server's CHIRO_LLM_MODE allows. */
export function ExecutionControls({ policy, onPolicy, strategy, onStrategy, disabled, availability, idPrefix = "exec" }: {
  policy: ProviderPolicy;
  onPolicy: (value: ProviderPolicy) => void;
  strategy: ExecutionStrategy;
  onStrategy: (value: ExecutionStrategy) => void;
  disabled?: boolean;
  availability: ModeAvailability | null;
  idPrefix?: string;
}) {
  const noCloud = availability?.allowCloud === false;
  const noLocal = availability?.allowOllama === false;
  const noParallel = availability?.parallelEnabled === false;
  return <>
    <div className="policy-control" title="Provider execution policy">
      <span className="policy-label"><Zap size={13} /> Policy:</span>
      <select id={`${idPrefix}-policy-select`} className="policy-select" value={policy} onChange={(event) => onPolicy(event.target.value as ProviderPolicy)} disabled={disabled} aria-label="Provider policy">
        <option value="hybrid" disabled={noCloud || noLocal}>Hybrid{noCloud || noLocal ? " (off on server)" : ""}</option>
        <option value="cloud" disabled={noCloud}>Cloud only{noCloud ? " (off on server)" : ""}</option>
        <option value="local_only" disabled={noLocal}>Local only{noLocal ? " (off on server)" : ""}</option>
      </select>
    </div>
    <div className="policy-control" title="Execution strategy">
      <span className="policy-label"><GitBranch size={13} /> Strategy:</span>
      <select id={`${idPrefix}-strategy-select`} className="policy-select" value={strategy} onChange={(event) => onStrategy(event.target.value as ExecutionStrategy)} disabled={disabled} aria-label="Execution strategy">
        <option value="sequential">Sequential</option>
        <option value="parallel" disabled={noParallel}>Parallel{noParallel ? " (off on server)" : ""}</option>
      </select>
    </div>
  </>;
}

/** Structured backend error: message + hint, pull commands and provider names (never key values). */
export function ErrorDetail({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message = error instanceof Error ? error.message : String(error);
  const api = error instanceof ApiError ? error : undefined;
  return <div className="error-banner error-detail" role="alert">
    <AlertTriangle size={14} />
    <span>
      {message}
      {api?.hint && <small className="error-hint">{api.hint}</small>}
      {api?.pullCommands?.length ? <small className="error-hint">Run: {api.pullCommands.map((cmd) => <code key={cmd}>{cmd}</code>)}</small> : null}
      {api?.providers?.length ? <small className="error-hint">Providers: {api.providers.join(", ")}</small> : null}
    </span>
    {onRetry && <button onClick={onRetry}>Retry</button>}
  </div>;
}

/** One-line remediation for a failed request: server hint, pull commands or provider names. */
export function hintOf(cause: unknown): string | undefined {
  if (!(cause instanceof ApiError)) return undefined;
  if (cause.hint) return cause.hint;
  if (cause.pullCommands?.length) return `Run: ${cause.pullCommands.join("; ")}`;
  if (cause.providers?.length) return `Providers: ${cause.providers.join(", ")}`;
  return undefined;
}

const seconds = (ms?: number) => (ms === undefined ? "—" : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);

function statusIcon(status: string) {
  const s = status.toUpperCase();
  if (s === "SUCCESS") return <CheckCircle2 size={14} className="task-ok" />;
  if (s === "SKIPPED") return <AlertTriangle size={14} className="task-warn" />;
  return <CircleX size={14} className="task-bad" />;
}

/** Validation said "failed" but every task SUCCEEDED: the small-model checker is inconclusive, not the run failed. */
export const qualityInconclusive = (run: RunSummary | null | undefined): boolean =>
  !!run && run.validationPassed === false && run.tasks.length > 0 && run.tasks.every((task) => task.status.toUpperCase() === "SUCCESS");

export function RunSummaryBar({ run }: { run: RunSummary }) {
  const failed = run.tasks.filter((task) => task.status.toUpperCase() !== "SUCCESS").length;
  return <div className="run-summary-bar" aria-label="Run summary">
    <span className="run-chip"><strong>{run.executionMode}</strong> mode</span>
    <span className="run-chip"><strong>{run.providerPolicy}</strong></span>
    <span className="run-chip"><strong>{run.executionStrategy}</strong></span>
    <span className="run-chip"><Clock3 size={11} /> {seconds(run.durationMs)}</span>
    <span className="run-chip">{run.tasks.length} task{run.tasks.length === 1 ? "" : "s"}{failed ? ` · ${failed} not successful` : ""}</span>
    {run.reflectionCycles !== null && run.reflectionCycles !== undefined && <span className="run-chip"><RotateCcw size={11} /> {run.reflectionCycles} reflection cycle{run.reflectionCycles === 1 ? "" : "s"}</span>}
    {run.validationPassed !== null && run.validationPassed !== undefined && (qualityInconclusive(run)
      ? <span className="run-chip" data-testid="quality-inconclusive" title="All tasks succeeded; the automated quality check could not confirm the answer. Review it yourself."><ShieldCheck size={11} /> Quality check inconclusive</span>
      : <span className={`run-chip ${run.validationPassed ? "chip-ok" : "chip-bad"}`}><ShieldCheck size={11} /> validation {run.validationPassed ? "passed" : "failed"}</span>)}
    {run.metaModel && <span className="run-chip"><Cpu size={11} /> planner: {run.metaModel}</span>}
  </div>;
}

export function RunTaskRow({ task }: { task: RunTask }) {
  return <div className={`run-task ${task.status.toUpperCase() === "SUCCESS" ? "" : "run-task-bad"}`}>
    <span className="run-task-status">{statusIcon(task.status)}</span>
    <div className="run-task-main">
      <div className="run-task-title"><strong>{task.id}</strong><span>{task.description}</span></div>
      <div className="run-task-meta">
        <span><Cpu size={11} /> {task.model ?? "no model"}{task.provider ? ` · ${task.provider}` : ""}</span>
        <span><Clock3 size={11} /> {seconds(task.latencyMs)}</span>
        <span>{task.status}</span>
        {task.agent && <span>{task.agent}</span>}
        {task.group !== null && task.group !== undefined && <span>wave {task.group + 1}</span>}
        {task.dependsOn.length > 0 && <span>after {task.dependsOn.join(", ")}</span>}
        {task.fallback && <span className="fallback-badge" title={task.excludedModels.length ? `Excluded: ${task.excludedModels.join(", ")}` : undefined}>↻ fallback/retry · {task.attempts} attempt{task.attempts === 1 ? "" : "s"}</span>}
      </div>
      {task.error && <div className="run-task-error">{task.errorInfo?.code ? `[${task.errorInfo.code}] ` : ""}{task.error}{task.errorInfo?.hint && <small>{task.errorInfo.hint}</small>}</div>}
    </div>
  </div>;
}

export function RunTasks({ run }: { run: RunSummary }) {
  if (!run.tasks.length) return <div className="subtle-note">The run returned no subtasks.</div>;
  return <div className="run-task-list">{run.tasks.map((task) => <RunTaskRow key={task.id} task={task} />)}</div>;
}

/** Execution order: DAG waves for parallel runs, a single lane for sequential runs. */
export function RunWaves({ run }: { run: RunSummary }) {
  const byId = new Map(run.tasks.map((task) => [task.id, task]));
  const waves = run.groups && run.groups.length ? run.groups : run.tasks.map((task) => [task.id]);
  return <div className="run-waves">{waves.map((wave, index) => <div className="run-wave" key={index}>
    <div className="run-wave-head">{run.groups ? `Wave ${index + 1}${wave.length > 1 ? " · parallel" : ""}` : `Step ${index + 1}`}</div>
    {wave.map((id) => {
      const task = byId.get(id);
      return <div className={`run-wave-task ${task && task.status.toUpperCase() !== "SUCCESS" ? "run-task-bad" : ""}`} key={id}>
        <strong>{id}</strong><span>{task?.model ?? "—"}</span><small>{task ? seconds(task.latencyMs) : ""}{task && task.dependsOn.length ? ` · after ${task.dependsOn.join(", ")}` : ""}</small>
      </div>;
    })}
  </div>)}</div>;
}

/** What the agent's tools actually did: files written, pages visited, n8n calls. */
export function RunActivity({ run }: { run: RunSummary }) {
  const skills = run.skills ?? [];
  if (!run.files.length && !run.pages.length && !run.automation.length && !run.searches.length && !skills.length) return null;
  const sources = run.pages.filter((p) => !p.blocked && p.url);
  return <div className="run-activity">
    {run.files.length > 0 && <div><strong>Files created/changed</strong>{run.files.map((f, i) => <span className="run-chip" key={i}>{f.op}: {f.path}{f.bytes ? ` (${f.bytes} B)` : ""}</span>)} <Link to="/workspace" className="link-button">Open workspace</Link></div>}
    {run.pages.length > 0 && <div><strong>Pages visited</strong>{run.pages.map((p, i) => <span className={`run-chip ${p.blocked ? "chip-bad" : ""}`} key={i} title={p.url}>{p.blocked ? "blocked" : p.status ?? "?"} · {p.title || p.url}</span>)}</div>}
    {run.searches.length > 0 && <div data-testid="run-searches"><strong>Search queries issued</strong>{run.searches.map((q, i) => <span className={`run-chip ${q.error ? "chip-bad" : ""}`} key={i} title={q.error ?? undefined}>{q.provider ?? "?"} · {q.query} · {q.results ?? 0} result{q.results === 1 ? "" : "s"}</span>)}</div>}
    {sources.length > 0 && <div data-testid="run-sources"><strong>Sources</strong>{sources.map((p, i) => <a className="run-chip" key={i} href={p.url} target="_blank" rel="noreferrer">{p.url}</a>)}</div>}
    {skills.length > 0 && <div data-testid="run-skills"><strong>Skills used</strong>{skills.map((s) => <span className="run-chip" key={s.id} title={s.matched.length ? `Matched: ${s.matched.join(", ")}` : undefined}>{s.name}</span>)}</div>}
    {run.automation.length > 0 && <div><strong>n8n</strong>{run.automation.map((a, i) => <span className={`run-chip ${a.ok ? "chip-ok" : "chip-bad"}`} key={i}>{a.webhook_path}: {a.ok ? "ok" : a.code}</span>)}</div>}
  </div>;
}
