import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/auth/AuthContext";
import { useProject } from "@/App";
import { createWorkspaceItem, deleteWorkspaceItem, listWorkspaceItems } from "@/api";
import type { WorkspaceItem } from "@/types";
import {
  Boxes, Code2, FileText, Film, Image as ImageIcon, Layers, PenTool, Plus,
  Sparkles, Trash2,
} from "lucide-react";

type CreationKind = "all" | "image" | "video" | "logo" | "blueprint" | "architecture" | "code" | "document";

interface CreationArtifact {
  id: string;
  title: string;
  kind: Exclude<CreationKind, "all">;
  content: string;
  createdAt: string;
  projectId?: string;
}

const VALID_KINDS = new Set<Exclude<CreationKind, "all">>([
  "image", "video", "logo", "blueprint", "architecture", "code", "document",
]);

const CATEGORIES: { id: CreationKind; label: string; icon: React.ReactNode }[] = [
  { id: "all", label: "All", icon: <Sparkles size={14} /> },
  { id: "image", label: "Images", icon: <ImageIcon size={14} /> },
  { id: "video", label: "Videos", icon: <Film size={14} /> },
  { id: "logo", label: "Logos", icon: <PenTool size={14} /> },
  { id: "blueprint", label: "Blueprints", icon: <Layers size={14} /> },
  { id: "architecture", label: "Architecture", icon: <Boxes size={14} /> },
  { id: "code", label: "Code", icon: <Code2 size={14} /> },
  { id: "document", label: "Docs", icon: <FileText size={14} /> },
];

const STORAGE_PREFIX = "chiro.creations.artifacts.v1";

function loadLegacyArtifacts(key: string): CreationArtifact[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CreationArtifact[]) : [];
  } catch {
    return [];
  }
}

function toArtifact(item: WorkspaceItem): CreationArtifact {
  const metaKind = typeof item.metadata?.kind === "string" ? item.metadata.kind : "";
  const normalizedKind = VALID_KINDS.has(metaKind as Exclude<CreationKind, "all">)
    ? (metaKind as Exclude<CreationKind, "all">)
    : "document";
  return {
    id: item.id,
    title: item.title,
    kind: normalizedKind,
    content: item.content,
    createdAt: item.createdAt || new Date().toISOString(),
    projectId: item.projectId,
  };
}

export function CreationsHub() {
  const navigate = useNavigate();
  const { user: account } = useAuth();
  const { currentProjectId, activeProject } = useProject();
  const storageKey = `${STORAGE_PREFIX}.${account?.id || account?.email || "anon"}`;
  const migratedKeyRef = useRef<string | null>(null);

  const [items, setItems] = useState<CreationArtifact[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState<CreationKind>("all");
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<Exclude<CreationKind, "all">>("blueprint");
  const [content, setContent] = useState("");

  const loadFromServer = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      // One-time migration of any legacy browser-only drafts into the account's server store.
      if (migratedKeyRef.current !== `${storageKey}:${currentProjectId}`) {
        migratedKeyRef.current = `${storageKey}:${currentProjectId}`;
        const legacy = loadLegacyArtifacts(storageKey);
        if (legacy.length > 0) {
          let allMigrated = true;
          for (const entry of legacy) {
            try {
              await createWorkspaceItem("creations", {
                projectId: currentProjectId,
                title: entry.title,
                content: entry.content,
                metadata: { kind: entry.kind, migrated_from_local: true },
              });
            } catch {
              allMigrated = false;
            }
          }
          if (allMigrated) {
            try { window.localStorage.removeItem(storageKey); } catch {}
          }
        }
      }
      const rows = await listWorkspaceItems("creations", currentProjectId, signal);
      setItems(rows.map(toArtifact));
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setError(cause instanceof Error ? cause.message : "Could not load creations.");
    } finally {
      setLoading(false);
    }
  }, [currentProjectId, storageKey]);

  useEffect(() => {
    const controller = new AbortController();
    void loadFromServer(controller.signal);
    return () => controller.abort();
  }, [loadFromServer]);

  const visible = useMemo(
    () => items.filter((item) => filter === "all" || item.kind === filter),
    [items, filter],
  );

  const addArtifact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      const created = await createWorkspaceItem("creations", {
        projectId: currentProjectId,
        title: title.trim(),
        content: content.trim(),
        metadata: { kind },
      });
      setItems((prev) => [toArtifact(created), ...prev]);
      setTitle("");
      setContent("");
      setShowForm(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save creation.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    setError(null);
    try {
      await deleteWorkspaceItem("creations", id);
      setItems((prev) => prev.filter((i) => i.id !== id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete creation.");
    }
  };

  const projectLabel = !activeProject || activeProject.id === "default" || activeProject.id.startsWith("u_")
    ? "My Workspace"
    : activeProject.name;

  return (
    <div className="page-stack hub-page">
      <div className="hub-head">
        <div>
          <h1>Creations</h1>
          <p>Saved artifacts in {projectLabel} — including items saved from Chat.</p>
        </div>
        <button type="button" className="primary-button" onClick={() => setShowForm((v) => !v)}>
          <Plus size={15} /> {showForm ? "Close" : "New creation"}
        </button>
      </div>

      {error && (
        <div className="subtle-note" role="alert">
          {error}{" "}
          <button type="button" className="hub-link-btn" onClick={() => void loadFromServer()}>Retry</button>
        </div>
      )}

      <div className="hub-chips" role="tablist" aria-label="Creation categories">
        {CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            role="tab"
            aria-selected={filter === cat.id}
            className={`hub-chip ${filter === cat.id ? "active" : ""}`}
            onClick={() => setFilter(cat.id)}
          >
            {cat.icon}
            <span>{cat.label}</span>
          </button>
        ))}
      </div>

      {showForm && (
        <form className="hub-card hub-form" onSubmit={(e) => void addArtifact(e)}>
          <div className="hub-form-row">
            <input
              type="text"
              placeholder="Title (e.g. SaaS Architecture Blueprint)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
            <select value={kind} onChange={(e) => setKind(e.target.value as Exclude<CreationKind, "all">)} aria-label="Creation category">
              {CATEGORIES.filter((c) => c.id !== "all").map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
          </div>
          <textarea
            rows={4}
            placeholder="Paste blueprint, SVG logo markup, architecture notes, prompt spec, or generated output…"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            required
          />
          <div className="hub-form-actions">
            <button type="submit" className="primary-button" disabled={saving || !title.trim() || !content.trim()}>
              {saving ? "Saving…" : "Save to Creations"}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="subtle-note" role="status">Loading creations…</div>
      ) : visible.length === 0 ? (
        <div className="hub-empty">
          <div className="hub-empty-icon"><Sparkles size={22} /></div>
          <h3>No creations yet</h3>
          <p>
            Save any result from <Link to="/">Chat</Link> or add images, blueprints, code, and architecture specs here.
          </p>
          <div className="hub-empty-actions">
            <button type="button" className="secondary-button" onClick={() => navigate("/")}>
              Create in Chat
            </button>
            <button type="button" className="primary-button" onClick={() => setShowForm(true)}>
              <Plus size={14} /> Add artifact
            </button>
          </div>
        </div>
      ) : (
        <div className="hub-grid">
          {visible.map((item) => (
            <article className="hub-card hub-artifact" key={item.id}>
              <div className="hub-artifact-top">
                <span className="hub-tag">{item.kind}</span>
                <button type="button" className="icon-button" aria-label={`Delete ${item.title}`} onClick={() => void remove(item.id)}>
                  <Trash2 size={14} />
                </button>
              </div>
              <h3>{item.title}</h3>
              <p className="hub-artifact-preview">{item.content.slice(0, 220)}{item.content.length > 220 ? "…" : ""}</p>
              <div className="hub-artifact-foot">
                <small>{new Date(item.createdAt).toLocaleDateString()}</small>
                <button
                  type="button"
                  className="hub-link-btn"
                  onClick={() => {
                    window.sessionStorage.setItem("chiro.starter-prompt", `Continue refining "${item.title}":\n\n${item.content}`);
                    navigate("/");
                  }}
                >
                  Open in Chat
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
