import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, CircleAlert, FileUp, LoaderCircle, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { createSkill, deleteSkill, loadSkillDocument, loadSkills, toggleSkill, updateSkill, validateSkill, type SkillItem, type SkillValidation } from "./api";
import { useProject } from "./App";
import { ErrorDetail } from "./RunPanels";
import { IntegrationLogo } from "./integrationLogos";

const CATEGORIES = ["General", "Development", "Security", "Data", "Research", "Writing", "Operations"];
const EXAMPLE = `---
name: Python Code Review
description: Reviews Python code for bugs, performance issues and maintainability.
category: Development
triggers:
  - review python
  - code review
---

# Instructions

When reviewing Python code:

1. Understand the existing architecture.
2. Identify correctness issues.
3. Check security and performance.
4. Suggest minimal changes.
5. Do not modify unrelated files.

# Output

Provide:
- Findings
- Severity
- File references
- Recommended fixes
`;

interface Form { name: string; id: string; description: string; category: string; triggers: string; instructions: string; examples: string; references: string }
const EMPTY: Form = { name: "", id: "", description: "", category: "General", triggers: "", instructions: "", examples: "", references: "" };

/** Form -> Markdown with frontmatter. JSON-quoted strings are valid YAML, so any text round-trips safely. */
export function composeSkill(f: Form): string {
  const q = (s: string) => JSON.stringify(s.trim());
  const triggers = f.triggers.split("\n").map((t) => t.trim()).filter(Boolean);
  return `---\nname: ${q(f.name)}\ndescription: ${q(f.description)}\n${f.id.trim() ? `id: ${q(f.id)}\n` : ""}category: ${q(f.category || "General")}\n${triggers.length ? `triggers:\n${triggers.map((t) => `  - ${q(t)}`).join("\n")}\n` : ""}---\n\n# Instructions\n\n${f.instructions.trim()}\n${f.examples.trim() ? `\n# Examples\n\n${f.examples.trim()}\n` : ""}${f.references.trim() ? `\n# References\n\n${f.references.trim()}\n` : ""}`;
}

function SkillDialog({ projectId, skillId, onClose, onSaved }: { projectId: string; skillId: string | null; onClose: () => void; onSaved: () => void }) {
  const [mode, setMode] = useState<"form" | "markdown">(skillId ? "markdown" : "form");
  const [form, setForm] = useState<Form>(EMPTY);
  const [markdown, setMarkdown] = useState(skillId ? "" : EXAMPLE);
  const [loading, setLoading] = useState(skillId !== null);
  const [check, setCheck] = useState<SkillValidation | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => { const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, [onClose]);
  useEffect(() => {
    if (!skillId) return;
    loadSkillDocument(projectId, skillId).then((d) => setMarkdown(d.document)).catch(setError).finally(() => setLoading(false));
  }, [projectId, skillId]);
  const document = () => (mode === "form" ? composeSkill(form) : markdown);
  const setField = <K extends keyof Form>(key: K, value: Form[K]) => { setForm((f) => ({ ...f, [key]: value })); setCheck(null); };
  const run = async (label: string, job: () => Promise<void>) => { setBusy(label); setError(null); try { await job(); } catch (cause) { setError(cause); } finally { setBusy(null); } };
  const validate = () => run("validate", async () => setCheck(await validateSkill(projectId, document())));
  const save = () => run("save", async () => {
    const result = await validateSkill(projectId, document());
    setCheck(result);
    if (!result.valid) return;
    if (skillId) await updateSkill(projectId, skillId, document()); else await createSkill(projectId, document(), mode === "form" ? form.id.trim() : undefined);
    onSaved();
  });
  const importFile = async (file: File | undefined) => { if (!file) return; setMarkdown(await file.text()); setMode("markdown"); setCheck(null); if (fileRef.current) fileRef.current.value = ""; };
  const switchMode = (next: "form" | "markdown") => { if (next === "markdown" && mode === "form" && form.name) setMarkdown(composeSkill(form)); setMode(next); setCheck(null); };
  // Portal to <body>: an ancestor of the page creates a containing block, which would size a fixed overlay to the page instead of the screen.
  return createPortal(<div className="pl-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="pl-dialog" role="dialog" aria-modal="true" aria-label={skillId ? "Edit skill" : "Add skill"}>
      <header className="pl-dialog-head">
        <IntegrationLogo id="skill" size={44} />
        <div className="pl-dialog-title"><h2>{skillId ? "Edit skill" : "Add skill"}</h2><p>Instructions the agent adopts when a task matches. Skills guide how work is done; they never grant permissions.</p></div>
        <button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button>
      </header>
      <div className="pl-dialog-body">
        {!skillId && <div className="seg" role="tablist" aria-label="How to add the skill">
          <button role="tab" aria-selected={mode === "form"} className={mode === "form" ? "active" : ""} onClick={() => switchMode("form")}>Create</button>
          <button role="tab" aria-selected={mode === "markdown"} className={mode === "markdown" ? "active" : ""} onClick={() => switchMode("markdown")}>Paste Markdown</button>
          <button className="secondary-button" onClick={() => fileRef.current?.click()}><FileUp size={14} /> Import .md</button>
          <input ref={fileRef} type="file" accept=".md,text/markdown,text/plain" hidden onChange={(e) => void importFile(e.target.files?.[0])} aria-label="Import skill file" />
        </div>}
        {loading ? <div className="loading-panel"><LoaderCircle className="spin" size={20} /> Loading skill…</div> : mode === "form" ? <div className="mcp-form">
          <label>Name<input value={form.name} onChange={(e) => setField("name", e.target.value)} maxLength={80} aria-label="Skill name" placeholder="Python Code Review" /></label>
          <label>Skill ID <small>(optional, made from the name)</small><input value={form.id} onChange={(e) => setField("id", e.target.value)} maxLength={64} aria-label="Skill id" placeholder="python-code-review" spellCheck={false} /></label>
          <label className="wide">Description<input value={form.description} onChange={(e) => setField("description", e.target.value)} maxLength={300} aria-label="Description" placeholder="Reviews Python code for bugs, performance issues and maintainability." /><small>The agent matches tasks against this and the name. Be specific.</small></label>
          <label>Category<select value={form.category} onChange={(e) => setField("category", e.target.value)} aria-label="Category">{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label className="wide">Activation conditions <small>(optional, one phrase per line)</small><textarea rows={2} value={form.triggers} onChange={(e) => setField("triggers", e.target.value)} aria-label="Activation conditions" placeholder={"review python\ncode review"} /></label>
          <label className="wide">Instructions (Markdown)<textarea rows={9} value={form.instructions} onChange={(e) => setField("instructions", e.target.value)} aria-label="Instructions" spellCheck={false} placeholder={"When reviewing Python code:\n1. Understand the architecture.\n2. Identify correctness issues."} /></label>
          <details className="wide pl-more"><summary>Examples and references (optional)</summary>
            <label className="wide">Examples<textarea rows={3} value={form.examples} onChange={(e) => setField("examples", e.target.value)} aria-label="Examples" spellCheck={false} /></label>
            <label className="wide">Supporting notes and references<textarea rows={3} value={form.references} onChange={(e) => setField("references", e.target.value)} aria-label="References" spellCheck={false} /></label></details>
        </div> : <label className="mcp-json">Skill file (Markdown with YAML frontmatter)<textarea className="pl-md" rows={16} value={markdown} onChange={(e) => { setMarkdown(e.target.value); setCheck(null); }} aria-label="Skill Markdown" spellCheck={false} />
          <small>Required: <code>name</code> and <code>description</code> between two <code>---</code> lines, then the instructions. Optional: <code>id</code>, <code>category</code>, <code>triggers</code>. Your text is stored exactly as written.</small></label>}
        {error !== null && <ErrorDetail error={error} />}
        {check && (check.valid && check.preview
          ? <div className="mcp-result ok" role="status"><CheckCircle2 size={16} /><div><strong>Valid: {check.preview.name}</strong><p>ID <code>{check.preview.id}</code> · {check.preview.category} · {check.preview.instruction_chars} characters of instructions</p></div></div>
          : <div className="mcp-result bad" role="alert"><CircleAlert size={16} /><div><ul>{check.errors.map((e) => <li key={e}>{e}</li>)}</ul></div></div>)}
        <div className="mcp-add-actions">
          <button className="secondary-button" disabled={busy !== null || loading} onClick={() => void validate()}>{busy === "validate" ? "Checking…" : "Validate"}</button>
          <button className="primary-button" disabled={busy !== null || loading} onClick={() => void save()}>{busy === "save" ? "Saving…" : skillId ? "Save changes" : "Add skill"}</button>
        </div>
      </div>
    </div>
  </div>, window.document.body);
}

export function SkillsTab() {
  const { currentProjectId, activeProject } = useProject();
  const projectLabel = !activeProject || activeProject.id === "default" || activeProject.id.startsWith("u_")
    ? "My Workspace"
    : activeProject.name;
  const [skills, setSkills] = useState<SkillItem[] | null>(null);
  const [invalid, setInvalid] = useState<string[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [dialog, setDialog] = useState<{ id: string | null } | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [activeOnly, setActiveOnly] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const load = useCallback(() => {
    setError(null);
    void loadSkills(currentProjectId).then((r) => { setSkills(r.skills); setInvalid(r.invalid); }).catch((cause: unknown) => { setError(cause); setSkills((s) => s ?? []); });
  }, [currentProjectId]);
  useEffect(() => { setSkills(null); load(); }, [load]);
  const categories = useMemo(() => [...new Set((skills ?? []).map((s) => s.category))].sort(), [skills]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (skills ?? []).filter((s) => (!q || `${s.name} ${s.description} ${s.category} ${s.triggers.join(" ")}`.toLowerCase().includes(q)) && (category === "all" || s.category === category) && (!activeOnly || s.enabled))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [skills, query, category, activeOnly]);
  const act = async (id: string, job: () => Promise<void>) => { setBusy(id); setError(null); setConfirmDelete(null); try { await job(); load(); } catch (cause) { setError(cause); } finally { setBusy(null); } };
  return <>
    <div className="workspace-module-head"><div><h2>Agent Skills</h2><p>Teach your agent reusable workflows, domain knowledge and task-specific instructions. Skills apply to {projectLabel}.</p></div>
      <button className="primary-button" onClick={() => setDialog({ id: null })}><Plus size={15} /> Add Skill</button></div>
    <div className="pl-toolbar">
      <label className="pl-search"><Search size={15} aria-hidden="true" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search skills" aria-label="Search skills" /></label>
      <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category"><option value="all">All categories</option>{categories.map((c) => <option key={c}>{c}</option>)}</select>
      <label className="check"><input type="checkbox" checked={activeOnly} onChange={(e) => setActiveOnly(e.target.checked)} /> Active only</label>
    </div>
    {message && <p className="subtle-note" role="status">{message}</p>}
    {error !== null && <ErrorDetail error={error} onRetry={load} />}
    {skills === null ? <div className="loading-panel"><LoaderCircle className="spin" size={20} /> Loading skills…</div>
      : shown.length || invalid.length ? <ul className="pl-list" aria-label="Skills">
        {shown.map((s) => <li key={s.id} className={`pl-row pl-static ${s.enabled ? "" : "is-off"}`}>
          <IntegrationLogo id="skill" label="Skill" />
          <span className="pl-row-main"><strong>{s.name}</strong><span className="pl-row-desc">{s.description}</span>
            <small className="pl-row-meta">{s.category} · {s.triggers.length ? `Activates on: ${s.triggers.join(", ")}` : "Activates when a task matches its name and description"}</small></span>
          <span className="pl-row-side"><span className={`status-chip ${s.enabled ? "tone-ok" : "tone-note"}`}>{s.enabled ? "Active" : "Disabled"}</span></span>
          <span className="pl-row-actions">
            <button className="secondary-button" onClick={() => setDialog({ id: s.id })}><Pencil size={14} /> Edit</button>
            <button className="secondary-button" disabled={busy === s.id} onClick={() => void act(s.id, async () => { await toggleSkill(currentProjectId, s.id, !s.enabled); setMessage(`${s.name} ${s.enabled ? "disabled" : "enabled"}.`); })}>{s.enabled ? "Disable" : "Enable"}</button>
            <button className="secondary-button" disabled={busy === s.id} onClick={() => { if (confirmDelete !== s.id) { setConfirmDelete(s.id); return; } void act(s.id, async () => { await deleteSkill(currentProjectId, s.id); setMessage(`Deleted ${s.name}.`); }); }}><Trash2 size={14} /> {confirmDelete === s.id ? "Confirm" : "Delete"}</button>
          </span></li>)}
        {invalid.map((id) => <li key={`bad-${id}`} className="pl-row pl-static is-off">
          <IntegrationLogo id="skill" label="Skill" />
          <span className="pl-row-main"><strong>{id}</strong><span className="pl-row-desc">This file could not be read as a skill (missing or invalid frontmatter). It is never used.</span></span>
          <span className="pl-row-side"><span className="status-chip tone-bad">Invalid</span></span>
          <span className="pl-row-actions"><button className="secondary-button" disabled={busy === id} onClick={() => { if (confirmDelete !== id) { setConfirmDelete(id); return; } void act(id, async () => { await deleteSkill(currentProjectId, id); }); }}><Trash2 size={14} /> {confirmDelete === id ? "Confirm" : "Delete"}</button></span></li>)}
      </ul>
        : <div className="pl-blank"><IntegrationLogo id="skill" size={40} /><strong>{skills.length ? "No skills match these filters" : "No skills yet"}</strong><p>{skills.length ? "Try a different search." : "Add a skill, for example a code-review checklist, and the agent will follow it when a task fits."}</p></div>}
    {dialog && <SkillDialog key={dialog.id ?? "new"} projectId={currentProjectId} skillId={dialog.id} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); setMessage(dialog.id ? "Skill updated." : "Skill added."); load(); }} />}
  </>;
}
