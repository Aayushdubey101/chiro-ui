import { useEffect, useRef, useState, type UIEvent } from "react";
import { CheckCircle2, CircleAlert, Download, FileJson, Upload } from "lucide-react";
import { applyMcpDocument, exportMcpConfig, validateMcpDocument, type McpDocServer } from "./api";
import type { JsonRecord } from "./types";
import { ErrorDetail } from "./RunPanels";

export const EXAMPLE_DOC = `{
  "mcpServers": {
    "github": {
      "transport": "stdio",
      "command": ["npx", "-y", "@modelcontextprotocol/server-github"],
      "env": { "GITHUB_PERSONAL_ACCESS_TOKEN": "\${MCP_GITHUB_TOKEN}" }
    },
    "remote-server": {
      "transport": "streamable-http",
      "url": "https://example.com/mcp",
      "headers": { "Authorization": "Bearer \${MCP_ACCESS_TOKEN}" }
    }
  }
}`;

/** "Unexpected token } in JSON at position 41" -> line / column, when the browser reports a position. */
export function parseJson(text: string): { value: JsonRecord } | { error: string; line?: number } {
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === "object" && !Array.isArray(value)) return { value: value as JsonRecord };
    return { error: "The JSON must be an object like {\"mcpServers\": {…}}." };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "Invalid JSON.";
    const pos = /position (\d+)/.exec(message);
    if (!pos) return { error: `Invalid JSON: ${message}` };
    const before = text.slice(0, Number(pos[1])).split("\n");
    return { error: `Invalid JSON at line ${before.length}, column ${before[before.length - 1].length + 1}: ${message.replace(/\s*\(line.*$/, "")}`, line: before.length };
  }
}

/** Plain textarea with a line-number gutter and ${SECRET_REF} highlighting (a transparent-text backdrop behind the textarea). No editor dependency. */
function JsonEditor({ value, onChange, errorLine }: { value: string; onChange: (next: string) => void; errorLine?: number }) {
  const gutter = useRef<HTMLDivElement | null>(null);
  const back = useRef<HTMLPreElement | null>(null);
  const sync = (e: UIEvent<HTMLTextAreaElement>) => {
    const t = e.currentTarget;
    if (gutter.current) gutter.current.scrollTop = t.scrollTop;
    if (back.current) { back.current.scrollTop = t.scrollTop; back.current.scrollLeft = t.scrollLeft; }
  };
  const parts = value.split(/(\$\{[A-Za-z_][A-Za-z0-9_]*\})/g);
  return <div className="mcp-editor">
    <div className="mcp-gutter" ref={gutter} aria-hidden="true">{Array.from({ length: value.split("\n").length }, (_, i) => <span key={i} className={i + 1 === errorLine ? "bad" : ""}>{i + 1}</span>)}</div>
    <div className="mcp-stack">
      <pre className="mcp-backdrop" ref={back} aria-hidden="true">{parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p))}{"\n"}</pre>
      <textarea className="mcp-json-editor" value={value} onChange={(e) => onChange(e.target.value)} onScroll={sync} wrap="off" spellCheck={false} aria-label="MCP servers JSON" aria-invalid={errorLine !== undefined} />
    </div>
  </div>;
}

/** Validate -> preview -> confirm -> save (and connect). Used by the JSON editor and the integration setup. Never connects on parse alone. */
export function McpApplyPanel({ document, onApplied }: { document: JsonRecord | null; onApplied: (servers: McpDocServer[]) => void }) {
  const [servers, setServers] = useState<McpDocServer[] | null>(null);
  const [result, setResult] = useState<McpDocServer[] | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const run = async (label: string, job: () => Promise<void>) => { setBusy(label); setError(null); try { await job(); } catch (cause) { setError(cause); } finally { setBusy(null); } };
  const validate = () => run("validate", async () => { if (!document) return; setResult(null); setServers((await validateMcpDocument(document)).servers); });
  const apply = (connect: boolean) => run(connect ? "connect" : "save", async () => {
    if (!document) return;
    const check = await validateMcpDocument(document);
    setServers(check.servers);
    if (!check.valid) return;
    const saved = await applyMcpDocument(document, connect);
    setResult(saved); onApplied(saved);
  });
  return <div className="mcp-apply">
    {error !== null && <ErrorDetail error={error} />}
    {servers?.map((s) => <div key={s.id} className={`mcp-result ${s.valid ? "ok" : "bad"}`} role={s.valid ? "status" : "alert"}>
      {s.valid ? <CheckCircle2 size={16} /> : <CircleAlert size={16} />}
      <div><strong>{s.id}: {s.valid ? (s.replaces ? "valid. Replaces the saved server" : "valid") : "fix these first"}</strong>
        {s.preview && <p><code>{s.preview.transport === "stdio" ? (s.preview.command ?? []).join(" ") : s.preview.url}</code>{s.preview.env_names.length + s.preview.header_names.length > 0 && <> · secrets: {[...s.preview.env_names, ...s.preview.header_names].join(", ")} (names only)</>}</p>}
        {s.errors.length > 0 && <ul>{s.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
        {s.warnings.map((w) => <p key={w}>{w}</p>)}</div></div>)}
    {result?.map((s) => <div key={`r-${s.id}`} className={`mcp-result ${s.connect_error ? "bad" : "ok"}`} role="status">
      {s.connect_error ? <CircleAlert size={16} /> : <CheckCircle2 size={16} />}
      <div><strong>{s.id}: saved{s.connected ? `, connected, ${s.tool_count} tool${s.tool_count === 1 ? "" : "s"} found` : s.connect_error ? ", but the connection failed" : " (not connected)"}</strong>
        {s.connect_error && <p>{s.connect_error}</p>}{s.connected && <p>New tools wait for your approval before agents can use them (see MCP tools).</p>}</div></div>)}
    <label className="check mcp-confirm"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> I trust these servers. Saving or connecting can start a program on this machine or contact the addresses in the configuration.</label>
    <div className="mcp-add-actions">
      <button className="secondary-button" disabled={busy !== null || !document} onClick={() => void validate()}>{busy === "validate" ? "Checking…" : "Validate"}</button>
      <button className="secondary-button" disabled={busy !== null || !document || !confirmed || Boolean(servers?.some((s) => !s.valid))} onClick={() => void apply(false)}>{busy === "save" ? "Saving…" : "Save"}</button>
      <button className="primary-button" disabled={busy !== null || !document || !confirmed || Boolean(servers?.some((s) => !s.valid))} onClick={() => void apply(true)}>{busy === "connect" ? "Connecting…" : "Save & connect"}</button>
    </div>
  </div>;
}

export function McpJsonWorkspace({ onApplied, initialLoad = false }: { onApplied: (servers: McpDocServer[]) => void; initialLoad?: boolean }) {
  const [text, setText] = useState(EXAMPLE_DOC);
  const [message, setMessage] = useState("");
  const [loadError, setLoadError] = useState<unknown>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const parsed = parseJson(text);
  const set = (next: string) => { setText(next); setMessage(""); };
  const format = () => { if ("value" in parsed) set(JSON.stringify(parsed.value, null, 2)); };
  const load = async () => {
    setLoadError(null);
    try {
      const doc = await exportMcpConfig();
      const has = Object.keys((doc.mcpServers as JsonRecord | undefined) ?? {}).length > 0;
      set(has ? JSON.stringify(doc, null, 2) : JSON.stringify({ mcpServers: {} }, null, 2));
      setMessage(has ? "Loaded the servers saved in Chiro. Secret values show as ******** and are kept when you save." : "No servers saved yet. Click Example to see a sample configuration.");
    } catch (cause) { setLoadError(cause); }
  };
  useEffect(() => { if (initialLoad) void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, when opened with "Configure"
  const importFile = async (file: File | undefined) => { if (file) set(await file.text()); if (fileRef.current) fileRef.current.value = ""; };
  const exportFile = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = document.createElement("a"); a.href = url; a.download = "chiro-mcp-servers.json"; a.click(); URL.revokeObjectURL(url);
  };
  return <section className="workspace-module-card mcp-json-card">
    <div className="workspace-module-head"><div><h2>Configure with JSON</h2><p>Paste an <code>mcpServers</code> document. Chiro validates it on the server and connects nothing until you confirm.</p></div></div>
    <div className="mcp-json-tools">
      <button className="secondary-button" onClick={() => void load()}><FileJson size={14} /> Load saved</button>
      <button className="secondary-button" onClick={() => set(EXAMPLE_DOC)}>Example</button>
      <button className="secondary-button" onClick={format} disabled={!("value" in parsed)}>Format</button>
      <button className="secondary-button" onClick={() => fileRef.current?.click()}><Upload size={14} /> Import</button>
      <button className="secondary-button" onClick={exportFile}><Download size={14} /> Export</button>
      <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => void importFile(e.target.files?.[0])} aria-label="Import JSON file" />
    </div>
    <JsonEditor value={text} onChange={set} errorLine={"error" in parsed ? (parsed.line ?? 1) : undefined} />
    {"error" in parsed ? <div className="mcp-result bad" role="alert"><CircleAlert size={16} /><div>{parsed.error}</div></div>
      : <p className="subtle-note">Valid JSON · {Object.keys((parsed.value.mcpServers as JsonRecord | undefined) ?? {}).length} server(s). Use <code>{"${MCP_NAME}"}</code> to read a secret from the Chiro server instead of typing it here.</p>}
    {message && <p className="subtle-note" role="status">{message}</p>}
    {loadError !== null && <ErrorDetail error={loadError} />}
    <McpApplyPanel document={"value" in parsed ? parsed.value : null} onApplied={onApplied} />
  </section>;
}
