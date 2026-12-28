import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, CircleX, Clock3, FileText, Globe2, Info } from "lucide-react";
import type { RunSummary, StreamEvent } from "./types";
import { asArray, asRecord } from "./types";
import { RunActivity, RunSummaryBar, RunTasks, RunWaves } from "./RunPanels";

export type RunTone = "ok" | "note" | "warn" | "bad";
export interface RunStatusInfo { key: string; label: string; tone: RunTone; reason: string }

const LABELS: Record<string, { label: string; tone: RunTone }> = {
  completed: { label: "Completed", tone: "ok" },
  completed_with_notes: { label: "Completed with notes", tone: "note" },
  partial: { label: "Partially completed", tone: "warn" },
  failed: { label: "Failed", tone: "bad" },
};

/** The run's status for the default UI. Uses the backend's `outcome`; on an older backend it is derived
 *  only from recorded task statuses, the response text and the validation flag - never invented. */
export function runStatus(run: RunSummary): RunStatusInfo {
  if (run.outcome && LABELS[run.outcome]) return { key: run.outcome, ...LABELS[run.outcome], reason: run.outcomeReason ?? "" };
  const upper = (s: string) => s.toUpperCase();
  const missing = run.tasks.filter((t) => upper(t.status) === "FAILED" || (upper(t.status) === "SKIPPED" && t.error)).length;
  let key: string; let reason: string;
  if (!run.finalResponse?.trim()) { key = "failed"; reason = "No response was produced."; }
  else if (missing) { key = "partial"; reason = `${missing} of ${run.tasks.length} tasks did not finish.`; }
  else if (run.validationPassed === false) { key = "completed_with_notes"; reason = "The automated quality check could not confirm the answer."; }
  else { key = "completed"; reason = "All tasks finished."; }
  return { key, ...LABELS[key], reason };
}

const TONE_ICON: Record<RunTone, ReactNode> = {
  ok: <CheckCircle2 size={16} />, note: <Info size={16} />, warn: <AlertTriangle size={16} />, bad: <CircleX size={16} />,
};

export function RunStatusChip({ run }: { run: RunSummary }) {
  const status = runStatus(run);
  return <span className={`status-chip tone-${status.tone}`} data-testid="run-status" data-outcome={status.key}>{TONE_ICON[status.tone]}{status.label}</span>;
}

const STAGE_LABEL: Record<string, string> = { plan: "Plan", route: "Model selection", execute: "Execution", review: "Review", verify: "Quality check", assemble: "Final answer" };
const STAGE_STATE: Record<string, string> = { ok: "Done", partial: "Partly done", failed: "Problem", inconclusive: "Inconclusive", disabled: "Turned off", not_run: "Did not run" };

const seconds = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);

/** Backend `run.stages`: real status and, only where the backend measured it, real duration. */
export function RunStages({ run }: { run: RunSummary }) {
  if (!run.stages?.length) return null;
  return <ol className="stage-list" aria-label="Execution stages">
    {run.stages.map((stage) => <li className={`stage-item stage-${stage.status}`} key={stage.id}>
      <span className="stage-name">{STAGE_LABEL[stage.id] ?? stage.id}</span>
      <span className="stage-state">{STAGE_STATE[stage.status] ?? stage.status}</span>
      <span className="stage-time">{stage.durationMs !== null ? seconds(stage.durationMs) : "not timed"}</span>
      {stage.note && <small>{stage.note}</small>}
    </li>)}
  </ol>;
}

/** Result of a finished run: status first, artifacts next, everything technical collapsed. */
export function RunResultCard({ run, answer, children }: { run: RunSummary; answer?: string; children?: ReactNode }) {
  const status = runStatus(run);
  const sources = run.pages.filter((p) => !p.blocked && p.url);
  return <section className={`run-result tone-${status.tone}`} aria-label="Run result">
    <div className="run-result-head">
      <RunStatusChip run={run} />
      {run.durationMs !== undefined && <span className="run-result-meta"><Clock3 size={14} /> {seconds(run.durationMs)}</span>}
      <span className="run-result-meta">{run.tasks.length} task{run.tasks.length === 1 ? "" : "s"}</span>
    </div>
    {status.reason && <p className="run-result-reason">{status.reason}</p>}
    {answer && <div className="run-answer" data-testid="run-answer"><FormattedText text={answer} /></div>}
    {(run.files.length > 0 || sources.length > 0) && <div className="run-artifacts">
      {run.files.map((f, i) => <span className="artifact" key={`f${i}`}><FileText size={14} /> {f.op}: {f.path}</span>)}
      {sources.slice(0, 4).map((p, i) => <a className="artifact" key={`s${i}`} href={p.url} target="_blank" rel="noreferrer" title={p.url}><Globe2 size={14} /> {p.title || p.url}</a>)}
    </div>}
    {children && <div className="run-result-actions">{children}</div>}
    <details className="exec-details">
      <summary><span>Execution details</span><ChevronDown size={16} /></summary>
      <div className="exec-details-body">
        <RunStages run={run} />
        {run.quality && run.quality.state !== "not_run" && <p className="exec-quality">Quality check: {run.quality.summary}</p>}
        <RunSummaryBar run={run} />
        {run.groups && run.groups.length > 1 && <RunWaves run={run} />}
        <RunTasks run={run} />
        <RunActivity run={run} />
      </div>
    </details>
  </section>;
}

const INLINE = /(\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))/g;

function inlineNodes(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let index = 0;
  for (const match of text.matchAll(INLINE)) {
    const token = match[0];
    const at = match.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const k = `${key}-${index++}`;
    if (token.startsWith("**")) out.push(<strong key={k}>{token.slice(2, -2)}</strong>);
    else if (token.startsWith("`")) out.push(<code key={k}>{token.slice(1, -1)}</code>);
    else { const link = /^\[([^\]]+)\]\((https?:[^)]+)\)$/.exec(token); out.push(link ? <a key={k} href={link[2]} target="_blank" rel="noreferrer">{link[1]}</a> : token); }
    last = at + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Light, safe markdown for model answers: headings, lists, code blocks, bold, inline code, http(s) links.
 *  Everything is rendered as React text nodes (never as HTML), so the answer cannot inject markup. */
export function FormattedText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flushParagraph = () => {
    if (!paragraph.length) return;
    const key = `p${blocks.length}`;
    const content: ReactNode[] = [];
    paragraph.forEach((pLine, idx) => {
      if (idx > 0) content.push(<br key={`${key}-br-${idx}`} />);
      content.push(...inlineNodes(pLine, `${key}-${idx}`));
    });
    blocks.push(<p key={key}>{content}</p>);
    paragraph = [];
  };
  const flushList = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    blocks.push(<Tag key={`l${blocks.length}`}>{list.items.map((item, i) => <li key={i}>{inlineNodes(item, `l${blocks.length}-${i}`)}</li>)}</Tag>);
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim().startsWith("```")) {
      flushParagraph(); flushList();
      const code: string[] = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith("```"); i++) code.push(lines[i]);
      blocks.push(<pre key={`c${blocks.length}`}><code>{code.join("\n")}</code></pre>);
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (heading) { flushParagraph(); flushList(); blocks.push(<h4 key={`h${blocks.length}`}>{inlineNodes(heading[2], `h${blocks.length}`)}</h4>); }
    else if (bullet || numbered) { flushParagraph(); const ordered = Boolean(numbered); if (list && list.ordered !== ordered) flushList(); list = list ?? { ordered, items: [] }; list.items.push((bullet ?? numbered)![1]); }
    else if (!line.trim()) { flushParagraph(); flushList(); }
    else { flushList(); paragraph.push(line.trim()); }
  }
  flushParagraph(); flushList();
  return <div className="rich-text">{blocks}</div>;
}

/** Live progress while a run is streaming. Counts come only from stream events actually received. */
export function liveProgress(events: StreamEvent[]): string {
  if (!events.length) return "Starting…";
  const planned = events.find((e) => e.node === "planner");
  const total = asArray(asRecord(planned?.data).subtasks).length;
  const done = new Set<string>();
  for (const e of events) {
    if (e.node === "task") { const id = asRecord(asRecord(e.data).task).id; if (typeof id === "string") done.add(id); }
    if (e.node === "executor") for (const id of Object.keys(asRecord(asRecord(e.data).results))) done.add(id);
  }
  if (!planned) return "Starting…";
  if (!total) return "Working…";
  return done.size ? `${Math.min(done.size, total)} of ${total} steps finished` : `Working on ${total} step${total === 1 ? "" : "s"}`;
}
