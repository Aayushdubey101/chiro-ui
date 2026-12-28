import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowLeft, CheckCircle2, CircleAlert, Code2, Info, LoaderCircle, MoreHorizontal, Plug, PlugZap, Plus, RefreshCw, ShieldAlert, Trash2, Unplug } from "lucide-react";
import {
  connectMcpServer, deleteMcpServer, disconnectMcpServer, loadMCPServers, loadMCPTools, loadMcpServerDetails, saveMcpServer, testMcpServer,
  toggleMCPTool, validateMcpServer, type McpServerDetails, type McpTestResult, type McpValidation,
} from "./api";
import type { JsonRecord, MCPServerItem, MCPToolItem } from "./types";
import { asArray, asRecord, asText } from "./types";
import { ErrorDetail } from "./RunPanels";
import { McpDiscover } from "./McpDiscover";
import { McpJsonWorkspace } from "./McpJson";
import "./plugins.css";
import { SkillsTab } from "./SkillsTab";
import { IntegrationLogo } from "./integrationLogos";
import { loadMcpCatalog, type McpCatalogItem } from "./api";

type Tab = "servers" | "tools" | "skills";
type Transport = "stdio" | "streamable_http" | "http";
interface FormState { id: string; name: string; transport: Transport; command: string; env: string; url: string; headers: string; timeout: string; allowedTools: string; allowLocal: boolean }
const EMPTY_FORM: FormState = { id: "", name: "", transport: "stdio", command: "", env: "", url: "", headers: "", timeout: "10", allowedTools: "", allowLocal: false };
const TRANSPORT_LABEL: Record<string, string> = { stdio: "Local command (stdio)", streamable_http: "Streamable HTTP", http: "Plain HTTP (JSON)" };

const splitCommand = (line: string): string[] => [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);

function buildConfig(form: FormState): JsonRecord {
  const config: JsonRecord = { id: form.id.trim(), name: form.name.trim(), transport: form.transport, timeout_seconds: Number(form.timeout) || 10 };
  if (form.transport === "stdio") {
    config.command = splitCommand(form.command);
    const env: Record<string, string> = {};
    for (const line of lines(form.env)) { const at = line.indexOf("="); if (at > 0) env[line.slice(0, at).trim()] = line.slice(at + 1); }
    if (Object.keys(env).length) config.env = env;
  } else {
    config.url = form.url.trim();
    const headers: Record<string, string> = {};
    for (const line of lines(form.headers)) { const at = line.indexOf(":"); if (at > 0) headers[line.slice(0, at).trim()] = line.slice(at + 1).trim(); }
    if (Object.keys(headers).length) config.headers = headers;
    if (form.allowLocal) config.allow_local = true;
  }
  const tools = form.allowedTools.split(",").map((t) => t.trim()).filter(Boolean);
  if (tools.length) config.allowed_tools = tools;
  return config;
}

function formFromConfig(raw: JsonRecord): FormState {
  const transport = (["stdio", "streamable_http", "http"].includes(String(raw.transport)) ? raw.transport : "stdio") as Transport;
  const quote = (a: string) => (/\s/.test(a) ? `"${a}"` : a);
  return { id: asText(raw.id, ""), name: asText(raw.name, ""), transport, command: asArray(raw.command).map(String).map(quote).join(" "),
    env: Object.entries(asRecord(raw.env)).map(([k, v]) => `${k}=${String(v)}`).join("\n"), url: asText(raw.url, ""),
    headers: Object.entries(asRecord(raw.headers)).map(([k, v]) => `${k}: ${String(v)}`).join("\n"), timeout: String(raw.timeout_seconds ?? 10),
    allowedTools: asArray(raw.allowed_tools).map(String).join(", "), allowLocal: raw.allow_local === true };
}

const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString() : "never");
const statusTone = (s: string) => (s === "connected" ? "tone-ok" : s === "error" ? "tone-bad" : "tone-note");
const statusLabel = (s: string) => (s === "connected" ? "Connected" : s === "error" ? "Error" : "Disconnected");

function Empty({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return <div className="module-empty"><span className="module-empty-icon">{icon}</span><strong>{title}</strong><p>{body}</p></div>;
}

function AddServerPanel({ onClose, onSaved }: { onClose: () => void; onSaved: (id: string, connect: boolean) => void }) {
  const [mode, setMode] = useState<"form" | "json">("form");
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [jsonText, setJsonText] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [validation, setValidation] = useState<McpValidation | null>(null);
  const [test, setTest] = useState<McpTestResult | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [localError, setLocalError] = useState("");
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => { setForm((f) => ({ ...f, [key]: value })); setValidation(null); setTest(null); };

  const current = (): JsonRecord | null => {
    if (mode === "form") return buildConfig(form);
    try { const parsed = JSON.parse(jsonText); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as JsonRecord; setLocalError("The JSON must be an object."); }
    catch { setLocalError("The JSON is not valid. Check commas and quotes."); }
    return null;
  };
  const switchMode = (next: "form" | "json") => {
    setLocalError("");
    if (next === "json") setJsonText(JSON.stringify(buildConfig(form), null, 2));
    else { const cfg = current(); if (!cfg) return; setForm(formFromConfig(cfg)); }
    setMode(next);
  };
  const run = async (label: string, job: () => Promise<void>) => { setBusy(label); setError(null); setLocalError(""); try { await job(); } catch (cause) { setError(cause); } finally { setBusy(null); } };
  const doValidate = () => run("validate", async () => { const cfg = current(); if (cfg) setValidation(await validateMcpServer(cfg)); });
  const doTest = () => run("test", async () => {
    const cfg = current(); if (!cfg) return;
    const check = await validateMcpServer(cfg); setValidation(check);
    if (check.valid) setTest(await testMcpServer(cfg));
  });
  const doSave = (connect: boolean) => run("save", async () => {
    const cfg = current(); if (!cfg) return;
    const check = await validateMcpServer(cfg); setValidation(check);
    if (!check.valid) return;
    await saveMcpServer(cfg);
    onSaved(String(cfg.id), connect);
  });

  return <section className="workspace-module-card mcp-add">
    <div className="workspace-module-head"><div><h2>Add MCP server</h2><p>Chiro checks the configuration on the server before anything is saved or started.</p></div><button className="secondary-button" onClick={onClose}>Close</button></div>
    <div className="mcp-add-body">
      <div className="seg" role="tablist" aria-label="Configuration style">
        <button role="tab" aria-selected={mode === "form"} className={mode === "form" ? "active" : ""} onClick={() => switchMode("form")}>Form</button>
        <button role="tab" aria-selected={mode === "json"} className={mode === "json" ? "active" : ""} onClick={() => switchMode("json")}>JSON</button>
      </div>
      {mode === "form" ? <div className="mcp-form">
        <label>Server id<input value={form.id} onChange={(e) => set("id", e.target.value)} placeholder="my-server" aria-label="Server id" maxLength={40} /></label>
        <label>Name<input value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="My MCP server" aria-label="Server name" maxLength={80} /></label>
        <label>Transport<select value={form.transport} onChange={(e) => set("transport", e.target.value as Transport)} aria-label="Transport">{Object.entries(TRANSPORT_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        {form.transport === "stdio" ? <>
          <label className="wide">Command and arguments<input value={form.command} onChange={(e) => set("command", e.target.value)} placeholder='python "C:\path\to\server.py" --stdio' aria-label="Command and arguments" /><small>Allowed programs only (for example python, node, npx, uvx). Inline code such as <code>python -c</code> is refused.</small></label>
          <label className="wide">Environment variables (one per line, NAME=value)<textarea rows={3} value={form.env} onChange={(e) => set("env", e.target.value)} aria-label="Environment variables" spellCheck={false} /><small>Values stay on the server and are never shown again.</small></label>
        </> : <>
          <label className="wide">Endpoint URL<input value={form.url} onChange={(e) => set("url", e.target.value)} placeholder="https://example.com/mcp" aria-label="Endpoint URL" /></label>
          <label className="wide">Authentication headers (one per line, Name: value)<textarea rows={3} value={form.headers} onChange={(e) => set("headers", e.target.value)} aria-label="Headers" spellCheck={false} /><small>For example <code>Authorization: Bearer …</code>. Values stay on the server and are never shown again.</small></label>
          <label className="check"><input type="checkbox" checked={form.allowLocal} onChange={(e) => set("allowLocal", e.target.checked)} /> Allow localhost / private-network addresses</label>
        </>}
        <label>Timeout (seconds)<input type="number" min={1} max={60} value={form.timeout} onChange={(e) => set("timeout", e.target.value)} aria-label="Timeout seconds" /></label>
        <label>Only allow these tools (optional, comma-separated)<input value={form.allowedTools} onChange={(e) => set("allowedTools", e.target.value)} aria-label="Allowed tools" /></label>
      </div> : <label className="mcp-json">Configuration (JSON)<textarea rows={14} value={jsonText} onChange={(e) => { setJsonText(e.target.value); setValidation(null); setTest(null); }} spellCheck={false} aria-label="Configuration JSON" /><small>Allowed keys: id, name, transport, command, url, env, headers, timeout_seconds, allowed_tools, allow_local. Trust, working directory and enabled state are set by the server.</small></label>}
      {localError && <div className="error-banner" role="alert"><CircleAlert size={16} /><span>{localError}</span></div>}
      {error !== null && <ErrorDetail error={error} />}
      {validation && (validation.valid
        ? <div className="mcp-result ok" role="status"><CheckCircle2 size={16} /><div><strong>The configuration is valid.</strong>{validation.warnings.map((w) => <p key={w}>{w}</p>)}</div></div>
        : <div className="mcp-result bad" role="alert"><CircleAlert size={16} /><div><strong>Fix these before continuing:</strong><ul>{validation.errors.map((e) => <li key={e}>{e}</li>)}</ul></div></div>)}
      {test && (test.ok
        ? <div className="mcp-result ok" role="status"><CheckCircle2 size={16} /><div><strong>Connected in {Math.round(test.elapsed_ms)} ms and found {test.tool_count} tool{test.tool_count === 1 ? "" : "s"}.</strong><ul>{test.tools.slice(0, 8).map((t) => <li key={t.name}><code>{t.name}</code> {t.description}</li>)}</ul></div></div>
        : <div className="mcp-result bad" role="alert"><CircleAlert size={16} /><div><strong>The test connection failed.</strong><p>{test.error}</p></div></div>)}
      <label className="check mcp-confirm"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} data-testid="mcp-confirm" /> I trust this server. I understand that testing or connecting can start a program on this machine or contact the address above.</label>
      <div className="mcp-add-actions">
        <button className="secondary-button" onClick={() => void doValidate()} disabled={busy !== null}>{busy === "validate" ? "Checking…" : "Validate"}</button>
        <button className="secondary-button" onClick={() => void doTest()} disabled={busy !== null || !confirmed || (validation !== null && !validation.valid)}>{busy === "test" ? "Testing…" : "Test connection"}</button>
        <button className="secondary-button" onClick={() => void doSave(false)} disabled={busy !== null || !confirmed || (validation !== null && !validation.valid)}>{busy === "save" ? "Saving…" : "Save"}</button>
        <button className="primary-button" onClick={() => void doSave(true)} disabled={busy !== null || !confirmed || (validation !== null && !validation.valid)}>Save and connect</button>
      </div>
    </div>
  </section>;
}

function ToolRow({ tool, busy, onToggle }: { tool: { id: string; name: string; description: string; enabled: boolean; requires_admin_approval: boolean }; busy: boolean; onToggle: () => void }) {
  return <div className="mcp-tool">
    <div><strong>{tool.name}</strong><p>{tool.description || "No description provided."}</p></div>
    <div className="mcp-tool-actions">
      {tool.requires_admin_approval ? <span className="status-chip tone-warn"><ShieldAlert size={14} /> Needs approval</span> : <span className={`status-chip ${tool.enabled ? "tone-ok" : "tone-note"}`}>{tool.enabled ? "Approved" : "Disabled"}</span>}
      <button className="secondary-button" disabled={busy} onClick={onToggle}>{tool.enabled && !tool.requires_admin_approval ? "Disable" : "Approve and enable"}</button>
    </div>
  </div>;
}

function ServerDetails({ id, onBack, onChanged }: { id: string; onBack: () => void; onChanged: () => void }) {
  const [details, setDetails] = useState<McpServerDetails | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [confirm, setConfirm] = useState<"connect" | "delete" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const load = useCallback(() => { setError(null); void loadMcpServerDetails(id).then(setDetails).catch(setError); }, [id]);
  useEffect(() => { setDetails(null); load(); }, [load]);
  if (error !== null) return <div className="mcp-detail"><button className="secondary-button" onClick={onBack}><ArrowLeft size={15} /> Servers</button><ErrorDetail error={error} onRetry={load} /></div>;
  if (!details) return <div className="loading-panel"><LoaderCircle className="spin" size={20} /> Loading server…</div>;
  const { config, status, tools } = details;
  const state = status?.status ?? "disconnected";
  const act = async (label: string, job: () => Promise<void>) => { setBusy(label); setMessage(""); setConfirm(null); try { await job(); load(); onChanged(); } catch (cause) { setError(cause); } finally { setBusy(null); } };
  return <div className="mcp-detail">
    <div className="wf-head">
      <button className="secondary-button" onClick={onBack}><ArrowLeft size={15} /> Servers</button>
      <div className="wf-title"><h2>{config.name}</h2><div className="wf-badges"><span className={`status-chip ${statusTone(state)}`}>{statusLabel(state)}</span><span className="status-chip tone-note">{TRANSPORT_LABEL[config.transport] ?? config.transport}</span><small>{config.managed ? "Added in Chiro" : "From the server configuration"} · last checked {when(status?.last_checked)}</small></div></div>
      <div className="wf-actions">
        {state === "connected" ? <button className="secondary-button" disabled={busy !== null} onClick={() => void act("disconnect", async () => { await disconnectMcpServer(id); setMessage("Disconnected."); })}><Unplug size={15} /> Disconnect</button>
          : <button className="primary-button" disabled={busy !== null} onClick={() => { if (confirm !== "connect") { setConfirm("connect"); return; } void act("connect", async () => { const r = await connectMcpServer(id); setMessage(r.connected ? `Connected. ${r.status?.tool_count ?? 0} tools found.` : `Could not connect: ${r.error ?? "unknown error"}`); }); }}><Plug size={15} /> {confirm === "connect" ? "Confirm connect" : "Connect"}</button>}
        {config.managed && <button className="secondary-button" disabled={busy !== null} onClick={() => { if (confirm !== "delete") { setConfirm("delete"); return; } void act("delete", async () => { await deleteMcpServer(id); onBack(); }); }}><Trash2 size={15} /> {confirm === "delete" ? "Confirm remove" : "Remove"}</button>}
      </div>
    </div>
    {confirm === "connect" && <p className="subtle-note" role="status">Connecting can start a program on this machine or contact the address below. Click Connect again to confirm. <button className="link-button" onClick={() => setConfirm(null)}>Cancel</button></p>}
    {message && <p className="subtle-note" role="status">{message}</p>}
    {status?.error_message && <div className="error-banner" role="alert"><CircleAlert size={16} /><span>{status.error_message}</span></div>}
    <section className="workspace-module-card"><dl className="wf-info">
      <dt>{config.transport === "stdio" ? "Command" : "Endpoint"}</dt><dd><code>{config.transport === "stdio" ? (config.command ?? []).join(" ") : (config.url ?? "—")}</code></dd>
      {config.env_names.length > 0 && <><dt>Environment</dt><dd>{config.env_names.join(", ")} <small>(names only)</small></dd></>}
      {config.header_names.length > 0 && <><dt>Headers</dt><dd>{config.header_names.join(", ")} <small>(names only)</small></dd></>}
      <dt>Timeout</dt><dd>{config.timeout_seconds} s</dd>
      <dt>Trust</dt><dd>{config.trusted ? "Trusted: tools are usable right away" : "Not trusted: each tool needs your approval before agents can use it"}</dd>
      {config.allowed_tools && <><dt>Allowed tools</dt><dd>{config.allowed_tools.join(", ")}</dd></>}
    </dl></section>
    <section className="workspace-module-card"><div className="workspace-module-head"><div><h2>Tools</h2><p>{state === "connected" ? "Discovered from the live server." : "Connect the server to discover its tools."}</p></div><span className="mini-counter">{tools.length} TOOLS</span></div>
      {tools.length ? <div className="mcp-tools">{tools.map((tool) => <ToolRow key={tool.id} tool={tool} busy={busy === tool.id} onToggle={() => void act(tool.id, async () => { await toggleMCPTool(tool.id, !(tool.enabled && !tool.requires_admin_approval)); })} />)}</div>
        : <Empty icon={<Code2 size={20} />} title="No tools yet" body={state === "connected" ? "This server did not list any tools." : "Tools appear here after a successful connection."} />}
    </section>
  </div>;
}

export function PluginsPage({ demoMode }: { demoMode: boolean }) {
  const [params, setParams] = useSearchParams();
  const tab = (["servers", "tools", "skills"].includes(params.get("tab") ?? "") ? params.get("tab") : "servers") as Tab;
  const serverId = params.get("server");
  const [servers, setServers] = useState<MCPServerItem[]>([]);
  const [tools, setTools] = useState<MCPToolItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [adding, setAdding] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<McpCatalogItem[]>([]);
  useEffect(() => { if (!demoMode) void loadMcpCatalog().then(setCatalog).catch(() => undefined); }, [demoMode]); // descriptions only; failure just means a generic subtitle
  const [editId, setEditId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  /** `refresh` re-polls every enabled server (a real connection check); without it only cached status is read. */
  const load = useCallback((refresh = false) => {
    setLoading(true); setError(null);
    const soft = <T,>(fallback: T) => (cause: unknown): T => { if (demoMode) return fallback; throw cause; };
    void (refresh ? loadMCPTools(undefined, true).catch(soft([] as MCPToolItem[])) : Promise.resolve(null))
      .then((polled) => Promise.all([loadMCPServers().catch(soft([] as MCPServerItem[])), polled ?? loadMCPTools().catch(soft([] as MCPToolItem[]))]))
      .then(([s, t]) => { setServers(s); setTools(t); })
      .catch((cause: unknown) => { if (!(cause instanceof DOMException && cause.name === "AbortError")) setError(cause); })
      .finally(() => setLoading(false));
  }, [demoMode]);
  useEffect(() => { load(); }, [load]);

  const go = (next: Partial<Record<"tab" | "server", string | null>>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) { if (v) p.set(k, v); else p.delete(k); }
    setParams(p);
  };
  const toggleConnection = async (server: MCPServerItem) => {
    if (server.status !== "connected" && confirmId !== server.id) { setConfirmId(server.id); return; }
    setConfirmId(null); setBusy(server.id); setMessage("");
    try {
      if (server.status === "connected") { await disconnectMcpServer(server.id); setMessage(`Disconnected ${server.name}.`); }
      else { setConnectingId(server.id); const r = await connectMcpServer(server.id); setMessage(r.connected ? `Connected ${server.name}: ${r.status?.tool_count ?? 0} tools found.` : `Could not connect ${server.name}: ${r.error ?? "unknown error"}`); }
      load();
    } catch (cause) { setError(cause); } finally { setBusy(null); setConnectingId(null); }
  };
  const toggleTool = async (tool: MCPToolItem) => {
    setBusy(tool.id);
    try { const u = await toggleMCPTool(tool.id, !(tool.enabled && !tool.requires_admin_approval)); setTools((prev) => prev.map((t) => (t.id === tool.id ? { ...t, enabled: u.enabled, requires_admin_approval: u.requires_admin_approval } : t))); }
    catch (cause) { setError(cause); } finally { setBusy(null); }
  };
  const reconnect = async (server: MCPServerItem) => {
    setBusy(server.id); setMessage("");
    try { const r = await connectMcpServer(server.id, true); setMessage(r.connected ? `Reconnected ${server.name}: ${r.status?.tool_count ?? 0} tools found.` : `Could not reconnect ${server.name}: ${r.error ?? "unknown error"}`); load(); }
    catch (cause) { setError(cause); } finally { setBusy(null); }
  };
  const removeServer = async (server: MCPServerItem) => {
    if (removeId !== server.id) { setRemoveId(server.id); return; }
    setRemoveId(null); setBusy(server.id); setMessage("");
    try { await deleteMcpServer(server.id); setMessage(`Removed ${server.name}.`); load(); } catch (cause) { setError(cause); } finally { setBusy(null); }
  };
  const applied = (saved: { id: string; connected?: boolean; connect_error?: string | null }[]) => {
    setMessage(saved.map((s) => `${s.id}: saved${s.connected ? " and connected" : s.connect_error ? `, connection failed (${s.connect_error})` : ""}`).join(". "));
    load();
  };
  const connected = servers.filter((s) => s.status === "connected").length;

  return <div className="page-stack workspace-module-page">
    <div className="page-heading pl-heading"><div><h1>Plugins &amp; Skills</h1><p>Connect external tools and extend your agent with reusable capabilities.</p></div>
      {tab !== "skills" && <div className="heading-actions"><button className="secondary-button" onClick={() => load(!demoMode)} title="Check every enabled server now"><RefreshCw size={14} className={loading ? "spin" : ""} /> Refresh status</button>{!demoMode && <button className="secondary-button" onClick={() => { setAdding(true); go({ server: null, tab: null }); }}><Plus size={15} /> Add by hand</button>}</div>}</div>
    {demoMode && <Empty icon={<Info size={20} />} title="DEMO DATA mode" body="MCP servers need the backend. Start FastAPI and run with CHIRO_DEMO_MODE unset." />}
    {error !== null && <ErrorDetail error={error} onRetry={() => load()} />}
    {message && <p className="subtle-note" role="status">{message}</p>}
    {adding && !demoMode && <AddServerPanel onClose={() => setAdding(false)} onSaved={(id, connect) => { setAdding(false); load(); setMessage(connect ? `Saved ${id}. Review it and confirm the connection.` : `Saved ${id}.`); go({ server: id }); }} />}
    {serverId ? <ServerDetails id={serverId} onBack={() => go({ server: null })} onChanged={load} /> : <>
      <div className="tab-bar pl-tabs" role="tablist" aria-label="Plugins views">
        {([["servers", "MCP Servers"], ["tools", "MCP Tools"], ["skills", "Skills"]] as const).map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "active" : ""} onClick={() => go({ tab: k === "servers" ? null : k })}>{label}</button>)}
      </div>
      {tab === "servers" && <section className="pl-section" aria-label="Connected servers">
        <div className="pl-section-head"><h2>Connected servers</h2><span className="pl-count">{servers.length ? `${connected} of ${servers.length} connected` : ""}</span></div>
        {loading && !servers.length ? <div className="loading-panel"><LoaderCircle className="spin" size={20} /> Reading MCP status…</div> : servers.length ? <ul className="pl-list">{servers.map((server) => {
          const own = tools.filter((t) => t.server_id === server.id);
          const waiting = server.status === "connected" && own.length > 0 && own.every((t) => t.requires_admin_approval || !t.enabled);
          const state = confirmId === server.id ? "confirm" : busy === server.id && connectingId === server.id ? "connecting" : waiting ? "approval" : server.status;
          const chip = ({ confirm: ["tone-warn", "Confirm to connect"], connecting: ["tone-note", "Connecting…"], approval: ["tone-warn", "Requires approval"], connected: ["tone-ok", "Connected"], error: ["tone-bad", "Error"] } as Record<string, [string, string]>)[state] ?? ["tone-note", "Disconnected"];
          return <li key={server.id} className="pl-row pl-static">
            <IntegrationLogo id={server.id} label={server.name} />
            <span className="pl-row-main"><strong>{server.name}</strong><span className="pl-row-desc">{catalog.find((c) => c.id === server.id)?.purpose ?? (server.managed ? "Added in Chiro" : "Defined in the server configuration")}</span>
              <small className="pl-row-meta">{TRANSPORT_LABEL[server.transport] ?? server.transport} · {server.tool_count} tool{server.tool_count === 1 ? "" : "s"} · checked {when(server.last_checked)}{!server.trusted && state !== "approval" ? " · tools need approval" : ""}</small>
              {server.error_message && <small className="mcp-error">{server.error_message}</small>}
              {confirmId === server.id && <small className="subtle-note">Connecting can start a program or contact the server. Click Connect again to confirm. <button className="link-button" onClick={() => setConfirmId(null)}>Cancel</button></small>}</span>
            <span className="pl-row-side"><span className={`status-chip ${chip[0]}`}>{chip[1]}</span></span>
            <span className="pl-row-actions">
              {server.managed && !demoMode && <button className="secondary-button" onClick={() => { setEditId(server.id); go({ tab: "tools" }); }}>Configure</button>}
              {!demoMode && <button className={server.status === "connected" ? "secondary-button" : "primary-button"} disabled={busy === server.id} onClick={() => void toggleConnection(server)}>{server.status === "connected" ? "Disconnect" : confirmId === server.id ? "Connect" : server.status === "error" ? "Retry" : "Connect"}</button>}
              <details className="pl-menu"><summary className="icon-button" aria-label={`More actions for ${server.name}`}><MoreHorizontal size={16} /></summary>
                <div className="pl-menu-pop" role="menu">
                  <button role="menuitem" onClick={() => go({ server: server.id })}>View tools</button>
                  {!demoMode && server.status === "connected" && <button role="menuitem" disabled={busy === server.id} onClick={() => void reconnect(server)}>Reconnect</button>}
                  {server.managed && !demoMode && <button role="menuitem" className="danger" disabled={busy === server.id} onClick={() => void removeServer(server)}>{removeId === server.id ? "Click again to remove" : "Remove"}</button>}
                </div></details>
            </span></li>;
        })}</ul> : <p className="subtle-note pl-empty">No servers connected yet. Pick one below, or paste a configuration in MCP Tools.</p>}
      </section>}
      {tab === "servers" && !demoMode && <section className="pl-section" aria-label="Discover MCP integrations">
        <div className="pl-section-head"><h2>Discover integrations</h2><span className="pl-count">Templates only. Nothing connects until you configure it.</span></div>
        <McpDiscover onApplied={applied} />
      </section>}
      {tab === "skills" && (demoMode ? <Empty icon={<Info size={20} />} title="DEMO DATA mode" body="Skills need the backend." /> : <SkillsTab />)}
      {tab === "tools" && !demoMode && <McpJsonWorkspace key={editId ?? "new"} initialLoad={editId !== null} onApplied={applied} />}
      {tab === "tools" && <section className="workspace-module-card"><div className="workspace-module-head"><div><h2>Discovered tools</h2><p>Tools found on connected servers. Untrusted servers' tools stay blocked until you approve them; only approved tools reach Chiro agents.</p></div><span className="mini-counter">{tools.length} TOOLS</span></div>
        {tools.length ? <div className="mcp-tools">{tools.map((tool) => <ToolRow key={tool.id} tool={{ id: tool.id, name: tool.original_name, description: tool.description, enabled: tool.enabled, requires_admin_approval: tool.requires_admin_approval }} busy={busy === tool.id} onToggle={() => void toggleTool(tool)} />)}</div>
          : <Empty icon={<Code2 size={20} />} title="No MCP tools yet" body="Connect a server to discover its tools." />}</section>}
    </>}
  </div>;
}
