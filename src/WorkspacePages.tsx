import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity, AlertCircle, ArrowDownRight, ArrowRight, Bot, CheckCircle2, ChevronDown,
  ChevronRight, Circle, CircleAlert, Clock3, Code2, Cpu, ExternalLink,
  FilePlus2, FolderKanban, FolderPlus, History, Image, Info, Layers3, LoaderCircle,
  Play, Plus, PlugZap, Radio, RefreshCw, Search, Server, Settings2, ShieldAlert,
  Sparkles, StopCircle, Trash2, Workflow, X, XCircle, Zap,
} from "lucide-react";
import {
  ApiError, triggerN8n, createProject, createWorkspaceItem, deleteProject, deleteWorkspaceItem, executeQuery, eventText, listWorkspaceItems, loadConfig,
  loadHistory, loadModelsStatus, loadProjectHistory, loadProjectSources, parseRun,
  loadMCPServers, loadMCPTools, loadN8nAudit, toggleMCPServer, toggleMCPTool,
} from "./api";
import type {
  ExecutionStrategy, HistoryRecord, JsonRecord, MCPServerItem, MCPToolItem, ModelRecord, ProjectData,
  ProjectExecutionRecord, ProjectSourceRecord, ProviderPolicy, RunSummary, StreamEvent, WorkspaceItem, WorkspaceKind,
} from "./types";
import { asArray, asNumber, asRecord, asText } from "./types";
import { useProject } from "./App";
import { setLastRun } from "./lastRun";
import { DemoDataBadge, ErrorDetail, ExecutionControls, LocalOnlyBadge, RunActivity, RunSummaryBar, RunTasks, hintOf, qualityInconclusive } from "./RunPanels";
import { FormattedText, RunResultCard, liveProgress } from "./RunResult";
import { BrowserStatusLine, N8nStatusPanel } from "./SystemPanels";
import type { N8nStatus } from "./api";

type SharedProps = { demoMode: boolean };

function Heading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: React.ReactNode }) {
  return <div className="page-heading workspace-page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action && <div className="heading-actions">{action}</div>}</div>;
}

function PreviewNote({ children = "Preview interface · backend connection not configured" }: { children?: React.ReactNode }) {
  return <div className="workspace-preview-note"><Sparkles size={14} /><span>{children}</span></div>;
}

function ErrorNotice({ message, retry }: { message: string; retry?: () => void }) {
  return <div className="error-banner"><CircleAlert size={16} /><span>{message}</span>{retry && <button onClick={retry}>Retry</button>}</div>;
}

function EmptyNotice({ icon, title, description }: { icon: React.ReactNode; title: string; description: string }) {
  return <div className="module-empty"><span className="module-empty-icon">{icon}</span><strong>{title}</strong><p>{description}</p></div>;
}

function StatusBadge({ state, children }: { state: "connected" | "preview" | "offline" | "unconfigured"; children: React.ReactNode }) {
  return <span className={`module-status ${state}`}><i />{children}</span>;
}

type ItemPageConfig = {
  kind: WorkspaceKind;
  eyebrow: string;
  title: string;
  description: string;
  note: string;
  emptyTitle: string;
  emptyBody: string;
  titleLabel: string;
  contentLabel: string;
  contentPlaceholder: string;
  createLabel: string;
  runLabel?: string;
  withExecutionOptions?: boolean;
};

const STARTER_PROMPT_KEY = "chiro.starter-prompt";
const STARTER_OPTIONS_KEY = "chiro.starter-options";

export function WorkspaceItemsSection({ config, demoMode, n8n = null }: { config: ItemPageConfig; demoMode: boolean; n8n?: N8nStatus | null }) {
  const navigate = useNavigate();
  const { currentProjectId } = useProject();
  const [items, setItems] = useState<WorkspaceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [reload, setReload] = useState(0);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [policy, setPolicy] = useState<ProviderPolicy>("hybrid");
  const [strategy, setStrategy] = useState<ExecutionStrategy>("sequential");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [webhook, setWebhook] = useState("");
  const [n8nResult, setN8nResult] = useState<Record<string, string>>({});
  const [formOpen, setFormOpen] = useState(false);

  useEffect(() => {
    if (demoMode) { setLoading(false); return; }
    const controller = new AbortController();
    setLoading(true); setError(null);
    void listWorkspaceItems(config.kind, currentProjectId, controller.signal).then(setItems).catch((cause: unknown) => { if (!(cause instanceof DOMException && cause.name === "AbortError")) setError(cause); }).finally(() => setLoading(false));
    return () => controller.abort();
  }, [config.kind, currentProjectId, demoMode, reload]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true); setError(null);
    try {
      await createWorkspaceItem(config.kind, { title: title.trim(), content, projectId: currentProjectId, metadata: config.withExecutionOptions ? { provider_policy: policy, execution_strategy: strategy, trigger: "manual", ...(webhook ? { n8n_webhook: webhook } : {}) } : {} });
      setTitle(""); setContent(""); setReload((value) => value + 1);
    } catch (cause) { setError(cause); } finally { setSaving(false); }
  };

  const remove = async (id: string) => {
    if (confirmDelete !== id) { setConfirmDelete(id); return; }
    setConfirmDelete(null);
    try { await deleteWorkspaceItem(config.kind, id); setReload((value) => value + 1); } catch (cause) { setError(cause); }
  };

  const runN8n = (item: WorkspaceItem) => {
    const hook = String(item.metadata.n8n_webhook ?? "");
    const set = (text: string) => setN8nResult((cur) => ({ ...cur, [item.id]: text }));
    set("Running via n8n…");
    void triggerN8n(hook, { automation: item.title, prompt: item.content, project_id: currentProjectId, provider_policy: item.metadata.provider_policy ?? null, execution_strategy: item.metadata.execution_strategy ?? null }, currentProjectId)
      .then((r) => set(`n8n answered (HTTP ${asText(r.http_status, "?")}) at ${new Date().toLocaleTimeString()}: ${JSON.stringify(r.response).slice(0, 300)}`))
      .catch((cause: unknown) => set(cause instanceof Error ? `${cause.message}${hintOf(cause) ? ` — ${hintOf(cause)}` : ""}` : "n8n trigger failed"));
  };

  const launch = (item: WorkspaceItem) => {
    window.sessionStorage.setItem(STARTER_PROMPT_KEY, item.content);
    const meta = item.metadata;
    if (typeof meta.provider_policy === "string" || typeof meta.execution_strategy === "string") {
      window.sessionStorage.setItem(STARTER_OPTIONS_KEY, JSON.stringify({ provider_policy: meta.provider_policy, execution_strategy: meta.execution_strategy }));
    }
    navigate("/");
  };

  return <section className="workspace-module-card">
    <div className="workspace-module-head"><div><h2>{config.title} in project “{currentProjectId}”</h2><p>{config.note}</p></div><span className="mini-counter">{demoMode ? "DEMO" : `${items.length} SAVED`}</span></div>
    {demoMode ? <EmptyNotice icon={<Info size={20} />} title="DEMO DATA mode" description="Saving needs the backend. Start FastAPI and run with CHIRO_DEMO_MODE unset." /> : <>
      <details className="new-item" open={formOpen || (!loading && !items.length)} onToggle={(event) => setFormOpen(event.currentTarget.open)}>
      <summary className="new-item-summary"><Plus size={16} /> {config.createLabel}</summary>
      <form className="workspace-item-form" onSubmit={(event) => void save(event)}>
        <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder={config.titleLabel} aria-label={config.titleLabel} maxLength={200} disabled={saving} />
        <textarea value={content} onChange={(event) => setContent(event.target.value)} placeholder={config.contentPlaceholder} aria-label={config.contentLabel} rows={3} disabled={saving} />
        {config.withExecutionOptions && <div className="composer-tools"><ExecutionControls policy={policy} onPolicy={setPolicy} strategy={strategy} onStrategy={setStrategy} disabled={saving} availability={null} /></div>}
        {config.withExecutionOptions && <select value={webhook} onChange={(event) => setWebhook(event.target.value)} aria-label="n8n webhook" disabled={saving || !n8n?.allowed_webhooks.length}><option value="">{n8n?.allowed_webhooks.length ? "No n8n webhook bound" : "n8n webhook binding unavailable (no allow-listed webhooks)"}</option>{(n8n?.allowed_webhooks ?? []).map((w) => <option key={w} value={w}>Bind n8n webhook: {w}</option>)}</select>}
        <div><button className="primary-button" type="submit" disabled={!title.trim() || saving}><Plus size={14} /> {saving ? "Saving…" : config.createLabel}</button></div>
      </form>
      </details>
      {error !== null && <div style={{ padding: "0 12px 12px" }}><ErrorDetail error={error} onRetry={() => setReload((value) => value + 1)} /></div>}
      {loading ? <div className="module-loading"><LoaderCircle className="spin" size={16} /> Loading…</div> : items.length ? <div className="item-grid">{items.map((item) => <div className="workspace-item-row item-card" key={item.id}>
        <div className="item-copy"><strong>{item.title}</strong><p>{item.content.length > 400 ? `${item.content.slice(0, 400)}…` : item.content}</p>{n8nResult[item.id] && <p className="n8n-result">{n8nResult[item.id]}</p>}<small className="subtle-note">{new Date(item.createdAt).toLocaleString()}{typeof item.metadata.provider_policy === "string" ? ` · ${item.metadata.provider_policy}/${asText(item.metadata.execution_strategy, "sequential")}` : ""}</small></div>
        <div className="item-actions">
          {typeof item.metadata.n8n_webhook === "string" && <button className="secondary-button" disabled={n8n !== null && !n8n.reachable} title={n8n && !n8n.reachable ? (n8n.error ?? "n8n not reachable") : `POST /webhook/${String(item.metadata.n8n_webhook)}`} onClick={() => runN8n(item)}><Zap size={13} /> Run via n8n</button>}
          {config.runLabel && <button className="secondary-button" onClick={() => launch(item)}><Play size={13} /> {config.runLabel}</button>}
          {config.kind === "creations" && <button className="secondary-button" onClick={() => void navigator.clipboard?.writeText(item.content)}>Copy</button>}
          <button className="secondary-button" onClick={() => void remove(item.id)} aria-label={`Delete ${item.title}`}><Trash2 size={13} /> {confirmDelete === item.id ? "Confirm delete" : "Delete"}</button>
        </div>
      </div>)}</div> : <EmptyNotice icon={<Info size={20} />} title={config.emptyTitle} description={config.emptyBody} />}
    </>}
  </section>;
}

type ProjectPreview = { id: string; name: string; createdAt: string; tasks: number };
const PROJECTS_KEY = "chiro.preview.projects.v1";

function readLegacyPreviewProjects(): ProjectPreview[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(PROJECTS_KEY) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((item): item is ProjectPreview => Boolean(item && typeof item === "object" && typeof item.name === "string"))
      : [];
  } catch {
    return [];
  }
}

export function ProjectsPage() {
  const { currentProjectId, setCurrentProjectId, projects, loadingProjects, projectsError, refreshProjects } = useProject();
  const [name, setName] = useState("");
  const [projectId, setProjectId] = useState("");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");

  // Project Inspection Drawer
  const [inspectingProject, setInspectingProject] = useState<ProjectData | null>(null);
  const [inspectTab, setInspectTab] = useState<"history" | "sources">("history");
  const [inspectHistory, setInspectHistory] = useState<ProjectExecutionRecord[]>([]);
  const [inspectSources, setInspectSources] = useState<ProjectSourceRecord[]>([]);
  const [loadingInspect, setLoadingInspect] = useState(false);
  const [inspectError, setInspectError] = useState("");

  // Legacy localStorage preview projects
  const [previewItems, setPreviewItems] = useState<ProjectPreview[]>([]);
  const [migratingId, setMigratingId] = useState<string | null>(null);
  const [migrationStatus, setMigrationStatus] = useState<string>("");

  useEffect(() => {
    setPreviewItems(readLegacyPreviewProjects());
  }, []);

  const handleCreateProject = async (event: FormEvent) => {
    event.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setCreateError("Project name cannot be empty.");
      return;
    }
    const cleanId = (projectId.trim() || cleanName.toLowerCase().replace(/[^a-z0-9_-]/g, "_").slice(0, 32)).trim();
    if (!/^[a-zA-Z0-9_-]+$/.test(cleanId)) {
      setCreateError("Project ID must contain only alphanumeric characters, hyphens, and underscores.");
      return;
    }
    setCreating(true);
    setCreateError("");
    try {
      await createProject({
        id: cleanId,
        name: cleanName,
        description: description.trim(),
      });
      await refreshProjects();
      setName("");
      setProjectId("");
      setDescription("");
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Failed to create project.");
    } finally {
      setCreating(false);
    }
  };

  const handleInspect = async (project: ProjectData) => {
    setInspectingProject(project);
    setLoadingInspect(true);
    setInspectError("");
    try {
      const [hist, srcs] = await Promise.all([
        loadProjectHistory(project.id, 20),
        loadProjectSources(project.id, 50),
      ]);
      setInspectHistory(hist);
      setInspectSources(srcs);
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : "Could not load project details.");
    } finally {
      setLoadingInspect(false);
    }
  };

  const handleDelete = async (projId: string) => {
    if (projId === "default") return;
    if (!window.confirm(`Are you sure you want to delete project '${projId}' and its associated memory records?`)) {
      return;
    }
    try {
      await deleteProject(projId);
      if (currentProjectId === projId) {
        setCurrentProjectId("default");
      }
      if (inspectingProject?.id === projId) {
        setInspectingProject(null);
      }
      await refreshProjects();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to delete project.");
    }
  };

  const handleMigrate = async (item: ProjectPreview) => {
    setMigratingId(item.id);
    setMigrationStatus("");
    const cleanId = item.id.replace(/^preview-/, "p_").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 32);
    try {
      await createProject({
        id: cleanId,
        name: item.name,
        description: "Migrated from browser preview storage",
      });
      await refreshProjects();
      setMigrationStatus(`Successfully imported '${item.name}' to backend storage as ID '${cleanId}'.`);
    } catch (err) {
      setMigrationStatus(`Migration failed: ${err instanceof Error ? err.message : "Unknown error"}`);
    } finally {
      setMigratingId(null);
    }
  };

  return (
    <div className="page-stack workspace-module-page">
      <Heading
        eyebrow="PERSISTENT WORKSPACE PROJECTS"
        title="Projects"
        description="Organize execution runs, memory records, and web sources into isolated project workspaces."
        action={
          <button className="secondary-button" onClick={() => void refreshProjects()}>
            <RefreshCw size={14} /> Refresh
          </button>
        }
      />

      {/* Migration callout for legacy browser projects */}
      {previewItems.length > 0 && (
        <div className="migration-banner">
          <div>
            <strong>Preview data detected:</strong> Found {previewItems.length} browser-only projects from preview mode.
            Data remains preserved in browser storage. Click to import to persistent backend storage.
          </div>
          <div className="migration-banner-actions">
            {previewItems.slice(0, 3).map((item) => (
              <button
                key={item.id}
                className="secondary-button"
                style={{ fontSize: "13px", padding: "3px 8px" }}
                disabled={migratingId === item.id}
                onClick={() => void handleMigrate(item)}
              >
                {migratingId === item.id ? <LoaderCircle size={10} className="spin" /> : <FolderPlus size={10} />}
                Import &ldquo;{item.name}&rdquo;
              </button>
            ))}
          </div>
        </div>
      )}

      {migrationStatus && (
        <div className="workspace-preview-note">
          <Sparkles size={14} />
          <span>{migrationStatus}</span>
        </div>
      )}

      {/* Project Creation Form */}
      <form className="project-create-form" onSubmit={handleCreateProject} style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
        <div style={{ display: "flex", gap: "8px", width: "100%" }}>
          <span className="project-create-icon"><FolderPlus size={18} /></span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Project name (e.g. Market Research 2026)…"
            aria-label="Project name"
            maxLength={80}
            disabled={creating}
            style={{ flex: 2 }}
          />
          <input
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            placeholder="Project ID (optional, e.g. market_res_26)…"
            aria-label="Project ID"
            maxLength={32}
            disabled={creating}
            style={{ flex: 1 }}
          />
          <button className="primary-button" type="submit" disabled={!name.trim() || creating}>
            {creating ? <LoaderCircle size={14} className="spin" /> : <Plus size={14} />}
            <span>Create project</span>
          </button>
        </div>
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Brief description or purpose (optional)…"
          aria-label="Project description"
          maxLength={200}
          disabled={creating}
          style={{ width: "100%", padding: "6px 10px", borderRadius: "6px", border: "1px solid #dce5e8", fontSize: "13px" }}
        />
      </form>

      {createError && <ErrorNotice message={createError} />}
      {projectsError && <ErrorNotice message={projectsError} retry={() => void refreshProjects()} />}

      {/* Projects List Card */}
      <div className="workspace-module-card">
        <div className="workspace-module-head">
          <div>
            <h2>Active Projects</h2>
            <p>Organize your chats, files, and saved context</p>
          </div>
          <span className="mini-counter">{projects.length} {projects.length === 1 ? "project" : "projects"}</span>
        </div>

        {loadingProjects ? (
          <div className="module-loading">
            <LoaderCircle className="spin" size={16} /> Loading projects…
          </div>
        ) : projects.length ? (
          <div className="project-list">
            {projects.map((project) => {
              const isDefault = project.id === "default" || project.id.startsWith("u_");
              const isActive = project.id === currentProjectId;
              return (
                <article
                  className="project-card"
                  key={project.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "12px 14px",
                    border: isActive ? "1px solid #43c5a5" : "1px solid #e2e9ec",
                    background: isActive ? "#f4fbf9" : "#ffffff",
                    borderRadius: "8px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "12px", flex: 1 }}>
                    <span className="project-mark" style={{ color: isActive ? "#158f79" : "#607280" }}>
                      <FolderKanban size={18} />
                    </span>
                    <div className="project-copy">
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <strong>{project.name}</strong>
                        {isDefault ? (
                          <span className="project-tag-default">Default</span>
                        ) : null}
                        {isActive && <span className="project-badge-active">Active</span>}
                      </div>
                      <small style={{ color: "#7f909b", marginTop: "2px", display: "block" }}>
                        {project.created_at ? `Created ${new Date(project.created_at).toLocaleDateString()}` : "Workspace"}
                        {project.description ? ` · ${project.description}` : ""}
                      </small>
                    </div>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    {!isActive && (
                      <button
                        className="secondary-button"
                        style={{ fontSize: "13px", padding: "4px 10px" }}
                        onClick={() => setCurrentProjectId(project.id)}
                      >
                        Set Active
                      </button>
                    )}
                    <button
                      className="secondary-button"
                      style={{ fontSize: "13px", padding: "4px 10px", display: "flex", alignItems: "center", gap: "4px" }}
                      onClick={() => void handleInspect(project)}
                    >
                      <Info size={12} /> Inspect
                    </button>
                    {!isDefault && (
                      <button
                        className="icon-button"
                        title="Delete project"
                        aria-label={`Delete project ${project.name}`}
                        style={{ color: "#b42318", padding: "4px" }}
                        onClick={() => void handleDelete(project.id)}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyNotice
            icon={<FolderKanban size={20} />}
            title="No projects found"
            description="Create your first project above to partition task executions and long-term memory."
          />
        )}
      </div>

      {/* Project Inspection Drawer */}
      {inspectingProject && (
        <section className="project-drawer">
          <div className="project-drawer-header">
            <div>
              <span className="eyebrow">PROJECT INSPECTOR</span>
              <h3 style={{ margin: "4px 0 0", fontSize: "14px", fontWeight: 650, color: "#2e3e4a" }}>
                {inspectingProject.name} (<code>{inspectingProject.id}</code>)
              </h3>
              <p style={{ margin: "2px 0 0", fontSize: "13px", color: "#7f909b" }}>
                {inspectingProject.description || "No project description provided."}
              </p>
            </div>
            <button
              className="icon-button"
              onClick={() => setInspectingProject(null)}
              title="Close inspection"
              aria-label="Close inspection"
            >
              <X size={16} />
            </button>
          </div>

          <div className="project-drawer-tabs">
            <button
              className={`project-tab-btn ${inspectTab === "history" ? "active" : ""}`}
              onClick={() => setInspectTab("history")}
            >
              Execution History ({inspectHistory.length})
            </button>
            <button
              className={`project-tab-btn ${inspectTab === "sources" ? "active" : ""}`}
              onClick={() => setInspectTab("sources")}
            >
              Web Sources ({inspectSources.length})
            </button>
          </div>

          {inspectError && <ErrorNotice message={inspectError} />}

          {loadingInspect ? (
            <div className="module-loading">
              <LoaderCircle className="spin" size={16} /> Loading project details…
            </div>
          ) : inspectTab === "history" ? (
            inspectHistory.length ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {inspectHistory.map((item) => (
                  <div
                    key={item.id}
                    style={{
                      padding: "10px 12px",
                      borderRadius: "7px",
                      border: "1px solid #e4ecf0",
                      background: "#fafcfc",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                      <span style={{ fontWeight: 600, fontSize: "14px", color: "#2e3e4a" }}>
                        {item.user_query}
                      </span>
                      <div style={{ display: "flex", gap: "6px" }}>
                        <span className="project-tag-custom">{item.execution_mode}</span>
                        <span className={`storage-badge ${item.validation_passed === true ? "active" : item.validation_passed === false ? "standby" : ""}`}>
                          {item.validation_passed === true ? "Passed" : item.validation_passed === false ? "Failed" : "Completed"}
                        </span>
                      </div>
                    </div>
                    {item.final_response && (
                      <p style={{ margin: "4px 0 0", fontSize: "13px", color: "#4f6270", lineHeight: 1.4 }}>
                        {item.final_response.slice(0, 240)}{item.final_response.length > 240 ? "…" : ""}
                      </p>
                    )}
                    <small style={{ color: "#8a9aa4", fontSize: "12px", marginTop: "4px", display: "block" }}>
                      ID: {item.id} · Policy: {item.provider_policy} · Strategy: {item.execution_strategy} {item.created_at ? `· ${item.created_at}` : ""}
                    </small>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyNotice
                icon={<History size={18} />}
                title="No executions recorded"
                description={`No tasks have been executed under project '${inspectingProject.id}' yet.`}
              />
            )
          ) : (
            inspectSources.length ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {inspectSources.map((source) => (
                  <div
                    key={source.id}
                    style={{
                      padding: "10px 12px",
                      borderRadius: "7px",
                      border: "1px solid #e4ecf0",
                      background: "#fafcfc",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <a
                        href={source.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ fontWeight: 600, fontSize: "14px", color: "#168f80", display: "flex", alignItems: "center", gap: "4px" }}
                      >
                        <ExternalLink size={12} /> {source.title || source.url}
                      </a>
                      <span className="storage-badge active" style={{ fontSize: "12px" }}>
                        {source.provider || "web"}
                      </span>
                    </div>
                    {source.snippet && (
                      <p style={{ margin: "4px 0 0", fontSize: "13px", color: "#4f6270" }}>
                        {source.snippet}
                      </p>
                    )}
                    <small style={{ color: "#8a9aa4", fontSize: "12px", marginTop: "4px", display: "block" }}>
                      Execution ID: {source.execution_id} · Retrieved: {source.retrieved_at}
                    </small>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyNotice
                icon={<Search size={18} />}
                title="No web sources"
                description={`No web search sources have been associated with project '${inspectingProject.id}' yet.`}
              />
            )
          )}
        </section>
      )}
    </div>
  );
}

export function TasksPage({ demoMode }: SharedProps) {
  const { currentProjectId, projects } = useProject();
  const [selectedProjectFilter, setSelectedProjectFilter] = useState<string>("");
  const [history, setHistory] = useState<HistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [reload, setReload] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void loadHistory(100, demoMode, controller.signal, selectedProjectFilter || undefined)
      .then(setHistory)
      .catch((cause) => { if (cause instanceof DOMException && cause.name === "AbortError") return; setError(cause instanceof Error ? cause.message : "Could not load task history."); })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [demoMode, reload, selectedProjectFilter]);

  const filtered = useMemo(
    () => history.filter((item) => `${item.description} ${item.modelUsed}`.toLowerCase().includes(search.toLowerCase())),
    [history, search],
  );

  return (
    <div className="page-stack workspace-module-page">
      {demoMode && <PreviewNote>Preview task history · sample records; not real Chiro runs.</PreviewNote>}
      <Heading
        eyebrow=""
        title="History"
        description="Your recent chats and task runs."
        action={
          <button className="secondary-button" onClick={() => setReload((value) => value + 1)}>
            <RefreshCw size={14} /> Refresh
          </button>
        }
      />
      <div className="task-toolbar" style={{ flexWrap: "wrap", gap: "10px" }}>
        <div>
          <strong>{loading ? "Loading…" : `${filtered.length} ${filtered.length === 1 ? "run" : "runs"}`}</strong>
          <span>{demoMode ? "Example history" : "Recent runs"}</span>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
            <select
              value={selectedProjectFilter}
              onChange={(e) => setSelectedProjectFilter(e.target.value)}
              className="policy-select"
              style={{ fontSize: "13px", padding: "4px 8px", border: "1px solid #e5e7eb", borderRadius: "8px", background: "#fff" }}
              aria-label="Filter tasks by project"
            >
              <option value="">All Projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <label className="search-input">
            <Search size={15} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search task history"
            />
          </label>
        </div>
      </div>
      {error && <ErrorNotice message={error} retry={() => setReload((value) => value + 1)} />}
      {loading ? (
        <div className="module-loading">
          <LoaderCircle className="spin" size={17} /> Loading tasks…
        </div>
      ) : filtered.length ? (
        <div className="task-history-list">
          {filtered.map((task) => {
            const rawObj = (task.raw && typeof task.raw === "object") ? (task.raw as Record<string, unknown>) : {};
            const answerExcerpt = typeof rawObj.final_response === "string" && rawObj.final_response.trim()
              ? rawObj.final_response.trim().slice(0, 280)
              : "";
            const outcomeLabel = task.passed === true ? "Success" : task.passed === false ? "Failed" : "Recorded";
            return (
            <article className="task-history-card" key={task.id}>
              <button
                className="task-history-row"
                onClick={() => setExpanded(expanded === task.id ? null : task.id)}
              >
                <span className={`task-history-result ${task.passed === true ? "good" : "unknown"}`}>
                  {task.passed === true ? <CheckCircle2 size={16} /> : <CheckCircle2 size={16} style={{ opacity: 0.45 }} />}
                </span>
                <span className="task-history-copy">
                  <strong>{task.description}</strong>
                  <small>
                    {task.modelUsed}
                    {task.createdAt ? ` · ${new Date(task.createdAt).toLocaleString()}` : ""}
                  </small>
                </span>
                <span className="task-history-confidence">
                  {task.confidence === undefined ? outcomeLabel : `${Math.round(task.confidence * 100)}%`}
                </span>
                {expanded === task.id ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </button>
              {expanded === task.id && (
                <div style={{ padding: "0 14px 12px" }}>
                  {answerExcerpt && (
                    <p style={{ margin: "0 0 8px", fontSize: 13.5, color: "#111827", whiteSpace: "pre-wrap" }}>
                      {answerExcerpt}{typeof rawObj.final_response === "string" && rawObj.final_response.length > 280 ? "…" : ""}
                    </p>
                  )}
                  <details>
                    <summary className="subtle-note" style={{ cursor: "pointer" }}>Technical record (JSON)</summary>
                    <pre className="task-history-raw">{JSON.stringify(task.raw, null, 2)}</pre>
                  </details>
                </div>
              )}
            </article>
            );
          })}
        </div>
      ) : (
        <EmptyNotice
          icon={<History size={20} />}
          title="No tasks found"
          description="Run a Chiro task or adjust your search to see history here."
        />
      )}
    </div>
  );
}

const libraryTemplates = [
  { title: "Research brief", category: "Research", icon: <Search size={17} />, prompt: "Create a concise research brief with key findings, source links, and a recommendation." },
  { title: "Code review", category: "Engineering", icon: <Code2 size={17} />, prompt: "Review this code for bugs, security risks, and maintainability. Explain findings by severity." },
  { title: "Compare options", category: "Analysis", icon: <ArrowDownRight size={17} />, prompt: "Compare the options I provide using explicit criteria, trade-offs, and a clear recommendation." },
  { title: "Task breakdown", category: "Planning", icon: <Workflow size={17} />, prompt: "Break this goal into dependent subtasks and recommend how a multi-agent team should execute them." },
];

export function LibraryPage({ demoMode = false }: Partial<SharedProps>) {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const visibleTemplates = libraryTemplates.filter((template) => `${template.title} ${template.category}`.toLowerCase().includes(search.toLowerCase()));
  const launch = (prompt: string) => { window.sessionStorage.setItem("chiro.starter-prompt", prompt); navigate("/"); };
  return <div className="page-stack workspace-module-page">
    <Heading eyebrow="" title="Library" description="Save reusable prompts and open them directly in Chat." />
    <WorkspaceItemsSection demoMode={demoMode} config={{
      kind: "library", eyebrow: "", title: "Saved prompts", description: "",
      note: "Your reusable prompts and instructions.",
      emptyTitle: "No saved prompts yet", emptyBody: "Save a prompt above and reuse it in any chat.",
      titleLabel: "Name", contentLabel: "Prompt", contentPlaceholder: "Write a prompt you want to reuse…",
      createLabel: "Save prompt", runLabel: "Use in chat",
    }} />
    <div className="library-toolbar"><span className="subtle-note">Starter templates</span></div>
    <div className="library-toolbar"><label className="search-input"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search templates" aria-label="Search templates" /></label><span className="mini-counter">{visibleTemplates.length} templates</span></div>
    {visibleTemplates.length ? <div className="library-template-grid">{visibleTemplates.map((template) => <article className="library-template" key={template.title}><div className="library-template-top"><span className="library-template-icon">{template.icon}</span><span className="template-category">{template.category}</span></div><h2>{template.title}</h2><p>{template.prompt}</p><button className="secondary-button" onClick={() => launch(template.prompt)}>Use <ArrowRight size={13} /></button></article>)}</div> : <div className="workspace-module-card"><EmptyNotice icon={<Search size={20} />} title="No matching templates" description="Try a different search term." /></div>}
  </div>;
}

export function CreationsPage({ demoMode = false }: Partial<SharedProps>) {
  return <div className="page-stack workspace-module-page">
    <Heading eyebrow="" title="Creations" description="Saved answers, drafts, and outputs from your chats." />
    <WorkspaceItemsSection demoMode={demoMode} config={{
      kind: "creations", eyebrow: "", title: "Saved creations", description: "",
      note: "Save results from Chat or add your own notes here.",
      emptyTitle: "No creations yet", emptyBody: "Click Save as creation on any answer in Chat.",
      titleLabel: "Title", contentLabel: "Content", contentPlaceholder: "Paste or write content to save…",
      createLabel: "Save creation",
    }} />
  </div>;
}
