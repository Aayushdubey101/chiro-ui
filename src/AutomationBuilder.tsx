import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowUp, Bot, LoaderCircle, Rocket, StopCircle, Workflow } from "lucide-react";
import { deployN8nWorkflow, eventText, executeQuery, loadModelsStatus } from "./api";
import { useProject } from "./App";
import { BUILDER_PROMPT, extractJson, normalizeWorkflow, type DraftWorkflow } from "./automationJson";
import { usablePolicy } from "./RunPanels";
import { FormattedText } from "./RunResult";
import type { ProviderPolicy } from "./types";

interface Turn { id: string; role: "user" | "assistant"; text: string; draft?: DraftWorkflow; problem?: string; deployed?: { id: string; name: string }; deploying?: boolean; deployError?: string }

const IDEAS = ["Every morning at 9, fetch https://example.com and send me the page title by email", "When a webhook receives a lead, add a row to a Google Sheet", "Every hour, call an API and post the result to Slack"];

/** A chat that only builds n8n workflows: the agent writes the JSON, "Deploy" creates it (inactive) in the real n8n. */
export function AutomationBuilder({ demoMode, onOpen, onDeployed }: { demoMode: boolean; onOpen: (id: string) => void; onDeployed: () => void }) {
  const { currentProjectId } = useProject();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [running, setRunning] = useState(false);
  const [policy, setPolicy] = useState<ProviderPolicy>("hybrid");
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }); }, [turns]);
  useEffect(() => {
    const c = new AbortController();
    void loadModelsStatus(demoMode, c.signal).then((s) => setPolicy((p) => usablePolicy(p, s))).catch(() => undefined);
    return () => c.abort();
  }, [demoMode]);

  const patch = (id: string, change: Partial<Turn>) => setTurns((cur) => cur.map((t) => (t.id === id ? { ...t, ...change } : t)));

  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    const request = input.trim();
    if (!request || running) return;
    const lastDraft = [...turns].reverse().find((t) => t.draft)?.draft;
    const current = lastDraft ? `Current workflow to modify:\n${JSON.stringify({ name: lastDraft.name, nodes: lastDraft.nodes.map(({ id: _id, ...n }) => n), connections: lastDraft.connections })}\n` : "";
    const prompt = `${BUILDER_PROMPT}\n${current}User request: ${request}`;
    const stamp = Date.now();
    const assistantId = `a-${stamp}`;
    setInput(""); setRunning(true);
    setTurns((cur) => [...cur, { id: `u-${stamp}`, role: "user", text: request }, { id: assistantId, role: "assistant", text: "" }]);
    const controller = new AbortController(); abortRef.current = controller;
    let reply = "";
    try {
      await executeQuery(prompt, (next) => {
        if (next.node === "error") throw new Error(String(next.data.message ?? "The agent reported an error."));
        const text = eventText(next);
        if (text) reply = text;
      }, controller.signal, demoMode, { execution_mode: "chat", provider_policy: policy, execution_strategy: "sequential", project_id: currentProjectId });
      const parsed = normalizeWorkflow(extractJson(reply));
      const prose = reply.replace(/```[\s\S]*?```/g, "").trim();
      if (typeof parsed === "string") patch(assistantId, { text: prose || reply, problem: `${parsed} Describe it again, or add more detail.` });
      else patch(assistantId, { text: prose, draft: parsed });
    } catch (cause) {
      patch(assistantId, { text: reply, problem: cause instanceof DOMException && cause.name === "AbortError" ? "Stopped." : cause instanceof Error ? cause.message : "The agent could not answer." });
    } finally { setRunning(false); abortRef.current = null; }
  };

  const deploy = async (turn: Turn) => {
    if (!turn.draft) return;
    patch(turn.id, { deploying: true, deployError: undefined });
    try {
      const { nodes, connections, name } = turn.draft;
      const done = await deployN8nWorkflow({ name, nodes, connections });
      patch(turn.id, { deploying: false, deployed: done });
      onDeployed();
    } catch (cause) { patch(turn.id, { deploying: false, deployError: cause instanceof Error ? cause.message : "Deploy failed." }); }
  };

  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); }
  };

  return <div className="ab-shell">
    <div className="ab-scroll" ref={scrollRef}>
      {turns.length === 0 ? <div className="ab-welcome">
        <span className="module-empty-icon"><Workflow size={22} /></span>
        <h2>What should be automated?</h2>
        <p>Describe it in plain words. The agent writes the n8n workflow, you deploy it, then finish setup (API keys, credentials) in the Workflows tab.</p>
        <div className="ab-ideas">{IDEAS.map((idea) => <button key={idea} type="button" className="secondary-button" onClick={() => setInput(idea)}>{idea}</button>)}</div>
      </div> : turns.map((turn) => <div className={`ab-turn ${turn.role}`} key={turn.id}>
        {turn.role === "user" ? <div className="ab-bubble">{turn.text}</div> : <div className="ab-reply">
          <span className="ab-avatar"><Bot size={16} /></span>
          <div className="ab-body">
            {!turn.text && !turn.problem && !turn.draft ? <span className="thinking-row" role="status"><span /><span /><span /> Designing the workflow…</span> : null}
            {turn.text && <FormattedText text={turn.text} />}
            {turn.problem && <p className="ab-problem" role="alert">{turn.problem}</p>}
            {turn.draft && <div className="ab-draft">
              <strong>{turn.draft.name}</strong>
              <div className="ab-nodes">{turn.draft.nodes.map((n) => <span className="status-chip tone-note" key={n.id}>{n.name}</span>)}</div>
              <details><summary>View JSON</summary><pre>{JSON.stringify({ name: turn.draft.name, nodes: turn.draft.nodes, connections: turn.draft.connections }, null, 2)}</pre></details>
              {turn.deployed ? <div className="ab-done"><span>Deployed (inactive). Open it to add credentials, then activate it from Executions.</span>
                <button type="button" className="primary-button" onClick={() => onOpen(turn.deployed!.id)}>Open in n8n</button></div>
                : <button type="button" className="primary-button" disabled={turn.deploying} onClick={() => void deploy(turn)}>{turn.deploying ? <LoaderCircle size={15} className="spin" /> : <Rocket size={15} />} Deploy to n8n</button>}
              {turn.deployError && <p className="ab-problem" role="alert">{turn.deployError}</p>}
            </div>}
          </div>
        </div>}
      </div>)}
    </div>
    <form className="composer ab-composer" onSubmit={(event) => void send(event)}>
      <textarea value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={onKey} placeholder={turns.some((t) => t.draft) ? "Ask for a change, or describe another automation…" : "Describe what you want to automate…"} rows={2} disabled={running} aria-label="Describe an automation" />
      <div className="composer-bar"><span className="subtle-note">Nothing runs until you activate it in n8n.</span>
        <div className="composer-actions">{running ? <button type="button" className="stop-button" onClick={() => abortRef.current?.abort()}><StopCircle size={16} /> Stop</button> : <button type="submit" className="send-button" disabled={!input.trim()} aria-label="Send"><span>Build</span><ArrowUp size={16} /></button>}</div></div>
    </form>
  </div>;
}
