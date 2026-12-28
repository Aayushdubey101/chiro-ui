import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowLeft, ChevronRight, Download, File as FileIcon, FileCode2, FileText, Folder, FolderPlus, LoaderCircle, Pencil, Plus, RefreshCw, Save, Search, Trash2, X } from "lucide-react";
import { ApiError, wsDelete, wsList, wsMkdir, wsRead, wsWrite, type WsListing } from "./api";
import { useProject } from "./App";
import { ErrorDetail } from "./RunPanels";
import { FormattedText } from "./RunResult";

const CODE_EXT = new Set(["py", "js", "jsx", "ts", "tsx", "json", "yaml", "yml", "toml", "html", "css", "sh", "ps1", "rs", "go", "java", "sql", "xml", "csv", "log", "ini", "env"]);
type FileKind = "dir" | "markdown" | "code" | "text";

function kindOf(name: string, type: string): FileKind {
  if (type === "dir") return "dir";
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  return ext === "md" || ext === "markdown" ? "markdown" : CODE_EXT.has(ext) ? "code" : "text";
}

function KindIcon({ kind, size = 18 }: { kind: FileKind; size?: number }) {
  return kind === "dir" ? <Folder size={size} /> : kind === "markdown" ? <FileText size={size} /> : kind === "code" ? <FileCode2 size={size} /> : <FileIcon size={size} />;
}

const KIND_LABEL: Record<FileKind, string> = { dir: "Folder", markdown: "Markdown", code: "Code", text: "Text" };

/** Project workspace explorer + viewer/editor. Uses only the sandboxed /workspace/* APIs (list, read, write, mkdir, delete);
 *  rename is write-new + delete-old on those same APIs (files only), download is a local Blob of the text already read. */
export function WorkspaceExplorer({ layout }: { layout: "split" | "stack" }) {
  const { currentProjectId } = useProject();
  const [path, setPath] = useState("");
  const [listing, setListing] = useState<WsListing | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [saved, setSaved] = useState("");
  const [mode, setMode] = useState<"view" | "edit">("view");
  const [newName, setNewName] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [busy, setBusy] = useState(false);
  const dirty = open !== null && text !== saved;
  const join = (name: string, base = path) => (base ? `${base}/${name}` : name);

  const reload = useCallback(() => {
    setLoading(true);
    void wsList(path, currentProjectId).then((l) => { setListing(l); setError(null); }).catch(setError).finally(() => setLoading(false));
  }, [path, currentProjectId]);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => { setPath(""); setOpen(null); setQuery(""); }, [currentProjectId]);

  const resetFileState = () => { setConfirmDelete(false); setConfirmClose(false); setRenaming(false); };
  const openFile = (name: string) => {
    if (dirty) { setError(new Error("This file has unsaved changes. Save it or close it first.")); return; }
    const full = join(name);
    resetFileState();
    void wsRead(full, currentProjectId)
      .then((content) => { setOpen(full); setText(content); setSaved(content); setMode("view"); setError(null); })
      .catch((cause: unknown) => { setError(cause); setOpen(null); });
  };
  const closeFile = () => {
    if (dirty && !confirmClose) { setConfirmClose(true); return; }
    setOpen(null); setText(""); setSaved(""); resetFileState();
  };
  const run = async (job: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    try { await job(); setError(null); after?.(); reload(); } catch (cause) { setError(cause); } finally { setBusy(false); }
  };
  const create = (kind: "file" | "dir") => (event?: FormEvent) => {
    event?.preventDefault();
    const name = newName.trim();
    if (!name || busy) return;
    setNewName("");
    void run(() => (kind === "dir" ? wsMkdir(join(name), currentProjectId) : wsWrite(join(name), "", currentProjectId)), kind === "file" ? () => { setOpen(join(name)); setText(""); setSaved(""); setMode("edit"); resetFileState(); } : undefined);
  };
  const save = () => { if (open) void run(() => wsWrite(open, text, currentProjectId), () => setSaved(text)); };
  const remove = () => {
    if (!open) return;
    if (!confirmDelete) { setConfirmDelete(true); return; }
    void run(() => wsDelete(open, currentProjectId), () => { setOpen(null); setText(""); setSaved(""); resetFileState(); });
  };
  const rename = () => {
    if (!open) return;
    const name = renameValue.trim();
    const dir = open.includes("/") ? open.slice(0, open.lastIndexOf("/")) : "";
    const target = join(name, dir);
    if (!name || name.includes("/") || name.includes("\\")) { setError(new Error("Use a file name without slashes.")); return; }
    if (target === open) { setRenaming(false); return; }
    if (dir === path && listing?.entries.some((e) => e.name === name)) { setError(new Error(`“${name}” already exists in this folder.`)); return; }
    void run(async () => { await wsWrite(target, text, currentProjectId); await wsDelete(open, currentProjectId); }, () => { setOpen(target); setSaved(text); setRenaming(false); });
  };
  const download = () => {
    if (!open) return;
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url; link.download = open.split("/").pop() ?? "file.txt";
    document.body.appendChild(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const entries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...(listing?.entries ?? [])]
      .filter((e) => !q || e.name.toLowerCase().includes(q))
      .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1));
  }, [listing, query]);
  const crumbs = path ? path.split("/") : [];
  const openName = open?.split("/").pop() ?? "";
  const openKind = open ? kindOf(openName, "file") : "text";
  const showList = layout === "split" || open === null;

  const rawRootLabel = currentProjectId === "default" || currentProjectId.startsWith("u_") ? "My Workspace" : currentProjectId;
  const rootLabel = crumbs[0] === rawRootLabel ? "Root" : rawRootLabel;
  const folderCount = listing ? listing.entries.filter((e) => e.type === "dir").length : 0;
  const fileCount = listing ? listing.entries.filter((e) => e.type !== "dir").length : 0;
  const explorer = <section className="ws-pane ws-list-pane" aria-label="Files">
    <div className="ws-pane-head">
      <nav className="crumb-bar" aria-label="Folder path">
        <button className={`crumb ${path ? "" : "current"}`} onClick={() => setPath("")} aria-current={path ? undefined : "page"}>{rootLabel}</button>
        {crumbs.map((c, i) => <span className="crumb-item" key={i}><ChevronRight size={14} /><button className={`crumb ${i === crumbs.length - 1 ? "current" : ""}`} onClick={() => setPath(crumbs.slice(0, i + 1).join("/"))} aria-current={i === crumbs.length - 1 ? "page" : undefined}>{c}</button></span>)}
      </nav>
      <button className="icon-button" onClick={reload} aria-label="Refresh files" title="Refresh"><RefreshCw size={16} className={loading ? "spin" : ""} /></button>
    </div>
    <div className="ws-tools">
      <label className="ws-search"><Search size={16} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search files in this folder" aria-label="Search files" />{query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search"><X size={14} /></button>}</label>
      <form className="ws-create" onSubmit={create("file")}>
        <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="notes.md or folder" aria-label="New name" maxLength={100} />
        <button className="primary-button" type="submit" disabled={!newName.trim() || busy}><Plus size={15} /> File</button>
        <button type="button" className="secondary-button" disabled={!newName.trim() || busy} onClick={() => create("dir")()}><FolderPlus size={15} /> Folder</button>
      </form>
    </div>
    <div className="ws-usage">{listing ? `${folderCount ? `${folderCount} folder${folderCount === 1 ? "" : "s"} · ` : ""}${fileCount} file${fileCount === 1 ? "" : "s"} · ${(listing.usage.bytes / 1024).toFixed(1)} KB of ${(listing.usage.max_bytes / 1048576).toFixed(0)} MB` : "Loading…"}</div>
    {loading && !listing ? <div className="module-loading"><LoaderCircle className="spin" size={16} /> Loading files…</div>
      : !entries.length ? <div className="module-empty"><strong>{query ? "No files match your search" : "This folder is empty"}</strong><p>{query ? "Try a different name, or clear the search." : "Create a file here, or ask Chiro in Chat to “create a file notes.md with …”."}</p></div>
      : <div className="file-list">{entries.map((e) => { const kind = kindOf(e.name, e.type); return <button className={`file-row ${open === join(e.name) ? "selected" : ""}`} key={e.name} onClick={() => (e.type === "dir" ? (setQuery(""), setPath(join(e.name))) : openFile(e.name))}>
        <span className={`file-icon kind-${kind}`}><KindIcon kind={kind} /></span>
        <span className="file-copy"><strong>{e.name}</strong><small>{KIND_LABEL[kind]}{e.type === "dir" ? "" : ` · ${e.size ?? 0} bytes`} · {new Date(e.modified * 1000).toLocaleString()}</small></span>
        <ChevronRight size={16} className="file-chevron" /></button>; })}</div>}
    {listing?.truncated && <div className="subtle-note" style={{ padding: 12 }}>Showing the first {listing.entries.length} entries.</div>}
  </section>;

  const filePane = <section className="ws-pane ws-file-pane" aria-label="File">
    {open === null ? <div className="module-empty"><strong>No file open</strong><p>Pick a file to preview or edit it. Text files up to 1 MB are supported.</p></div> : <>
      <div className="ws-pane-head ws-file-head">
        {layout === "stack" && <button className="icon-button" onClick={closeFile} aria-label="Back to files" title="Back to files"><ArrowLeft size={18} /></button>}
        <div className="ws-file-title"><span className={`file-icon kind-${openKind}`}><KindIcon kind={openKind} size={16} /></span><div><h2 className="editor-title">{openName}</h2><small>{open.includes("/") ? open : `${currentProjectId}/${open}`} · {KIND_LABEL[openKind]} · <span className={dirty ? "unsaved" : "saved"}>{dirty ? "Unsaved changes" : "Saved"}</span></small></div></div>
      </div>
      <div className="ws-actions">
        <div className="seg" role="group" aria-label="View mode">
          <button className={mode === "view" ? "active" : ""} onClick={() => setMode("view")}>{openKind === "markdown" ? "Preview" : "View"}</button>
          <button className={mode === "edit" ? "active" : ""} onClick={() => setMode("edit")}><Pencil size={14} /> Edit</button>
        </div>
        <button className="primary-button" disabled={!dirty || busy} onClick={save}><Save size={15} /> Save</button>
        <button className="secondary-button" onClick={download} title="Download this file"><Download size={15} /> Download</button>
        <button className="secondary-button" onClick={() => { setRenaming((r) => !r); setRenameValue(openName); }}><Pencil size={15} /> Rename</button>
        <button className="secondary-button" onClick={remove}><Trash2 size={15} /> {confirmDelete ? "Confirm delete" : "Delete"}</button>
        {layout === "split" && <button className="secondary-button" onClick={closeFile}>{dirty && confirmClose ? "Discard and close" : "Close"}</button>}
      </div>
      {renaming && <form className="ws-rename" onSubmit={(e) => { e.preventDefault(); rename(); }}><input value={renameValue} onChange={(e) => setRenameValue(e.target.value)} aria-label="New file name" autoFocus /><button className="primary-button" type="submit" disabled={busy}>Rename</button><button type="button" className="secondary-button" onClick={() => setRenaming(false)}>Cancel</button></form>}
      {mode === "edit" ? <textarea className="workspace-editor" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} aria-label={`Edit ${open}`} />
        : <div className="ws-view">{openKind === "markdown" ? (text.trim() ? <FormattedText text={text} /> : <p className="subtle-note">This file is empty. Switch to Edit to add content.</p>) : <pre className="code-view"><code>{text || "(empty file)"}</code></pre>}</div>}
    </>}
  </section>;

  return <div className={`ws-explorer ws-${layout}`}>
    {error !== null && <ErrorDetail error={error instanceof ApiError || error instanceof Error ? error : new Error(String(error))} onRetry={reload} />}
    {layout === "split" ? <div className="ws-grid">{explorer}{filePane}</div> : <>{showList && explorer}{open !== null && filePane}</>}
  </div>;
}
