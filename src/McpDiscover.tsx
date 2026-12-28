import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, CircleAlert, ExternalLink, LoaderCircle, Search, SlidersHorizontal, X } from "lucide-react";
import { ApiError, buildCatalogDocument, loadMcpCatalog, type McpCatalogItem, type McpDocServer } from "./api";
import type { JsonRecord } from "./types";
import { ErrorDetail } from "./RunPanels";
import { IntegrationLogo } from "./integrationLogos";
import { McpApplyPanel } from "./McpJson";
import { useAuth } from "@/auth/AuthContext";

const registryUrl = (item: McpCatalogItem) => (item.registry === "PyPI" ? `https://pypi.org/project/${item.package}/` : `https://www.npmjs.com/package/${item.package}`);
const refsOf = (item: McpCatalogItem) => item.fields.map((f) => f.default).filter((d) => d.startsWith("${")).map((d) => d.slice(2, -1));
const securityNotes = (item: McpCatalogItem): string[] => [
  `Runs ${item.package} from ${item.registry} on the Chiro server. Only connect packages you trust.`,
  item.auth.startsWith("None") ? "No credentials required." : "Credentials stay encrypted on the server and are never shown again.",
  "Added disabled and untrusted until you approve each tool.",
];

function StatusChip({ item }: { item: McpCatalogItem }) {
  return item.status === "deprecated"
    ? <span className="status-chip tone-warn" title={item.note}>Legacy</span>
    : <span className="status-chip tone-note" title="The package exists in its registry. Chiro has not run it.">Not tested yet</span>;
}

function IntegrationDialog({ item, onClose, onApplied }: { item: McpCatalogItem; onClose: () => void; onApplied: (servers: McpDocServer[]) => void }) {
  const isAdmin = useAuth().user?.role === "admin";
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(item.fields.map((f) => [f.key, f.default])));
  const [document, setDocument] = useState<JsonRecord | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const missingRequiredPaths = item.fields.some((f) => f.key === "paths" && !(values[f.key] ?? "").trim());
  const build = async () => {
    if (missingRequiredPaths) {
      setErrors(["Enter at least one allowed directory path before creating configuration."]);
      return;
    }
    setBusy(true);
    setError(null);
    setErrors([]);
    setDocument(null);
    const normalizedValues = Object.fromEntries(
      Object.entries(values).map(([k, v]) => [k, k === "paths" ? v.replace(/\\/g, "/") : v]),
    );
    try {
      setDocument(await buildCatalogDocument(item.id, normalizedValues));
    } catch (cause) {
      if (cause instanceof ApiError && cause.errors?.length) setErrors(cause.errors);
      else setError(cause);
    } finally {
      setBusy(false);
    }
  };

  const edit = (key: string, value: string) => {
    setValues((v) => ({ ...v, [key]: value }));
    setDocument(null);
  };
  const refs = refsOf(item);

  return createPortal(
    <div className="pl-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="pl-dialog" role="dialog" aria-modal="true" aria-label={`${item.name} integration`}>
        <header className="pl-dialog-head">
          <IntegrationLogo id={item.id} size={44} label={item.name} />
          <div className="pl-dialog-title">
            <h2>{item.name}</h2>
            <p>{item.purpose}</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </header>
        <div className="pl-dialog-body">
          <div className="mcp-form">
            {item.fields.length === 0 && <p className="subtle-note wide">No settings needed.</p>}
            {item.fields.map((f) => (
              <label key={f.key} className="wide">
                {f.label}
                {f.key === "paths" ? (
                  <textarea rows={3} value={values[f.key]} onChange={(e) => edit(f.key, e.target.value)} aria-label={f.label} spellCheck={false} />
                ) : (
                  <input
                    type={f.kind === "secret" && !values[f.key].startsWith("${") ? "password" : "text"}
                    value={values[f.key]}
                    onChange={(e) => edit(f.key, e.target.value)}
                    aria-label={f.label}
                    autoComplete="off"
                    spellCheck={false}
                  />
                )}
                {f.help && <small>{f.help}</small>}
              </label>
            ))}
          </div>

          {!isAdmin && item.transport === "stdio" && (
            <div className="mcp-result bad" role="note">
              <CircleAlert size={16} />
              <div>
                <strong>Admin required for local commands.</strong>
                <p>Ask an administrator to connect this integration, or use a remote HTTP server.</p>
              </div>
            </div>
          )}

          {errors.length > 0 && (
            <div className="mcp-result bad" role="alert">
              <CircleAlert size={16} />
              <div><ul>{errors.map((e) => <li key={e}>{e}</li>)}</ul></div>
            </div>
          )}
          {error !== null && <ErrorDetail error={error} />}

          <div className="mcp-add-actions">
            <button className="primary-button" disabled={busy || missingRequiredPaths} onClick={() => void build()}>
              {busy ? "Preparing…" : isAdmin || item.transport !== "stdio" ? "Connect" : "Create draft"}
            </button>
          </div>
          {document && <McpApplyPanel document={document} onApplied={(servers) => { onApplied(servers); }} />}

          <details style={{ marginTop: 14 }}>
            <summary className="subtle-note" style={{ cursor: "pointer" }}>Technical details &amp; permissions</summary>
            <dl className="pl-facts" style={{ marginTop: 10 }}>
              <dt>Package</dt><dd><code>{item.package}</code> · {item.registry} <a href={registryUrl(item)} target="_blank" rel="noopener noreferrer" aria-label={`${item.package} on ${item.registry}`}><ExternalLink size={13} /></a></dd>
              <dt>Status</dt><dd><StatusChip item={item} /> {item.note && <small>{item.note}</small>}</dd>
              <dt>Transport</dt><dd>{item.transport === "stdio" ? "Local command (stdio)" : item.transport}</dd>
              <dt>Requires</dt><dd>{item.requirements}</dd>
              <dt>Auth</dt><dd>{item.auth}</dd>
              {refs.length > 0 && <><dt>Env vars</dt><dd>{refs.map((r) => <code key={r}>{r}</code>)}</dd></>}
            </dl>
            <ul className="pl-notes">{securityNotes(item).map((n) => <li key={n}>{n}</li>)}</ul>
          </details>
        </div>
      </div>
    </div>,
    window.document.body,
  );
}

type Sort = "az" | "za";

export function McpDiscover({ onApplied }: { onApplied: (servers: McpDocServer[]) => void }) {
  const isAdmin = useAuth().user?.role === "admin";
  const [items, setItems] = useState<McpCatalogItem[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [active, setActive] = useState<McpCatalogItem | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [transport, setTransport] = useState("all");
  const [showDeprecated, setShowDeprecated] = useState(false);
  const [sort, setSort] = useState<Sort>("az");
  const [filtersOpen, setFiltersOpen] = useState(false);

  useEffect(() => {
    const c = new AbortController();
    loadMcpCatalog(c.signal)
      .then((res) => { if (!c.signal.aborted) setItems(res); })
      .catch((cause) => { if (!c.signal.aborted) setError(cause); });
    return () => c.abort();
  }, []);

  const categories = useMemo(() => [...new Set((items ?? []).map((i) => i.category))].sort(), [items]);
  const transports = useMemo(() => [...new Set((items ?? []).map((i) => i.transport))].sort(), [items]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (items ?? [])
      .filter((i) => {
        if (!showDeprecated && i.status === "deprecated") return false;
        if (q && !`${i.name} ${i.purpose} ${i.category}`.toLowerCase().includes(q)) return false;
        if (category !== "all" && i.category !== category) return false;
        if (transport !== "all" && i.transport !== transport) return false;
        return true;
      })
      .sort((a, b) => (sort === "az" ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name)));
  }, [items, query, category, transport, showDeprecated, sort]);

  if (error !== null) return <ErrorDetail error={error} />;
  if (!items) return <div className="loading-panel"><LoaderCircle className="spin" size={20} /> Loading integrations…</div>;

  return (
    <>
      <div className="pl-toolbar">
        <label className="pl-search">
          <Search size={15} aria-hidden="true" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search apps & tools" aria-label="Search integrations" />
        </label>
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
          <option value="all">All categories</option>
          {categories.map((c) => <option key={c}>{c}</option>)}
        </select>
        <button type="button" className="secondary-button" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((o) => !o)}>
          <SlidersHorizontal size={14} /> Filters
        </button>
      </div>

      {filtersOpen && (
        <div className="pl-toolbar" style={{ marginTop: -4 }}>
          <select value={transport} onChange={(e) => setTransport(e.target.value)} aria-label="Transport">
            <option value="all">Any connection</option>
            {transports.map((t) => <option key={t} value={t}>{t === "stdio" ? "Local (stdio)" : t}</option>)}
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
            <option value="az">A to Z</option>
            <option value="za">Z to A</option>
          </select>
          <label className="check" style={{ fontSize: 13 }}>
            <input type="checkbox" checked={showDeprecated} onChange={(e) => setShowDeprecated(e.target.checked)} /> Show legacy integrations
          </label>
        </div>
      )}

      {shown.length ? (
        <ul className="pl-list" aria-label="Integrations">
          {shown.map((item) => {
            const actionLabel = item.configured ? "Manage" : (!isAdmin && item.transport === "stdio") ? "View" : "Connect";
            return (
              <li key={item.id}>
                <button className="pl-row" onClick={() => setActive(item)}>
                  <IntegrationLogo id={item.id} label={item.name} />
                  <span className="pl-row-main">
                    <strong>{item.name}</strong>
                    <span className="pl-row-desc">{item.purpose}</span>
                  </span>
                  <span className="pl-row-side">
                    {item.configured && <span className="status-chip tone-ok">Connected</span>}
                    {item.status === "deprecated" && <span className="status-chip tone-warn">Legacy</span>}
                  </span>
                  <span className="pl-row-go" aria-hidden="true">
                    {actionLabel}
                    <ChevronRight size={16} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="subtle-note pl-empty">No integrations match your search.</p>
      )}

      {active && <IntegrationDialog key={active.id} item={active} onClose={() => setActive(null)} onApplied={onApplied} />}
    </>
  );
}
