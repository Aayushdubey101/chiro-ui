import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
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
}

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

const STORAGE_KEY = "chiro.creations.artifacts.v1";

function loadArtifacts(): CreationArtifact[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as CreationArtifact[]) : [];
  } catch {
    return [];
  }
}

export function CreationsHub() {
  const navigate = useNavigate();
  const [items, setItems] = useState<CreationArtifact[]>(loadArtifacts);
  const [filter, setFilter] = useState<CreationKind>("all");
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<Exclude<CreationKind, "all">>("blueprint");
  const [content, setContent] = useState("");

  const persist = (next: CreationArtifact[]) => {
    setItems(next);
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch {}
  };

  const visible = useMemo(
    () => items.filter((item) => filter === "all" || item.kind === filter),
    [items, filter],
  );

  const addArtifact = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    const entry: CreationArtifact = {
      id: `cr_${Date.now()}`,
      title: title.trim(),
      kind,
      content: content.trim(),
      createdAt: new Date().toISOString(),
    };
    persist([entry, ...items]);
    setTitle("");
    setContent("");
    setShowForm(false);
  };

  const remove = (id: string) => persist(items.filter((i) => i.id !== id));

  return (
    <div className="page-stack hub-page">
      <div className="hub-head">
        <div>
          <h1>Creations</h1>
          <p>Images, videos, logos, blueprints, architecture specs, and generated artifacts.</p>
        </div>
        <button type="button" className="primary-button" onClick={() => setShowForm((v) => !v)}>
          <Plus size={15} /> {showForm ? "Close" : "New creation"}
        </button>
      </div>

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
        <form className="hub-card hub-form" onSubmit={addArtifact}>
          <div className="hub-form-row">
            <input
              type="text"
              placeholder="Title (e.g. SaaS Architecture Blueprint)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
            <select value={kind} onChange={(e) => setKind(e.target.value as Exclude<CreationKind, "all">)}>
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
            <button type="submit" className="primary-button" disabled={!title.trim() || !content.trim()}>
              Save to Creations
            </button>
          </div>
        </form>
      )}

      {visible.length === 0 ? (
        <div className="hub-empty">
          <div className="hub-empty-icon"><Sparkles size={22} /></div>
          <h3>No creations yet</h3>
          <p>
            Generated images, videos, logos, blueprints, and architecture specs appear here — separate from your chat history.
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
                <button type="button" className="icon-button" aria-label={`Delete ${item.title}`} onClick={() => remove(item.id)}>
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
