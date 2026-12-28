import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Archive, Code2, File as FileIcon, FileText, FolderOpen, MessageSquare,
  Search, Upload,
} from "lucide-react";
import { wsList, wsWrite, type WsEntry } from "../api";
import { useProject } from "../App";

type FileFilter = "all" | "pdf" | "doc" | "archive" | "code";

const FILTERS: { id: FileFilter; label: string; icon: React.ReactNode }[] = [
  { id: "all", label: "All files", icon: <FolderOpen size={14} /> },
  { id: "pdf", label: "PDFs", icon: <FileText size={14} /> },
  { id: "doc", label: "Docs & Notes", icon: <FileIcon size={14} /> },
  { id: "archive", label: "Archives (.zip)", icon: <Archive size={14} /> },
  { id: "code", label: "Code", icon: <Code2 size={14} /> },
];

function classify(name: string): Exclude<FileFilter, "all"> {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return "pdf";
  if (["zip", "tar", "gz", "7z", "rar"].includes(ext)) return "archive";
  if (["py", "ts", "tsx", "js", "jsx", "json", "yaml", "yml", "html", "css", "sql", "sh"].includes(ext)) return "code";
  return "doc";
}

export function LibraryHub() {
  const { currentProjectId } = useProject();
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [entries, setEntries] = useState<WsEntry[]>([]);
  const [filter, setFilter] = useState<FileFilter>("all");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");

  const reload = useCallback(() => {
    void wsList("", currentProjectId)
      .then((res) => setEntries(res.entries.filter((e) => e.type !== "dir")))
      .catch(() => setEntries([]));
  }, [currentProjectId]);

  useEffect(() => { reload(); }, [reload]);

  const handleUpload = async (file: File | undefined) => {
    if (!file) return;
    setStatus(`Uploading ${file.name}…`);
    try {
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
      const isText = ["txt", "md", "json", "yaml", "yml", "csv", "py", "ts", "tsx", "js", "html", "css", "sql"].includes(ext);
      const content = isText ? await file.text() : `[Uploaded file reference: ${file.name} (${file.size} bytes)]`;
      await wsWrite(file.name, content, currentProjectId);
      setStatus(`Saved ${file.name} to Library.`);
      reload();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (q && !e.name.toLowerCase().includes(q)) return false;
      return filter === "all" || classify(e.name) === filter;
    });
  }, [entries, filter, search]);

  return (
    <div className="page-stack hub-page">
      <div className="hub-head">
        <div>
          <h1>Library</h1>
          <p>Your uploaded PDFs, documents, zip archives, and code files — ready to reference in Chat.</p>
        </div>
        <div>
          <input
            ref={fileRef}
            type="file"
            hidden
            onChange={(e) => void handleUpload(e.target.files?.[0])}
          />
          <button type="button" className="primary-button" onClick={() => fileRef.current?.click()}>
            <Upload size={15} /> Upload file
          </button>
        </div>
      </div>

      {status && <p className="subtle-note" role="status">{status}</p>}

      <div className="hub-toolbar">
        <div className="hub-chips" role="tablist" aria-label="File types">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              className={`hub-chip ${filter === f.id ? "active" : ""}`}
              onClick={() => setFilter(f.id)}
            >
              {f.icon}
              <span>{f.label}</span>
            </button>
          ))}
        </div>
        <label className="pl-search hub-search">
          <Search size={14} />
          <input
            type="text"
            placeholder="Search files…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search library files"
          />
        </label>
      </div>

      {visible.length === 0 ? (
        <div className="hub-empty">
          <div className="hub-empty-icon"><FolderOpen size={22} /></div>
          <h3>Your library is empty</h3>
          <p>Upload PDFs, notes, zip files, or code files here and reference them directly in any chat.</p>
          <button type="button" className="primary-button" onClick={() => fileRef.current?.click()}>
            <Upload size={14} /> Upload your first file
          </button>
        </div>
      ) : (
        <div className="hub-grid">
          {visible.map((file) => (
            <article className="hub-card hub-artifact" key={file.name}>
              <div className="hub-artifact-top">
                <span className="hub-tag">{classify(file.name)}</span>
                <small>{file.size ? `${(file.size / 1024).toFixed(1)} KB` : "—"}</small>
              </div>
              <h3>{file.name}</h3>
              <div className="hub-artifact-foot">
                <small>{new Date(file.modified * 1000).toLocaleDateString()}</small>
                <button
                  type="button"
                  className="hub-link-btn"
                  onClick={() => {
                    window.sessionStorage.setItem("chiro.starter-prompt", `Use the file "${file.name}" from my workspace library and summarize it.`);
                    navigate("/");
                  }}
                >
                  <MessageSquare size={13} /> Use in chat
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
