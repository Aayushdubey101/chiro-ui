import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { AlertCircle, ArrowUp, Bookmark, Cpu, FolderKanban, LoaderCircle, Sparkles, StopCircle } from "lucide-react";
import { ApiError, createWorkspaceItem, eventText, executeQuery, loadConfig, loadModelsStatus, parseRun } from "./api";
import type { JsonRecord, RunSummary, StreamEvent } from "./types";
import { asRecord, asText } from "./types";
import { useProject } from "./App";
import { setLastRun } from "./lastRun";
import { DemoDataBadge, ErrorDetail, LocalOnlyBadge, hintOf } from "./RunPanels";
import { FormattedText, RunResultCard, liveProgress, runStatus } from "./RunResult";

type Message = { id: string; role: "user" | "assistant"; content: string; failed?: boolean };

const STARTERS = [
  { title: "Research and summarize", hint: "Search, read sources, write a brief", prompt: "Research the main ideas behind retrieval-augmented generation and write a short summary with sources." },
  { title: "Plan a small project", hint: "Split the work into steps", prompt: "Plan a small todo web app: list its core features, propose a database schema and outline the main API routes." },
  { title: "Write and explain code", hint: "Draft, then explain it", prompt: "Write a Python function that returns the n-th Fibonacci number iteratively, with a docstring, then explain how it works." },
];

/** Computer mode as a conversation: same layout and visual language as Chat, local-only parallel execution (unchanged). */
export function ComputerPage({ demoMode }: { demoMode: boolean }) {
  const { currentProjectId, setCurrentProjectId, projects } = useProject();
  const [serverConfig, setServerConfig] = useState<JsonRecord | null>(null);
  const [ollamaReachable, setOllamaReachable] = useState<boolean | null>(null);
  const [networkTools, setNetworkTools] = useState(false);
  const [allowWeb, setAllowWeb] = useState(true);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [events, setEvents] = useState<StreamEvent[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [errorHint, setErrorHint] = useState<string | undefined>(undefined);
  const [run, setRun] = useState<RunSummary | null>(null);
  const [saveState, setSaveState] = useState("");
  const [lastPrompt, setLastPrompt] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([loadModelsStatus(demoMode, controller.signal), loadConfig(demoMode, controller.signal)])
      .then(([status, cfg]) => { setOllamaReachable(status.ollamaReachable); setNetworkTools(status.localNetworkTools); setServerConfig(cfg); })
      .catch((cause) => {
        if (controller.signal.aborted || (cause instanceof DOMException && cause.name === "AbortError")) return;
        setError(cause instanceof Error ? cause.message : "Could not read the backend status.");
      });
    return () => controller.abort();
  }, [demoMode]);
  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => { if (messages.length) scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }); }, [messages, run, error]);

  const webOn = networkTools && allowWeb;
  const noLocal = serverConfig?.allow_ollama === false;

  const submit = async (event?: FormEvent, retryPrompt?: string) => {
    event?.preventDefault();
    const prompt = (retryPrompt ?? input).trim();
    if (!prompt || running) return;
    if (noLocal) { setError("Local inference is disabled by server configuration (CHIRO_LLM_MODE is Cloud-only). Computer mode requires local Ollama models."); return; }
    setLastPrompt(prompt);
    setInput(""); setError(""); setErrorHint(undefined); setRun(null); setSaveState(""); setEvents([]); setRunning(true);
    const assistantId = `assistant-${Date.now()}`;
    setMessages((current) => [...current, { id: `user-${Date.now()}`, role: "user", content: prompt }, { id: assistantId, role: "assistant", content: "" }]);
    const controller = new AbortController();
    abortRef.current = controller;
    const patch = (change: Partial<Message>) => setMessages((current) => current.map((m) => (m.id === assistantId ? { ...m, ...change } : m)));
    try {
      await executeQuery(
        prompt,
        (next) => {
          setEvents((current) => [...current, next]);
          if (next.node === "error") {
            setError(asText(next.data.message ?? next.data.detail, "Task execution failed."));
            const info = asRecord(next.data.error_info);
            setErrorHint(typeof info.hint === "string" ? info.hint : undefined);
            patch({ content: "This run ended with an error. Review the error details before trying again.", failed: true });
            return;
          }
          if (next.node === "done") {
            const finished = parseRun(next.data.run);
            if (finished) { setRun(finished); setLastRun(finished, prompt); if (runStatus(finished).key === "failed") patch({ failed: true }); }
          }
          const text = eventText(next);
          if (text) patch({ content: text });
        },
        controller.signal,
        demoMode,
        { execution_mode: "computer", provider_policy: "local_only", execution_strategy: "parallel", project_id: currentProjectId, network_tools: webOn ? undefined : false },
      );
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") {
        patch({ content: "Run cancelled." });
      } else {
        setError(cause instanceof Error ? cause.message : "Execution failed.");
        setErrorHint(hintOf(cause));
        patch({ content: "This run stopped before an answer was assembled. Review the error details before trying again.", failed: true });
      }
    } finally { setRunning(false); abortRef.current = null; }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); }
  };

  return <>
    {demoMode && <div className="demo-banner"><Sparkles size={15} /><span><DemoDataBadge /> sample data only; no computer or Ollama service is connected.</span></div>}
    <div className="chat-shell computer-shell">
      <div className="chat-scroll" ref={scrollRef}>
        {messages.length === 0 ? <div className="chat-welcome">
          <div className="welcome-orbit"><Cpu size={22} /></div>
          <h1>What should the computer do?</h1>
          <p>Chiro splits the task into steps and runs them in parallel on your local models. Nothing is sent to a cloud provider.</p>
          <div className="suggestion-grid">
            {STARTERS.map((s) => <button key={s.title} onClick={() => setInput(s.prompt)}><span className="suggestion-icon mint"><Cpu size={18} /></span><span><strong>{s.title}</strong><small>{s.hint}</small></span></button>)}
          </div>
          {error && <div className="chat-welcome-error"><ErrorDetail error={new ApiError(error, { hint: errorHint })} /></div>}
        </div> : <div className="message-list">
          {messages.map((message) => <div className={`message-row ${message.role}`} key={message.id}>
            <div className={`message-avatar ${message.role === "assistant" ? "chiro-avatar" : "user-avatar"}`}>{message.role === "assistant" ? <img src="/chiro-mark.svg" alt="" /> : "Y"}</div>
            <div className="message-body"><div className="message-meta"><strong>{message.role === "assistant" ? "Chiro Computer" : "You"}</strong>{message.role === "assistant" && message.failed && <span className="sample-tag failed-tag">Run failed</span>}</div>
              {message.content ? <div className={`assistant-copy ${message.failed ? "assistant-copy-error" : ""}`}>{message.role === "assistant" && !message.failed ? <FormattedText text={message.content} /> : message.content}</div>
                : message.role === "assistant" ? <div className="thinking-row" role="status"><LoaderCircle size={16} className="spin" /> {liveProgress(events)}<span className="progress-track"><i /></span></div> : null}
            </div>
          </div>)}
          {run && !running && <RunResultCard run={run}>
            <button className="secondary-button" disabled={!run.finalResponse || saveState === "saving"} onClick={() => {
              setSaveState("saving");
              void createWorkspaceItem("creations", { title: (messages.find((m) => m.role === "user")?.content ?? "Computer result").slice(0, 80), content: run.finalResponse ?? "", projectId: run.projectId, metadata: { execution_id: run.executionId, mode: "computer", models: run.tasks.map((t) => t.model) } })
                .then(() => setSaveState("saved")).catch((cause) => setSaveState(cause instanceof Error ? `Could not save: ${cause.message}` : "Could not save"));
            }}><Bookmark size={14} /> Save as creation</button>
            {saveState && <small className="subtle-note">{saveState === "saving" ? "Saving…" : saveState === "saved" ? "Saved to Creations" : saveState}</small>}
          </RunResultCard>}
          {error && <ErrorDetail error={new ApiError(error, { hint: errorHint })} onRetry={lastPrompt && !running ? () => void submit(undefined, lastPrompt) : undefined} />}
        </div>}
      </div>

      <div className="chat-dock">
        {ollamaReachable === false && !noLocal && <div className="error-banner dock-banner" role="alert"><AlertCircle size={16} /><span><strong>Ollama is not reachable.</strong> Start it with <code>ollama serve</code>; Computer mode never falls back to cloud.</span></div>}
        {noLocal && <div className="error-banner dock-banner" role="alert"><AlertCircle size={16} /><span><strong>Computer mode is unavailable.</strong> Local inference is disabled by the server (Cloud-only mode).</span></div>}
        <form className="composer" onSubmit={(event) => void submit(event)}>
          <textarea value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={onKeyDown} placeholder="Describe a task for the computer…" rows={2} disabled={running || noLocal} aria-label="Computer task input" />
          <div className="composer-bar">
            <div className="composer-options">
              <div className="policy-control" title="Active project">
                <span className="policy-label"><FolderKanban size={14} /> Project</span>
                <select id="computer-project-select" className="policy-select" value={currentProjectId} onChange={(event) => setCurrentProjectId(event.target.value)} disabled={running} aria-label="Active Project">
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === "default" ? " (Default)" : ` (${p.id})`}</option>)}
                </select>
              </div>
              <div className="policy-control" data-testid="web-tools-control">
                <span className={`policy-badge ${webOn ? "hybrid" : "local-only"}`} data-testid="web-tools-badge">{webOn ? "LOCAL MODELS · WEB TOOLS ON" : "LOCAL ONLY · NO NETWORK"}</span>
                <label className="policy-label" title={networkTools ? "Allow web search and page fetch for this run" : "The server forbids web tools (set CHIRO_LOCAL_NETWORK_TOOLS=true)"}>
                  <input type="checkbox" data-testid="allow-web-tools" checked={webOn} disabled={!networkTools || running} onChange={(e) => setAllowWeb(e.target.checked)} aria-label="Allow web tools" /> Web tools{!networkTools ? " (off on server)" : ""}
                </label>
              </div>
              <LocalOnlyBadge />
            </div>
            <div className="composer-actions">
              {running ? <button type="button" className="stop-button" onClick={() => abortRef.current?.abort()}><StopCircle size={16} /> Stop</button>
                : <button type="submit" className="send-button primary-button" disabled={!input.trim() || noLocal} aria-label="Run task"><span>Run task</span><ArrowUp size={16} /></button>}
            </div>
          </div>
        </form>
        <p className="composer-hint"><Cpu size={14} /> Local models · parallel execution · <span data-testid="network-tools-status">Network tools: {networkTools ? "enabled (CHIRO_LOCAL_NETWORK_TOOLS)" : "disabled (local-only)"}</span> <span data-testid="web-tools-disclosure">{webOn ? "Search queries and fetched URLs leave this machine; model inference stays local." : "Nothing leaves this machine."}</span></p>
      </div>
    </div>
  </>;
}
