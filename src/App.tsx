import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import {
  Activity, AlertCircle, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, BadgeCheck,
  Bot, Boxes, BrainCircuit, Bookmark, Check, CheckCircle2, ChevronDown, ChevronRight,
  Circle, CircleHelp, CircleX, Clock3, Code2, Command, Cpu, Database,
  ExternalLink, FileText, FolderKanban, Gauge, GitBranch, Globe2, History,
  Layers3, LibraryBig, LoaderCircle, LogOut, Menu, MessageSquare, Monitor,
  MoreHorizontal, PanelLeftClose, PanelLeftOpen, Play, Plus, Radio, RefreshCw,
  Search, Send, Settings2, ShieldCheck, Sparkles, Square, StopCircle,
  Workflow, X, Zap, PlugZap, Image as ImageIcon,
} from "lucide-react";
import { ApiError, createWorkspaceItem, executeQuery, eventText, getHealth, getMemoryStatus, loadConfig, loadHistory, loadMemoryStats, loadModelsStatus, loadProjects, parseRun, performSearch, searchMemory } from "./api";
import type { ExecutionStrategy, HealthStatus, HistoryRecord, JsonRecord, MemorySearchResultItem, MemoryStatusData, ModelRecord, ModelsStatus, ProjectData, ProviderPolicy, RunSummary, SearchResponseData, SearchResultItem, StreamEvent } from "./types";
import { asArray, asNumber, asRecord, asText, displayValue } from "./types";
import { setLastRun, useLastRun } from "./lastRun";
import { DemoDataBadge, ErrorDetail, ExecutionControls, RunActivity, RunSummaryBar, RunTasks, RunWaves, hintOf, qualityInconclusive, usablePolicy } from "./RunPanels";
import { FormattedText, RunResultCard, liveProgress, runStatus } from "./RunResult";
import { StarterPrompts, SystemHealthPage, WorkspacePage, describeBackend, useSystemHealth } from "./SystemPanels";
import { DrawerButtons, DrawerProvider, WorkDrawer, useDrawer } from "./WorkDrawer";
import { ComputerPage } from "./ComputerPage";
import { AutomationsPage } from "./AutomationsPage";
import { PluginsPage } from "./PluginsPage";
import { CreationsPage, LibraryPage, ProjectsPage, TasksPage } from "./WorkspacePages";
import { useAuth } from "@/auth/AuthContext";
import { Button } from "@/components/ui/button";

const HealthContext = createContext<{ health: HealthStatus; demoMode: boolean; refresh: () => void }>(
  { health: { connected: false, demoMode: false, pending: true }, demoMode: false, refresh: () => undefined },
);

export interface ProjectContextType {
  currentProjectId: string;
  setCurrentProjectId: (id: string) => void;
  projects: ProjectData[];
  loadingProjects: boolean;
  projectsError: string;
  refreshProjects: () => Promise<void>;
  activeProject: ProjectData | undefined;
}

export const ProjectContext = createContext<ProjectContextType>({
  currentProjectId: "default",
  setCurrentProjectId: () => undefined,
  projects: [],
  loadingProjects: false,
  projectsError: "",
  refreshProjects: async () => {},
  activeProject: undefined,
});

export function useProject() {
  return useContext(ProjectContext);
}

const stageNames = ["planner", "router", "executor", "critic", "verifier", "assembler"] as const;
type StageName = typeof stageNames[number];
type ChatMessage = { id: string; role: "user" | "assistant"; content: string; demo?: boolean; failed?: boolean };

export function useBackend() {
  return useContext(HealthContext);
}

function App() {
  const [health, setHealth] = useState<HealthStatus>({ connected: false, demoMode: false, pending: true });
  const [refreshToken, setRefreshToken] = useState(0);
  const refresh = useCallback(() => setRefreshToken((value) => value + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    void getHealth(controller.signal).then(setHealth);
    const interval = window.setInterval(() => void getHealth().then(setHealth), 20000);
    return () => { controller.abort(); window.clearInterval(interval); };
  }, [refreshToken]);
  const demoMode = !health.connected && health.demoMode;
  const context = useMemo(() => ({ health, demoMode, refresh }), [health, demoMode, refresh]);

  const [currentProjectId, setCurrentProjectIdState] = useState<string>(() => {
    try {
      return window.sessionStorage.getItem("chiro.selected-project-id") || "default";
    } catch {
      return "default";
    }
  });

  const setCurrentProjectId = useCallback((id: string) => {
    setCurrentProjectIdState(id);
    try {
      window.sessionStorage.setItem("chiro.selected-project-id", id);
    } catch {}
    window.dispatchEvent(new CustomEvent("chiro:project-selected", { detail: id }));
  }, []);

  const [projects, setProjects] = useState<ProjectData[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [projectsError, setProjectsError] = useState("");

  const refreshProjects = useCallback(async () => {
    setLoadingProjects(true);
    setProjectsError("");
    try {
      const list = await loadProjects();
      setProjects(list);
      // The shared legacy "default" project is admin-only: fall back to the caller's own default project.
      setCurrentProjectIdState((cur) => {
        if (!list.length || list.some((p) => p.id === cur)) return cur;
        const next = (list.find((p) => p.id.startsWith("u_")) ?? list[0]).id;
        try { window.sessionStorage.setItem("chiro.selected-project-id", next); } catch {}
        return next;
      });
    } catch (err) {
      setProjectsError(err instanceof Error ? err.message : "Failed to load projects");
    } finally {
      setLoadingProjects(false);
    }
  }, []);

  useEffect(() => {
    void refreshProjects();
    const handleUpdate = () => void refreshProjects();
    window.addEventListener("chiro:projects-updated", handleUpdate);
    return () => window.removeEventListener("chiro:projects-updated", handleUpdate);
  }, [refreshProjects]);

  const activeProject = useMemo(() => {
    return projects.find((p) => p.id === currentProjectId) || projects[0];
  }, [projects, currentProjectId]);

  const projectContextValue = useMemo(() => ({
    currentProjectId,
    setCurrentProjectId,
    projects,
    loadingProjects,
    projectsError,
    refreshProjects,
    activeProject,
  }), [currentProjectId, setCurrentProjectId, projects, loadingProjects, projectsError, refreshProjects, activeProject]);

  return (
    <HealthContext.Provider value={context}>
      <ProjectContext.Provider value={projectContextValue}>
        <DrawerProvider><WorkspaceShell>
          <Routes>
            <Route path="/" element={<ChatPage />} />
            <Route path="/pipeline" element={<PipelinePage />} />
            <Route path="/models" element={<ModelsPage />} />
            <Route path="/memory" element={<MemoryPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/computer" element={<ComputerPage demoMode={demoMode} />} />
            <Route path="/plugins" element={<PluginsPage demoMode={demoMode} />} />
            <Route path="/automations" element={<AutomationsPage demoMode={demoMode} />} />
            <Route path="/projects" element={<ProjectsPage />} />
            <Route path="/tasks" element={<TasksPage demoMode={demoMode} />} />
            <Route path="/library" element={<LibraryPage demoMode={demoMode} />} />
            <Route path="/creations" element={<CreationsPage demoMode={demoMode} />} />
            <Route path="/workspace" element={<WorkspacePage />} />
            <Route path="/health" element={<SystemHealthPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </WorkspaceShell></DrawerProvider>
      </ProjectContext.Provider>
    </HealthContext.Provider>
  );
}

function WorkspaceShell({ children }: { children: ReactNode }) {
  const { health, demoMode, refresh } = useBackend();
  const { open: drawerOpen } = useDrawer();
  const { user: account, logout } = useAuth();
  const { health: systemReport, error: systemError } = useSystemHealth(60000);
  const backendInfo = describeBackend(health, systemReport, systemError);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const titles: Record<string, string> = { "/": "Chat", "/pipeline": "Pipeline trace", "/models": "Agents & models", "/memory": "Memory", "/settings": "Settings", "/computer": "Computer", "/plugins": "Plugins", "/automations": "Automations", "/projects": "Projects", "/tasks": "History", "/library": "Library", "/creations": "Creations", "/workspace": "Workspace", "/health": "System health" };
  const close = () => setMobileOpen(false);
  useEffect(() => { setMobileOpen(false); }, [location.pathname]);
  const pageTitle = titles[location.pathname] ?? "Workspace";
  useEffect(() => {
    const keydown = (event: WindowEventMap["keydown"]) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        navigate("/");
        window.dispatchEvent(new Event("chiro:new-task"));
      }
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [navigate]);

  return (
    <div className={`workspace ${collapsed ? "is-collapsed" : ""} ${drawerOpen ? "has-drawer" : ""}`}>
      {mobileOpen && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
      <aside className={`sidebar ${mobileOpen ? "mobile-open" : ""}`} aria-label="Sidebar">
        <div className="brand-row">
          <Link className="brand-link" to="/" aria-label="CHIRO home" onClick={() => setMobileOpen(false)}>
            <img src="/chiro-mark.svg" className="brand-mark" alt="" />
            <span className="brand-word">chiro<span className="brand-period">.</span><small>AGENT WORKSPACE</small></span>
          </Link>
          <button className="sidebar-collapse" title={collapsed ? "Expand navigation" : "Collapse navigation"} aria-label={collapsed ? "Expand navigation" : "Collapse navigation"} aria-expanded={!collapsed} onClick={() => setCollapsed((value) => !value)}>
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
          <button className="mobile-close" aria-label="Close navigation" onClick={() => setMobileOpen(false)}><X size={18} /></button>
        </div>
        <Link className="new-task-button" to="/" aria-label="New task" title="New task (Ctrl/⌘ K)" onClick={() => { setMobileOpen(false); window.dispatchEvent(new Event("chiro:new-task")); }}>
          <Plus size={16} strokeWidth={2.4} /><span>New task</span><kbd>⌘ K</kbd>
        </Link>
        <nav className="side-nav" aria-label="Main navigation">
          <div className="nav-label">WORK</div>
          <NavItem to="/" label="Chat" icon={<MessageSquare size={18} />} onNavigate={close} />
          <NavItem to="/computer" label="Computer" icon={<Monitor size={18} />} onNavigate={close} />
          <NavItem to="/workspace" label="Workspace" icon={<FileText size={18} />} onNavigate={close} />
          <div className="nav-label nav-label-spaced">AUTOMATIONS</div>
          <NavItem to="/automations" label="Automations" icon={<Workflow size={18} />} onNavigate={close} />
          <NavItem to="/plugins" label="Plugins" icon={<PlugZap size={18} />} onNavigate={close} />
          <div className="nav-label nav-label-spaced">LIBRARY</div>
          <NavItem to="/library" label="Library" icon={<LibraryBig size={18} />} onNavigate={close} />
          <NavItem to="/creations" label="Creations" icon={<ImageIcon size={18} />} onNavigate={close} />
          <NavItem to="/tasks" label="History" icon={<History size={18} />} onNavigate={close} />
          <NavItem to="/memory" label="Memory" icon={<BrainCircuit size={18} />} onNavigate={close} />
          <div className="nav-section-heading"><span className="nav-label nav-label-spaced">PROJECTS</span><Link to="/projects" className="nav-add" aria-label="Create project" title="Create project" onClick={close}><Plus size={14} /></Link></div>
          <NavItem to="/projects" label="All projects" icon={<FolderKanban size={18} />} onNavigate={close} />
          <ProjectQuickLinks collapsed={collapsed} />
          <div className="nav-label nav-label-spaced">SYSTEM</div>
          <NavItem to="/models" label="Agents & models" icon={<Bot size={18} />} onNavigate={close} />
          <NavItem to="/health" label="System health" icon={<Gauge size={18} />} onNavigate={close} />
          <NavItem to="/settings" label="Settings" icon={<Settings2 size={18} />} onNavigate={close} />
          <details className="nav-advanced" open={location.pathname === "/pipeline"}>
            <summary className="nav-label nav-label-spaced">ADVANCED</summary>
            <NavItem to="/pipeline" label="Pipeline trace" icon={<GitBranch size={18} />} onNavigate={close} />
          </details>
        </nav>
        <div className="sidebar-bottom">
          <div className={`connection-card is-${demoMode ? "demo" : backendInfo.level}`} role="status" title={`${backendInfo.label}: ${backendInfo.detail}`}>
            <span className="connection-dot" aria-hidden="true" />
            <span className="connection-copy"><strong>{demoMode ? "DEMO DATA" : backendInfo.level === "connected" ? "Backend connected" : backendInfo.level === "degraded" ? "Backend degraded" : backendInfo.level === "checking" ? "Checking backend…" : "Backend offline"}</strong><small>{demoMode ? "Sample data, no backend" : backendInfo.detail}</small></span>
            <button onClick={refresh} className="refresh-icon" title="Refresh backend status" aria-label="Refresh backend status"><RefreshCw size={14} /></button>
          </div>
          <div className="profile-row" aria-label="Account">
            <span className="profile-avatar">{(account?.full_name ?? "?").charAt(0).toUpperCase()}</span>
            <span className="profile-copy"><strong>{account?.full_name}</strong><small>{account?.email}</small></span>
            {/* inline style: the legacy global button rules in styles.css outrank layered Tailwind utilities */}
            <Button variant="ghost" size="icon" title="Sign out" aria-label="Sign out" style={{ background: "transparent", border: 0, color: "inherit", boxShadow: "none" }} onClick={() => void logout()}><LogOut size={16} /></Button>
          </div>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <button className="mobile-menu" aria-label="Open navigation" onClick={() => setMobileOpen(true)}><Menu size={20} /></button>
          <div className="breadcrumbs"><span className="crumb-muted">Chiro</span><ChevronRight size={14} /><span>{pageTitle}</span></div>
          <div className="topbar-actions">
            <ProjectTopBarSelector />
            {demoMode ? <DemoDataBadge /> : null}
            <DrawerButtons />
            <StatusIndicator />
          </div>
        </header>
        <main className={`page-content ${location.pathname === "/" || location.pathname === "/computer" ? "is-chat" : ""}`} key={location.pathname}>{children}</main>
      </div>
      <WorkDrawer />
    </div>
  );
}

/** One compact connectivity indicator: is the API reachable, and what does the real system health report. */
function StatusIndicator() {
  const { health } = useBackend();
  const { health: system, error } = useSystemHealth(60000);
  const info = describeBackend(health, system, error);
  const level = { connected: "ok", degraded: "warn", disconnected: "error", checking: "off" }[info.level];
  const detail = `${info.label} · ${info.detail}`;
  return <Link to="/health" className={`status-indicator status-${level}`} title={`${detail}. Open System health`} aria-label={`Backend status: ${detail}`}><span className="status-dot" aria-hidden="true" /><span className="status-text">{info.label}</span></Link>;
}

function ProjectTopBarSelector() {
  const { currentProjectId, setCurrentProjectId, projects } = useProject();
  if (!projects.length) return null;
  return (
    <div className="topbar-project-select" title="Active Project Scope">
      <FolderKanban size={13} className="topbar-project-icon" />
      <select
        id="topbar-active-project"
        className="topbar-project-dropdown"
        value={currentProjectId}
        onChange={(e) => setCurrentProjectId(e.target.value)}
        aria-label="Active Project"
      >
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} {p.id === "default" ? "(Default)" : `(${p.id})`}
          </option>
        ))}
      </select>
    </div>
  );
}

function NavItem({ to, label, icon, onNavigate }: { to: string; label: string; icon: ReactNode; onNavigate: () => void }) {
  // aria-label + title keep the item named and tooltipped when the sidebar is collapsed to icons only
  return <NavLink to={to} end={to === "/"} onClick={onNavigate} aria-label={label} title={label} className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
    {icon}<span>{label}</span>
  </NavLink>;
}

function ProjectQuickLinks({ collapsed }: { collapsed: boolean }) {
  const { projects, currentProjectId, setCurrentProjectId } = useProject();
  if (!projects.length) return null;
  return (
    <div className="project-quick-links" aria-label={collapsed ? "Projects" : undefined}>
      {projects.slice(0, 5).map((project) => (
        <button
          key={project.id}
          className={`project-quick-link ${project.id === currentProjectId ? "is-active-project" : ""}`}
          title={`${project.name} (${project.id})`}
          onClick={() => setCurrentProjectId(project.id)}
        >
          <span className={`project-quick-dot ${project.id === currentProjectId ? "active" : ""}`} />
          <span>{project.name}</span>
          {project.id === "default" && <span className="project-tag-default" style={{ marginLeft: "auto" }}>default</span>}
        </button>
      ))}
    </div>
  );
}

function PageHeading({ eyebrow, title, subtitle, right }: { eyebrow?: string; title: string; subtitle: string; right?: ReactNode }) {
  return <div className="page-heading"><div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}<h1>{title}</h1><p>{subtitle}</p></div>{right && <div className="heading-actions">{right}</div>}</div>;
}

function DemoBanner() {
  const { demoMode } = useBackend();
  if (!demoMode) return null;
  return <div className="demo-banner"><Sparkles size={15} /><span><strong>DEMO DATA</strong> — sample records and simulated runs are shown because FastAPI is not connected and CHIRO_DEMO_MODE=true. No model is being called.</span><Link to="/settings">Configure connection <ArrowRight size={13} /></Link></div>;
}

function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return <div className="error-banner"><AlertCircle size={17} /><span>{message}</span>{onRetry && <button onClick={onRetry}>Try again</button>}</div>;
}

function EmptyState({ icon, title, body, action }: { icon: ReactNode; title: string; body: string; action?: ReactNode }) {
  return <div className="empty-state"><div className="empty-icon">{icon}</div><h3>{title}</h3><p>{body}</p>{action}</div>;
}

function ChatPage() {
  const { demoMode } = useBackend();
  const { currentProjectId, setCurrentProjectId, projects } = useProject();
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [events, setEvents] = useState<StreamEvent[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [lastPrompt, setLastPrompt] = useState("");
  const [providerPolicy, setProviderPolicy] = useState<ProviderPolicy>("hybrid");
  const [strategy, setStrategy] = useState<ExecutionStrategy>("sequential");
  const [serverConfig, setServerConfig] = useState<JsonRecord | null>(null);
  const [errorHint, setErrorHint] = useState<string | undefined>(undefined);
  const [run, setRun] = useState<RunSummary | null>(null);
  const [saveState, setSaveState] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => { if (messages.length) scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }); }, [messages, run, error]);
  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    const starter = window.sessionStorage.getItem("chiro.starter-prompt");
    if (starter) { setInput(starter); window.sessionStorage.removeItem("chiro.starter-prompt"); }
    const starterOptions = window.sessionStorage.getItem("chiro.starter-options");
    if (starterOptions) {
      window.sessionStorage.removeItem("chiro.starter-options");
      try {
        const parsed = JSON.parse(starterOptions) as { provider_policy?: ProviderPolicy; execution_strategy?: ExecutionStrategy };
        if (parsed.provider_policy) setProviderPolicy(parsed.provider_policy);
        if (parsed.execution_strategy) setStrategy(parsed.execution_strategy);
      } catch { /* ignore malformed saved options */ }
    }
    const reset = () => { abortRef.current?.abort(); setInput(""); setMessages([]); setEvents([]); setError(""); setErrorHint(undefined); setRun(null); setSaveState(""); };
    window.addEventListener("chiro:new-task", reset);
    return () => window.removeEventListener("chiro:new-task", reset);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadModelsStatus(demoMode, controller.signal)
      .then((status) => {
        const cfg: JsonRecord = { allow_cloud: status.allowCloud, allow_ollama: status.allowOllama, parallel_enabled: status.parallelEnabled, ollama_reachable: status.ollamaReachable, llm_mode: status.llmMode, local_network_tools: status.localNetworkTools };
        setServerConfig(cfg);
        setProviderPolicy((current) => usablePolicy(current, status));
      })
      .catch((cause) => {
        if (controller.signal.aborted || (cause instanceof DOMException && cause.name === "AbortError")) return;
        setError(cause instanceof Error ? cause.message : "Could not read the backend status."); setErrorHint(hintOf(cause));
      });
    return () => controller.abort();
  }, [demoMode]);

  const isPolicyDisallowed = Boolean(
    (serverConfig?.allow_cloud === false && (providerPolicy === "cloud" || providerPolicy === "hybrid")) ||
    (serverConfig?.allow_ollama === false && (providerPolicy === "local_only" || providerPolicy === "hybrid"))
  );

  const submit = async (event?: FormEvent, retryPrompt?: string) => {
    event?.preventDefault();
    const prompt = (retryPrompt ?? input).trim();
    if (!prompt || running) return;
    setLastPrompt(prompt);
    if (isPolicyDisallowed) {
      if (serverConfig?.allow_cloud === false) {
        setError("Cloud access is disabled by server configuration (CHIRO_LLM_MODE is Ollama-only). Cloud-only and Hybrid policies are unavailable.");
      } else {
        setError("Local inference is disabled by server configuration (CHIRO_LLM_MODE is Cloud-only). Local-only and Hybrid policies are unavailable.");
      }
      return;
    }
    const targetProjectId = currentProjectId;
    setInput(""); setError(""); setErrorHint(undefined); setRun(null); setSaveState(""); setEvents([]); setRunning(true);
    const userId = `user-${Date.now()}`; const assistantId = `assistant-${Date.now()}`;
    setMessages((current) => [...current, { id: userId, role: "user", content: prompt }, { id: assistantId, role: "assistant", content: "" }]);
    const controller = new AbortController(); abortRef.current = controller;
    try {
      await executeQuery(
        prompt,
        (next) => {
          setEvents((current) => [...current, next]);
          if (next.node === "error") {
            setError(asText(next.data.message ?? next.data.detail, "The query stream reported an error."));
            const info = asRecord(next.data.error_info);
            setErrorHint(typeof info.hint === "string" ? info.hint : undefined);
            setMessages((current) => current.map((message) => message.id === assistantId ? { ...message, content: "This run ended with an error. Review the error details before trying again.", failed: true } : message));
            return;
          }
          if (next.node === "done") {
            const finished = parseRun(next.data.run);
            if (finished) { setRun(finished); setLastRun(finished, prompt); }
          }
          if (next.node === "done") {
            // Quality notes live in the result card; only a run with no usable outcome turns the message red.
            const finished = parseRun(next.data.run);
            if (finished && runStatus(finished).key === "failed") setMessages((current) => current.map((message) => message.id === assistantId ? { ...message, failed: true } : message));
          }
          const response = eventText(next);
          if (response) setMessages((current) => current.map((message) => message.id === assistantId ? { ...message, content: response, demo: demoMode } : message));
        },
        controller.signal,
        demoMode,
        {
          execution_mode: "chat",
          provider_policy: providerPolicy,
          execution_strategy: strategy,
          project_id: targetProjectId,
        },
      );
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") {
        setMessages((current) => current.map((message) => message.id === assistantId ? { ...message, content: "Run cancelled." } : message));
      } else {
        const detail = cause instanceof Error ? cause.message : "Could not complete the query.";
        setError(detail);
        setErrorHint(hintOf(cause));
        setMessages((current) => current.map((message) => message.id === assistantId ? { ...message, content: message.content || "This run stopped before a response was assembled. Review the error details before trying again.", failed: true } : message));
      }
    } finally { setRunning(false); abortRef.current = null; }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); }
  };

  const policyHint = serverConfig?.allow_cloud === false
    ? "Cloud access is disabled by the server (Ollama-only mode)."
    : serverConfig?.allow_ollama === false
      ? "Local inference is disabled by the server (Cloud-only mode)."
      : serverConfig?.ollama_reachable === false && providerPolicy !== "cloud"
        ? "Ollama is not reachable. Start it (ollama serve) or choose Cloud only."
        : providerPolicy === "cloud" ? "Cloud only: nothing runs locally."
          : providerPolicy === "local_only" ? "Local only: runs on your Ollama models."
            : "Hybrid: local and cloud models are candidates.";
  const starters = [
    { icon: <GitBranch size={18} />, tone: "lavender", title: "Debug a pipeline run", hint: "Trace failures and retries", prompt: "Trace why a task failed verification and suggest the next debugging steps." },
    { icon: <Boxes size={18} />, tone: "mint", title: "Compare model routes", hint: "Match capabilities to a task", prompt: "Compare the registered models for a multi-step coding task and explain the best routing choice." },
    { icon: <FileText size={18} />, tone: "peach", title: "Build a research brief", hint: "Plan, research, synthesize", prompt: "Create a concise research brief with sources and a clear recommendation." },
  ];

  return <>
    <DemoBanner />
    <div className="chat-shell">
      <div className="chat-scroll" ref={scrollRef}>
        {messages.length === 0 ? <div className="chat-welcome">
          <div className="welcome-orbit"><Sparkles size={22} /></div>
          <h1>What should we work through?</h1>
          <p>Give Chiro a task. It plans the work, picks the right models and returns one clear answer.</p>
          <div className="suggestion-grid">
            {starters.map((s) => <button key={s.title} onClick={() => setInput(s.prompt)}><span className={`suggestion-icon ${s.tone}`}>{s.icon}</span><span><strong>{s.title}</strong><small>{s.hint}</small></span></button>)}
          </div>
          <details className="starter-more">
            <summary>More examples <ChevronDown size={16} /></summary>
            <StarterPrompts onPick={setInput} policy={providerPolicy} localNetworkTools={serverConfig?.local_network_tools === true} />
          </details>
        </div> : <div className="message-list">
          {messages.map((message) => <div className={`message-row ${message.role}`} key={message.id}>
            <div className={`message-avatar ${message.role === "assistant" ? "chiro-avatar" : "user-avatar"}`}>{message.role === "assistant" ? <img src="/chiro-mark.svg" alt="" /> : "Y"}</div>
            <div className="message-body"><div className="message-meta"><strong>{message.role === "assistant" ? "Chiro" : "You"}</strong>{message.role === "assistant" && (message.failed ? <span className="sample-tag failed-tag">Run failed</span> : message.demo ? <DemoDataBadge /> : null)}</div>
              {message.content ? <div className={`assistant-copy ${message.failed ? "assistant-copy-error" : ""}`}>{message.role === "assistant" && !message.failed ? <FormattedText text={message.content} /> : message.content}</div> : message.role === "assistant" ? <div className="thinking-row" role="status"><span /><span /><span /> {liveProgress(events)}</div> : null}
            </div>
          </div>)}
          {running && events.length > 0 && <details className="exec-details live-details">
            <summary><span>Execution details (live)</span><ChevronDown size={16} /></summary>
            <div className="exec-details-body"><RunInspector events={events} active={running} demoMode={demoMode} /></div>
          </details>}
          {run && !running && <RunResultCard run={run}>
            <button className="secondary-button" disabled={!run.finalResponse || saveState === "saving"} onClick={() => {
              setSaveState("saving");
              void createWorkspaceItem("creations", { title: (messages.find((m) => m.role === "user")?.content ?? "Chiro result").slice(0, 80), content: run.finalResponse ?? "", projectId: run.projectId, metadata: { execution_id: run.executionId, models: run.tasks.map((t) => t.model) } })
                .then(() => setSaveState("saved")).catch((cause) => setSaveState(cause instanceof Error ? `Could not save: ${cause.message}` : "Could not save"));
            }}><Bookmark size={14} /> Save as creation</button>
            {saveState && <small className="subtle-note">{saveState === "saving" ? "Saving…" : saveState === "saved" ? "Saved to Creations" : saveState}</small>}
          </RunResultCard>}
          {error && <ErrorDetail error={new ApiError(error, { hint: errorHint })} onRetry={lastPrompt && !running ? () => void submit(undefined, lastPrompt) : undefined} />}
        </div>}
        {messages.length === 0 && error && <div className="chat-welcome-error"><ErrorDetail error={new ApiError(error, { hint: errorHint })} /></div>}
      </div>
      <div className="chat-dock">
        <form className="composer" onSubmit={(event) => void submit(event)}>
          <textarea value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={handleKeyDown} placeholder="Ask Chiro to research, reason, or build…" rows={2} disabled={running} aria-label="Message Chiro" />
          <div className="composer-bar">
            <div className="composer-options">
              <div className="policy-control" title="Active project">
                <span className="policy-label"><FolderKanban size={14} /> Project</span>
                <select id="chat-project-select" className="policy-select" value={currentProjectId} onChange={(event) => setCurrentProjectId(event.target.value)} disabled={running} aria-label="Active Project">
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === "default" ? " (Default)" : ` (${p.id})`}</option>)}
                </select>
              </div>
              <ExecutionControls
                idPrefix="chat"
                policy={providerPolicy}
                onPolicy={setProviderPolicy}
                strategy={strategy}
                onStrategy={setStrategy}
                disabled={running}
                availability={serverConfig ? { allowOllama: serverConfig.allow_ollama !== false, allowCloud: serverConfig.allow_cloud !== false, parallelEnabled: serverConfig.parallel_enabled !== false } : null}
              />
            </div>
            <div className="composer-actions">
              {running ? <button type="button" className="stop-button" onClick={() => abortRef.current?.abort()}><StopCircle size={16} /> Stop</button> : <button type="submit" className="send-button" disabled={!input.trim() || isPolicyDisallowed} aria-label="Send to Chiro"><span>Run task</span><ArrowUp size={16} /></button>}
            </div>
          </div>
        </form>
        <p className="composer-hint"><ShieldCheck size={14} /> {policyHint} <span>Enter to send · Shift+Enter for a new line{demoMode ? " · DEMO DATA" : ""}</span></p>
      </div>
    </div>
  </>;
}

function RunInspector({ events, active, demoMode }: { events: StreamEvent[]; active: boolean; demoMode: boolean }) {
  const latestByStage = useMemo(() => {
    const map = new Map<string, StreamEvent>();
    for (const event of events) map.set(event.node, event);
    return map;
  }, [events]);
  const current = [...events].reverse().find((event) => stageNames.includes(event.node as StageName));
  return <aside className="inspector-column">
    <div className="inspector-head"><div><span className="eyebrow">RUN INSPECTOR</span><h3>How it works</h3></div><button className="icon-button" title="Inspector options" aria-label="Inspector options"><MoreHorizontal size={18} /></button></div>
    <div className="inspector-status"><span className={`status-orb ${active ? "is-active" : events.length ? "is-done" : ""}`}><Activity size={14} /></span><span><strong>{active ? "Run in progress" : events.length ? "Latest run" : "Ready for a run"}</strong><small>{current ? `Current stage · ${current.node}` : "Stage activity will appear here"}</small></span></div>
    {demoMode && events.length > 0 && <div className="inspector-demo-note"><Sparkles size={13} /> Simulated preview events</div>}
    {events.length ? <>
      <div className="inspector-section"><div className="section-title">PIPELINE STAGES <span>{stageNames.filter((stage) => latestByStage.has(stage)).length}/6</span></div>
        <div className="inspector-stage-list">{stageNames.map((stage, index) => {
          const item = latestByStage.get(stage); const failed = Boolean(item && stageFailed(item)); const completed = Boolean(item) && (!active || stage !== current?.node) && !failed; const isCurrent = active && stage === current?.node;
          return <div className={`inspector-stage ${isCurrent ? "current" : completed ? "complete" : failed ? "failed" : ""}`} key={stage}>
            <div className="stage-marker">{failed ? <CircleX size={12} /> : completed ? <Check size={11} /> : isCurrent ? <LoaderCircle size={12} className="spin" /> : <span>{index + 1}</span>}</div>
            <div className="stage-copy"><strong>{stage}</strong><small>{item ? failed ? "Quality gate failed" : summarizeStage(item) : "Waiting"}</small></div>
            {item && <span className="stage-check">{failed ? <CircleX size={14} /> : completed ? <CheckCircle2 size={14} /> : <Activity size={14} />}</span>}
          </div>;
        })}</div>
      </div>
      {events.some((event) => event.node === "task") && <div className="inspector-section"><div className="section-title">SUBTASKS <span>{events.filter((event) => event.node === "task").length}</span></div>{events.filter((event) => event.node === "task").map((event, index) => { const task = asRecord(asRecord(event.data).task); return <div className="route-card" key={`${asText(task.id, "t")}-${index}`}><span className="route-icon"><Cpu size={15} /></span><span><strong>{asText(task.id, "task")} · {asText(task.model, "no model")}</strong><small>{typeof task.latency_ms === "number" ? `${Math.round(task.latency_ms)} ms` : "—"} · {asText(task.status, "")}</small></span></div>; })}</div>}
      <div className="inspector-section model-insight"><div className="section-title">ROUTING</div>{routingSummary(events) ? <div className="route-card"><span className="route-icon"><Cpu size={15} /></span><span><strong>{routingSummary(events)}</strong><small>Selected by Chiro router</small></span></div> : <div className="subtle-note">Model assignment appears when the router event arrives.</div>}</div>
      <details className="inspector-raw"><summary><span>Event payloads</span><ChevronDown size={14} /></summary><div className="json-stack">{events.map((event, index) => <details key={`${event.node}-${index}`}><summary><span className="json-dot" />{event.node}<ChevronDown size={12} /></summary><pre>{JSON.stringify(event.data, null, 2)}</pre></details>)}</div></details>
    </> : <div className="inspector-empty"><div className="inspector-empty-icon"><Layers3 size={19} /></div><strong>Transparent by design</strong><p>Start a task to see model routing, stage output, verification, and available run metadata.</p><div className="inspector-mini-flow"><span>Plan</span><ArrowRight size={12} /><span>Route</span><ArrowRight size={12} /><span>Verify</span></div></div>}
    <div className="inspector-footer"><span className="secure-indicator"><ShieldCheck size={13} /> Secrets stay server-side</span><span>CHIRO / FLOW</span></div>
  </aside>;
}

function summarizeStage(event: StreamEvent) {
  if (event.node === "router") return routingSummary([event]) ?? "Models assigned";
  if (event.node === "planner") return `${asArray(event.data.subtasks).length || "Task"} planned`;
  if (event.node === "verifier" || event.node === "critic" || event.node === "validator") return (event.data.passed === false || event.data.validation_passed === false) ? "Needs retry" : "Quality check received";
  if (event.node === "assembler") return "Final response ready";
  if (event.node === "executor") return "Subtask output received";
  return "Event received";
}

function stageFailed(event: StreamEvent) {
  const status = asText(event.data.status, "").toLowerCase();
  return event.data.passed === false || event.data.validation_passed === false || status === "failed" || status === "error" || event.data.error !== undefined;
}

function retryCountForStage(events: StreamEvent[], stage: StageName) {
  const stageEvents = events.filter((event) => event.node === stage);
  const explicit = Math.max(0, ...stageEvents.map((event) => asNumber(event.data.retry_count ?? event.data.retryCount ?? event.data.retries) ?? 0));
  if (stage !== "executor") return explicit;
  let failedGate = false;
  let inferred = 0;
  for (const event of events) {
    if ((event.node === "critic" || event.node === "verifier") && stageFailed(event)) failedGate = true;
    if (event.node === "executor" && failedGate) { inferred += 1; failedGate = false; }
  }
  return Math.max(explicit, inferred);
}

function routingSummary(events: StreamEvent[]) {
  const router = [...events].reverse().find((event) => event.node === "router");
  if (!router) return "";
  const assignments = asArray(router.data.model_assignments).map(asRecord);
  const model = assignments[0]?.model ?? assignments[0]?.model_id;
  if (typeof model === "string") return model;
  const fallback = router.data.selected_model ?? router.data.model;
  return typeof fallback === "string" ? fallback : "Routing complete";
}

function PipelinePage() {
  const { demoMode, health } = useBackend();
  const [query, setQuery] = useState("");
  const [events, setEvents] = useState<StreamEvent[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [errorHint, setErrorHint] = useState<string | undefined>(undefined);
  const [elapsed, setElapsed] = useState(0);
  const { currentProjectId } = useProject();
  const [policy, setPolicy] = useState<ProviderPolicy>("hybrid");
  const [strategy, setStrategy] = useState<ExecutionStrategy>("sequential");
  const [modeStatus, setModeStatus] = useState<ModelsStatus | null>(null);
  const stored = useLastRun();
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    const controller = new AbortController();
    void loadModelsStatus(demoMode, controller.signal).then((next) => {
      setModeStatus(next);
      setPolicy((current) => usablePolicy(current, next));
    }).catch((cause: unknown) => { if (cause instanceof DOMException && cause.name === "AbortError") return; setError(cause instanceof Error ? cause.message : "Could not read the backend status."); setErrorHint(hintOf(cause)); });
    return () => controller.abort();
  }, [demoMode]);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setElapsed((time) => time + 1), 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  const run = async (event: FormEvent) => {
    event.preventDefault();
    if (!query.trim() || running) return;
    setEvents([]); setError(""); setErrorHint(undefined); setElapsed(0); setRunning(true);
    const controller = new AbortController(); abortRef.current = controller;
    const prompt = query.trim();
    try {
      await executeQuery(prompt, (next) => {
        setEvents((current) => [...current, next]);
        if (next.node === "error") {
          setError(asText(next.data.message, "Pipeline returned an error."));
          const info = asRecord(next.data.error_info);
          setErrorHint(typeof info.hint === "string" ? info.hint : undefined);
        }
        if (next.node === "done") {
          const finished = parseRun(next.data.run);
          if (finished) setLastRun(finished, prompt);
        }
      }, controller.signal, demoMode, { execution_mode: "chat", provider_policy: policy, execution_strategy: strategy, project_id: currentProjectId });
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === "AbortError")) { setError(cause instanceof Error ? cause.message : "Pipeline run failed."); setErrorHint(hintOf(cause)); }
    } finally { setRunning(false); abortRef.current = null; }
  };

  const eventByStage = new Map(events.map((event) => [event.node, event]));
  const activeNode = [...events].reverse().find((event) => stageNames.includes(event.node as StageName))?.node;
  const assembler = eventByStage.get("assembler");
  const response = assembler ? eventText(assembler) : undefined;
  return <div className="page-stack">
    <DemoBanner />
    <PageHeading eyebrow="EXECUTION TRACE" title="Pipeline" subtitle="Follow each orchestration stage as Chiro plans, routes, executes, and verifies a task." right={<span className={`live-badge ${running ? "is-running" : demoMode ? "is-preview" : health.connected ? "is-ready" : "is-offline"}`}><span />{running ? (demoMode ? "PREVIEW RUN" : "LIVE TRACE") : demoMode ? "PREVIEW TRACE" : health.connected ? "FASTAPI READY" : "API OFFLINE"}</span>} />
    <form className="pipeline-runner" onSubmit={(event) => void run(event)}>
      <div className="runner-input-icon"><Command size={17} /></div>
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Enter a task to trace through the pipeline…" disabled={running} aria-label="Pipeline query" />
      {running ? <button type="button" className="stop-button" onClick={() => abortRef.current?.abort()}><Square size={14} fill="currentColor" /> Stop</button> : <button className="primary-button" type="submit" disabled={!query.trim()}><Play size={14} fill="currentColor" /> Run pipeline</button>}
    </form>
    <div className="composer-tools pipeline-controls"><ExecutionControls policy={policy} onPolicy={setPolicy} strategy={strategy} onStrategy={setStrategy} disabled={running} availability={modeStatus ? { allowOllama: modeStatus.allowOllama, allowCloud: modeStatus.allowCloud, parallelEnabled: modeStatus.parallelEnabled } : null} /></div>
    <div className="trace-meta"><span><Activity size={14} />{running ? "Execution in progress" : events.length ? "Run trace" : "Ready to trace"}</span><span><Clock3 size={14} />{elapsed > 0 ? `${elapsed}s elapsed` : "Timing appears during a run"}</span><span className={demoMode || !health.connected ? "text-amber" : ""}>{demoMode ? <><Sparkles size={13} /> Preview simulation</> : health.connected ? <><Radio size={13} /> {running ? "FastAPI stream" : "FastAPI ready · idle"}</> : <><Circle size={12} /> FastAPI offline</>}</span></div>
    {error && <ErrorDetail error={new ApiError(error, { hint: errorHint })} />}
    <div className="pipeline-canvas"><div className="pipeline-rail" />{stageNames.map((stage, index) => {
      const item = eventByStage.get(stage); const stageEvents = events.filter((event) => event.node === stage); const retries = retryCountForStage(events, stage); const active = running && activeNode === stage; const done = Boolean(item) && !active;
      const failed = Boolean(item && stageFailed(item));
      return <div className={`pipeline-stage-card ${active ? "active" : ""} ${done ? "complete" : ""} ${failed ? "failed" : ""}`} key={stage}>
        <div className="pipeline-stage-top"><div className={`pipeline-stage-icon ${active ? "" : done ? "done" : ""}`}>{done && !failed ? <Check size={16} /> : active ? <LoaderCircle size={16} className="spin" /> : <StageIcon stage={stage} />}</div><span className={`stage-status ${done ? (failed ? "failed" : "complete") : active ? "active" : "waiting"}`}>{failed ? "Needs review" : done ? "Completed" : active ? "Running" : "Waiting"}</span></div>
        <div className="pipeline-stage-label"><span>0{index + 1}</span><h3>{stage}</h3></div>
        <p>{item ? summarizeStage(item) : stageDescriptions[stage]}</p>
        {item && <div className="stage-data-preview">{stagePreview(item)}</div>}
        {retries > 0 && <span className="retry-badge">↻ retried {retries}x</span>}
        {item && <details className="stage-details"><summary>View details · {stageEvents.length} event{stageEvents.length === 1 ? "" : "s"} <ChevronDown size={13} /></summary><div className="stage-event-stack">{stageEvents.map((stageEvent, attempt) => <div className="stage-event-item" key={`${stageEvent.node}-${stageEvent.receivedAt}-${attempt}`}><strong>{stageEvents.length > 1 ? `Event ${attempt + 1}` : "Latest payload"}</strong><pre>{JSON.stringify(stageEvent.data, null, 2)}</pre></div>)}</div></details>}
        <div className="stage-card-footer">{item ? <span><CheckCircle2 size={13} /> Event received</span> : <span><Circle size={12} /> Awaiting event</span>}</div>
      </div>;
    })}</div>
    {response && <section className="pipeline-response"><div className="response-title"><Sparkles size={17} /><div><strong>Assembler output</strong><small>Final response from the run</small></div><span className="sample-tag">{demoMode ? "Preview simulation" : "Completed"}</span></div><p>{response}</p></section>}
    {running && events.some((event) => event.node === "task") && <section className="pipeline-live-tasks"><div className="section-title">SUBTASKS FINISHED SO FAR <span>{events.filter((event) => event.node === "task").length}</span></div><div className="run-task-list">{events.filter((event) => event.node === "task").map((event, index) => { const task = asRecord(asRecord(event.data).task); return <div className="run-task" key={`${asText(task.id, "t")}-${index}`}><span className="run-task-main"><div className="run-task-title"><strong>{asText(task.id, "task")}</strong><span>{asText(task.description, "")}</span></div><div className="run-task-meta"><span>{asText(task.model, "no model")}{typeof task.provider === "string" ? ` · ${task.provider}` : ""}</span><span>{typeof task.latency_ms === "number" ? `${Math.round(task.latency_ms)} ms` : "—"}</span><span>{asText(task.status, "")}</span></div></span></div>; })}</div></section>}
    {stored ? <section className="pipeline-lastrun">
      <div className="section-title">LAST RUN · {stored.run.executionId} <span>{new Date(stored.savedAt).toLocaleTimeString()}</span></div>
      <p className="subtle-note">Query: {stored.query}</p>
      <RunSummaryBar run={stored.run} />
      <h3 className="lastrun-h">Execution order</h3>
      <RunWaves run={stored.run} />
      <h3 className="lastrun-h">Subtasks, models and dependencies</h3>
      <RunTasks run={stored.run} />
      <h3 className="lastrun-h">Aggregation, reflection and validation</h3>
      <div className="run-summary-bar">
        <span className="run-chip">aggregated {stored.run.tasks.filter((task) => task.status.toUpperCase() === "SUCCESS").length}/{stored.run.tasks.length} task outputs</span>
        <span className="run-chip">reflection cycles: {stored.run.reflectionCycles ?? "n/a (sequential critic per subtask)"}</span>
        <span className={`run-chip ${stored.run.validationPassed ? "chip-ok" : stored.run.validationPassed === false && !qualityInconclusive(stored.run) ? "chip-bad" : ""}`}>validation: {qualityInconclusive(stored.run) ? "inconclusive" : stored.run.validationPassed === null || stored.run.validationPassed === undefined ? "n/a" : stored.run.validationPassed ? "passed" : "failed"}</span>
      </div>
      {stored.run.validation && asArray(stored.run.validation.errors).length > 0 && <ErrorBanner message={`Validation: ${asArray(stored.run.validation.errors).map(String).join("; ")}`} />}
      {stored.run.errors.length > 0 && <ErrorBanner message={`${stored.run.errors.length} task error${stored.run.errors.length === 1 ? "" : "s"}: ${stored.run.errors.map((item) => `${item.task_id ?? "?"} → ${item.code}`).join(", ")}`} />}
    </section> : !events.length && <div className="pipeline-empty"><GitBranch size={18} /><span>Submit a query to see real-time stage events, models, retries and the full execution summary.</span></div>}
  </div>;
}

const stageDescriptions: Record<StageName, string> = {
  planner: "Breaks the request into dependent subtasks.",
  router: "Matches each subtask to a capable model.",
  executor: "Runs subtasks with the selected agents.",
  critic: "Reviews outputs against quality criteria.",
  verifier: "Checks confidence and completion gates.",
  assembler: "Combines approved work into a response.",
};

function StageIcon({ stage }: { stage: string }) {
  const iconProps = { size: 16, strokeWidth: 1.8 };
  if (stage === "planner") return <Sparkles {...iconProps} />;
  if (stage === "router") return <GitBranch {...iconProps} />;
  if (stage === "executor") return <Zap {...iconProps} />;
  if (stage === "critic") return <Search {...iconProps} />;
  if (stage === "verifier") return <ShieldCheck {...iconProps} />;
  return <Layers3 {...iconProps} />;
}

function stagePreview(event: StreamEvent) {
  if (event.node === "router") return routingSummary([event]) || "Model assignment received";
  if (event.node === "planner") return `${asArray(event.data.subtasks).length || "Task"} subtask plan`;
  if (event.node === "assembler") return "Final response assembled";
  if (event.node === "critic" || event.node === "verifier") return event.data.passed === false ? "Quality gate not passed" : "Quality gate response received";
  return "Execution event received";
}

function modelStatusLabel(model: ModelRecord): string {
  if (model.available === false) {
    const labels: Record<string, string> = { key_not_set: "Key not set", not_installed: "Not installed", ollama_unreachable: "Ollama down", cloud_disabled_by_mode: "Cloud disabled", local_disabled_by_mode: "Local disabled" };
    return labels[model.unavailableReason ?? ""] ?? "Unavailable";
  }
  if (model.isApi) return model.keyStatus === "set" ? "Cloud · key set" : "Cloud API";
  return model.loaded ? "Loaded" : model.installed ? "Installed" : "Idle";
}

function ModelsPage() {
  const { demoMode } = useBackend();
  const [models, setModels] = useState<ModelRecord[]>([]);
  const [status, setStatus] = useState<ModelsStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError("");
    void loadModelsStatus(demoMode, controller.signal).then((next) => { setStatus(next); setModels(next.models); }).catch((cause: unknown) => cause instanceof DOMException && cause.name === "AbortError" ? undefined : setError(cause instanceof Error ? cause.message : "Could not load models.")).finally(() => setLoading(false));
    return () => controller.abort();
  }, [demoMode, reload]);
  const visibleModels = models.filter((model) => {
    const matchesSearch = `${model.id} ${model.provider} ${model.role}`.toLowerCase().includes(search.toLowerCase());
    const matchesFilter = filter === "all" || (filter === "local" && !model.isApi) || (filter === "api" && model.isApi) || (filter === "loaded" && model.loaded);
    return matchesSearch && matchesFilter;
  });
  const loadedCount = models.filter((model) => model.loaded).length;
  const apiCount = models.filter((model) => model.isApi).length;
  return <div className="page-stack">
    <DemoBanner />
    <PageHeading eyebrow="MODEL REGISTRY" title="Models" subtitle="See which models Chiro can route to, what they’re good at, and whether they’re available." right={<button className="secondary-button" onClick={() => setReload((value) => value + 1)}><RefreshCw size={14} /> Refresh</button>} />
    <div className="metric-strip three-metrics"><MetricTile label="Registered models" value={loading ? "—" : String(models.length).padStart(2, "0")} icon={<Boxes size={17} />} /><MetricTile label="Currently loaded" value={loading ? "—" : String(loadedCount).padStart(2, "0")} icon={<Cpu size={17} />} accent="green" /><MetricTile label="Cloud providers" value={loading ? "—" : String(apiCount).padStart(2, "0")} icon={<Radio size={17} />} accent="violet" /></div>
    <div className="section-toolbar"><div><h2>Model inventory</h2><p>{demoMode ? "Example registry · not live backend data" : "Live model registry from FastAPI"}</p></div><div className="table-controls"><label className="search-input"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search models" /></label><select value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Filter models"><option value="all">All models</option><option value="local">Local</option><option value="api">Cloud API</option><option value="loaded">Loaded</option></select></div></div>
    {error && <ErrorBanner message={error} onRetry={() => setReload((value) => value + 1)} />}
    {status && !loading && <div className="models-status">
      <div className="run-summary-bar">
        <span className="run-chip">mode <strong>{status.llmMode}</strong></span>
        <span className={`run-chip ${status.ollamaReachable === false ? "chip-bad" : status.ollamaReachable ? "chip-ok" : ""}`}>Ollama {status.ollamaReachable === null ? "not used in this mode" : status.ollamaReachable ? `reachable · ${status.installedOllama.length} installed` : "NOT reachable — run `ollama serve`"}</span>
        <span className="run-chip">cloud {status.allowCloud ? "allowed" : "disabled"}</span>
        <span className="run-chip">parallel {status.parallelEnabled ? "enabled" : "disabled"}</span>
        <span className="run-chip">auth {status.authEnabled ? "on" : "off"}</span>
      </div>
      {status.providers.length > 0 && <div className="provider-grid">{status.providers.map((provider) => <div className="provider-card" key={provider.id}>
        <strong>{provider.id}</strong>
        <small>{provider.kind === "local" ? (provider.reachable === null ? "not probed" : provider.reachable ? "reachable" : "unreachable") : `key ${provider.keyStatus}${provider.keyEnv ? ` · ${provider.keyEnv}` : ""}`}</small>
        <div className={provider.available ? "status-ok" : "status-bad"}>{provider.available ? "available" : "unavailable"} · {provider.modelIds.length} model{provider.modelIds.length === 1 ? "" : "s"}</div>
      </div>)}</div>}
      {status.missingLocal.length > 0 && <div className="settings-note"><AlertCircle size={17} /><span><strong>{status.missingLocal.length} registered local model{status.missingLocal.length === 1 ? " is" : "s are"} not pulled.</strong> {status.missingLocal.map((model) => <code className="pull-command" key={model.id}>{model.pullCommand}</code>)}</span></div>}
    </div>}
    {loading ? <div className="loading-panel"><LoaderCircle className="spin" size={20} /> Loading model registry…</div> : !visibleModels.length ? <EmptyState icon={<Boxes size={21} />} title="No models found" body={models.length ? "Try another search or filter." : "The backend did not return a model registry."} /> : <div className="model-list">{visibleModels.map((model) => <article className={`model-card ${expanded === model.id ? "expanded" : ""}`} key={model.id}>
      <button className="model-card-main" onClick={() => setExpanded(expanded === model.id ? null : model.id)} aria-expanded={expanded === model.id}>
        <span className={`model-logo ${model.isApi ? "cloud" : "local"}`}>{model.isApi ? <Radio size={18} /> : <Cpu size={18} />}</span>
        <span className="model-ident"><strong>{model.id}</strong><small>{model.provider} <span className="dot-separator">·</span> {model.role} model</small></span>
        <span className={`availability ${model.available !== false && model.loaded ? "loaded" : "idle"}`}><span />{modelStatusLabel(model)}</span>
        <span className="model-stat"><small>Context</small><strong>{model.contextLength ? `${(model.contextLength / 1000).toFixed(model.contextLength >= 10000 ? 0 : 1)}k` : "—"}</strong></span>
        <span className="model-stat"><small>Latency</small><strong>{model.avgLatencyMs ? `${model.avgLatencyMs} ms` : "—"}</strong></span>
        <span className="model-expand">{expanded === model.id ? <ChevronDown size={17} /> : <ChevronRight size={17} />}</span>
      </button>
      {expanded === model.id && <div className="model-expanded-content">
        <div className="model-detail-grid"><div className="model-detail"><small>Runtime</small><strong>{model.backend}</strong></div><div className="model-detail"><small>Role hint</small><strong>{model.role}</strong></div><div className="model-detail"><small>Cost / 1k tokens</small><strong>{model.costPer1k === undefined ? "—" : `$${model.costPer1k.toFixed(4)}`}</strong></div><div className="model-detail"><small>VRAM estimate</small><strong>{model.vramGb === undefined ? "—" : `${model.vramGb} GB`}</strong></div><div className="model-detail"><small>Routing status</small><strong>{model.routingExcluded ? "Temporarily excluded" : "Eligible"}</strong></div>{model.pullCommand && model.installed === false && <div className="model-detail"><small>Install</small><code className="pull-command">{model.pullCommand}</code></div>}{model.keyStatus && model.keyStatus !== "n/a" && <div className="model-detail"><small>API key</small><strong>{model.keyStatus}</strong></div>}</div>
        <div className="capability-head"><strong>Capability profile</strong><span>Scores returned by the registry</span></div>
        {Object.keys(model.capabilities).length ? <div className="capability-grid">{Object.entries(model.capabilities).map(([name, score]) => <div className="capability-row" key={name}><span>{name.replaceAll("_", " ")}</span><div className="capability-track"><i style={{ width: `${Math.max(0, Math.min(100, score * 100))}%` }} /></div><strong>{score.toFixed(2)}</strong></div>)}</div> : <div className="subtle-note">No capability scores were returned for this model.</div>}
      </div>}
    </article>)}</div>}
  </div>;
}

function MemoryPage() {
  const { demoMode } = useBackend();
  const isAdmin = useAuth().user?.role === "admin"; // global stats are admin-only: do not even request them for other roles
  const { currentProjectId, setCurrentProjectId, projects } = useProject();
  const [stats, setStats] = useState<JsonRecord>({});
  const [statsRestricted, setStatsRestricted] = useState(false);
  const [memStatus, setMemStatus] = useState<MemoryStatusData | null>(null);
  const [history, setHistory] = useState<HistoryRecord[]>([]);
  const [limit, setLimit] = useState(20);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  // Semantic search state
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<MemorySearchResultItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [hasSearched, setHasSearched] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const warnings: string[] = [];
    let restricted = false;
    const soft = <T,>(label: string, fallback: T) => (cause: unknown): T => {
      if (cause instanceof DOMException && cause.name === "AbortError") return fallback;
      warnings.push(`${label}: ${cause instanceof Error ? cause.message : "request failed"}`);
      return fallback;
    };
    void Promise.all([
      (isAdmin ? loadMemoryStats(demoMode, controller.signal) : Promise.reject(new ApiError("Administrators only", { status: 403 }))).catch((cause: unknown) => {
        // Global memory statistics are admin-only by design: show a quiet "limited" state instead of an error.
        if (cause instanceof ApiError && cause.status === 403) { restricted = true; return {} as JsonRecord; }
        return soft<JsonRecord>("Memory stats", {})(cause);
      }),
      getMemoryStatus(currentProjectId, controller.signal).catch(soft<MemoryStatusData | null>("Memory status", null)),
      loadHistory(limit, demoMode, controller.signal, currentProjectId).catch(soft<HistoryRecord[]>("History", [])),
    ])
      .then(([nextStats, nextStatus, nextHistory]) => {
        setStats(nextStats);
        setStatsRestricted(restricted);
        setMemStatus(nextStatus);
        setHistory(nextHistory);
        if (warnings.length) setError(warnings.join(" · "));
      })
      .catch((cause) => cause instanceof DOMException && cause.name === "AbortError" ? undefined : setError(cause instanceof Error ? cause.message : "Could not load memory data."))
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [demoMode, limit, reload, currentProjectId, isAdmin]);

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q || searching) return;
    setSearching(true);
    setSearchError("");
    try {
      const results = await searchMemory(q, currentProjectId, 5);
      setSearchResults(results);
      setHasSearched(true);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : "Memory search failed.");
    } finally {
      setSearching(false);
    }
  };

  const recordCount = firstStat(stats, ["total_records", "records", "count"]);
  const passRate = firstStat(stats, ["pass_rate", "overall_pass_rate", "success_rate"]);
  const embedder = firstStat(stats, ["embedding_model", "embedder"]);
  const collection = firstStat(stats, ["collection", "collection_name"]);

  return (
    <div className="page-stack">
      <DemoBanner />
      <PageHeading
        eyebrow="PERSISTENT WORKSPACE MEMORY"
        title="Memory & Provenance"
        subtitle="Inspect ChromaDB vector embeddings, SQLite structured task history, and research source provenance."
        right={
          <button className="secondary-button" onClick={() => setReload((value) => value + 1)}>
            <RefreshCw size={14} /> Refresh
          </button>
        }
      />

      {memStatus && !memStatus.enabled && (
        <div className="error-banner" style={{ background: "#fff8f0", borderColor: "#f7d070", color: "#8a5300" }}>
          <AlertCircle size={16} />
          <span>
            <strong>Memory is disabled:</strong> <code>CHIRO_MEMORY_ENABLED=false</code> in backend settings. Runs will not be stored in long-term memory.
          </span>
        </div>
      )}

      {statsRestricted && (
        <div className="subtle-note" role="note">Global memory statistics are limited to administrators. Everything for your own project is shown below.</div>
      )}

      {/* Storage Readiness Status Grid */}
      <div className="memory-status-grid">
        <div className="memory-status-card">
          <div className="memory-status-header">
            <span className="memory-status-icon"><Database size={15} /></span>
            <strong>Structured Store</strong>
            <span className="storage-badge active">
              {memStatus?.structured_store_type ?? "sqlite"}
            </span>
          </div>
          <p className="memory-status-detail">
            ACID task executions, subtasks, and source references.
          </p>
        </div>

        <div className="memory-status-card">
          <div className="memory-status-header">
            <span className="memory-status-icon"><BrainCircuit size={15} /></span>
            <strong>Vector Memory</strong>
            <span className={`storage-badge ${memStatus?.chroma_status === "connected" ? "active" : "standby"}`}>
              {memStatus?.chroma_status ?? "ChromaDB"}
            </span>
          </div>
          <p className="memory-status-detail">
            {collection ? `Collection: ${asText(collection)}` : "ChromaDB embeddings"} · Model: {asText(embedder, "all-MiniLM-L6-v2")}
          </p>
        </div>

        <div className="memory-status-card">
          <div className="memory-status-header">
            <span className="memory-status-icon"><Layers3 size={15} /></span>
            <strong>PostgreSQL / pgvector</strong>
            <span className={`storage-badge ${memStatus?.postgres_status === "connected" ? "active" : "standby"}`}>
              {memStatus?.postgres_status === "connected" ? "connected" : "ready (unconfigured)"}
            </span>
          </div>
          <p className="memory-status-detail">
            pgvector: {memStatus?.pgvector_status ?? "disabled"} · Multi-tenant extension ready
          </p>
        </div>

        <div className="memory-status-card">
          <div className="memory-status-header">
            <span className="memory-status-icon"><FolderKanban size={15} /></span>
            <strong>Project Scope</strong>
            <span className="storage-badge active">
              {currentProjectId}
            </span>
          </div>
          <p className="memory-status-detail">
            Executions: {memStatus?.total_executions ?? displayValue(recordCount)} · Sources: {memStatus?.total_sources ?? 0}
          </p>
        </div>
      </div>

      {/* Semantic Memory Search */}
      <div className="memory-search-box">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", flexWrap: "wrap", gap: "8px" }}>
          <div>
            <h3 style={{ margin: 0, fontSize: "14px", fontWeight: 650, color: "var(--ink-strong)" }}>
              Semantic Memory Search
            </h3>
            <p style={{ margin: "2px 0 0", fontSize: "13px", color: "var(--ink-muted)" }}>
              Query prior task outcomes and learned reflections partitioned by project scope.
            </p>
          </div>
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <span style={{ fontSize: "13px", color: "var(--ink-muted)", display: "flex", alignItems: "center", gap: "4px" }}>
              <FolderKanban size={12} /> Project:
            </span>
            <select
              value={currentProjectId}
              onChange={(e) => setCurrentProjectId(e.target.value)}
              className="policy-select"
              style={{ fontSize: "13px", padding: "3px 8px" }}
              aria-label="Search project scope"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.id})
                </option>
              ))}
            </select>
          </div>
        </div>

        <form onSubmit={handleSearch} style={{ display: "flex", gap: "8px" }}>
          <div style={{ position: "relative", flex: 1 }}>
            <Search size={14} style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)", color: "var(--ink-muted)" }} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Search semantic memory in project '${currentProjectId}'...`}
              style={{
                width: "100%",
                padding: "8px 12px 8px 32px",
                borderRadius: "7px",
                border: "1px solid var(--border-subtle, #e2e8f0)",
                fontSize: "14px",
                background: "var(--surface-primary, #ffffff)",
              }}
              aria-label="Search semantic memory"
            />
          </div>
          <button
            type="submit"
            className="primary-button"
            disabled={!searchQuery.trim() || searching}
            style={{ padding: "8px 14px", fontSize: "14px" }}
          >
            {searching ? <LoaderCircle size={14} className="spin" /> : <Search size={14} />}
            <span>Search</span>
          </button>
        </form>

        {searchError && (
          <div style={{ marginTop: "8px", fontSize: "13px", color: "#b42318" }}>
            {searchError}
          </div>
        )}

        {hasSearched && (
          <div style={{ marginTop: "12px" }}>
            {searchResults.length === 0 ? (
              <p style={{ margin: 0, fontSize: "13px", color: "var(--ink-muted)" }}>
                No memory matches found in project <code>{currentProjectId}</code> for &ldquo;{searchQuery}&rdquo;.
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                <span style={{ fontSize: "13px", fontWeight: 600, color: "var(--ink-muted)" }}>
                  {searchResults.length} {searchResults.length === 1 ? "RESULT" : "RESULTS"} FOUND (PROJECT: {currentProjectId})
                </span>
                {searchResults.map((res) => (
                  <div
                    key={res.record_id}
                    style={{
                      padding: "10px 12px",
                      borderRadius: "7px",
                      border: "1px solid var(--border-subtle, #e2e8f0)",
                      background: "var(--surface-primary, #ffffff)",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                      <span style={{ fontWeight: 600, fontSize: "14px", color: "var(--ink-strong)" }}>
                        {res.description}
                      </span>
                      <div style={{ display: "flex", gap: "6px" }}>
                        <span className="similarity-badge">
                          {Math.round((res.score ?? 0) * 100)}% match
                        </span>
                        <span className="storage-badge active" style={{ fontSize: "12px" }}>
                          {res.model_used}
                        </span>
                      </div>
                    </div>
                    <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--ink-secondary)", lineHeight: 1.4 }}>
                      {res.content.slice(0, 300)}{res.content.length > 300 ? "…" : ""}
                    </p>
                    {res.sources && res.sources.length > 0 && (
                      <div style={{ marginTop: "6px", display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                        <span style={{ fontSize: "12px", color: "var(--ink-muted)" }}>Sources:</span>
                        {res.sources.map((s) => (
                          <a
                            key={s.id}
                            href={s.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ fontSize: "12px", color: "#1d63ed", display: "inline-flex", alignItems: "center", gap: "2px" }}
                          >
                            <ExternalLink size={10} /> {s.title || s.url}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Execution history */}
      <div className="section-toolbar history-toolbar">
        <div>
          <h2>Project Execution History</h2>
          <p>
            {demoMode
              ? "Sample runs · not connected to Chiro memory"
              : `Recent execution outcomes scoped to project '${currentProjectId}'`}
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
          <label className="records-select">
            Show{" "}
            <select value={limit} onChange={(event) => setLimit(Number(event.target.value))}>
              <option value={5}>5</option>
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>{" "}
            records <ChevronDown size={13} />
          </label>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => setReload((value) => value + 1)} />}

      {loading ? (
        <div className="loading-panel">
          <LoaderCircle className="spin" size={20} /> Loading memory records…
        </div>
      ) : !history.length ? (
        <EmptyState
          icon={<BrainCircuit size={22} />}
          title={`No history yet for project '${currentProjectId}'`}
          body="Run tasks in Chat or Computer mode within this project to build persistent execution history."
        />
      ) : (
        <div className="history-list">
          {history.map((item) => (
            <article className="history-card" key={item.id}>
              <button
                className="history-card-main"
                onClick={() => setExpanded(expanded === item.id ? null : item.id)}
                aria-expanded={expanded === item.id}
              >
                <span className={`history-result ${item.passed === true ? "passed" : item.passed === false ? "failed" : "unknown"}`}>
                  {item.passed === true ? <CheckCircle2 size={17} /> : item.passed === false ? <CircleX size={17} /> : <Circle size={16} />}
                </span>
                <span className="history-description">
                  <strong>{item.description}</strong>
                  <small>
                    {item.modelUsed}
                    {item.createdAt ? ` · ${item.createdAt}` : ""}
                    {item.raw.project_id ? ` · Project: ${String(item.raw.project_id)}` : ""}
                  </small>
                </span>
                <span className="history-confidence">
                  <small>CONFIDENCE</small>
                  <strong>{item.confidence === undefined ? "—" : `${Math.round(item.confidence * 100)}%`}</strong>
                </span>
                <span className={`history-status ${item.passed === true ? "passed" : item.passed === false ? "failed" : "unknown"}`}>
                  {item.passed === true ? "Passed" : item.passed === false ? "Failed" : "Unknown"}
                </span>
                {expanded === item.id ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
              </button>
              {expanded === item.id && (
                <div className="history-details">
                  <div><small>Record ID</small><strong>{item.id}</strong></div>
                  <div><small>Model used</small><strong>{item.modelUsed}</strong></div>
                  <div><small>Project ID</small><strong>{String(item.raw.project_id || currentProjectId)}</strong></div>
                  <div><small>Confidence</small><strong>{item.confidence === undefined ? "Not supplied" : item.confidence.toFixed(2)}</strong></div>
                  <details>
                    <summary>Raw record <ChevronDown size={12} /></summary>
                    <pre>{JSON.stringify(item.raw, null, 2)}</pre>
                  </details>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

function firstStat(record: JsonRecord, keys: string[]) {
  for (const key of keys) if (record[key] !== undefined && record[key] !== null) return record[key];
  return undefined;
}

function formatPercent(value: unknown) {
  const number = asNumber(value);
  if (number === undefined) return "—";
  return `${Math.round((number <= 1 ? number * 100 : number))}%`;
}

function SettingsPage() {
  const { demoMode } = useBackend();
  const [config, setConfig] = useState<JsonRecord>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError("");
    void loadConfig(demoMode, controller.signal).then(setConfig).catch((cause) => cause instanceof DOMException && cause.name === "AbortError" ? undefined : setError(cause instanceof Error ? cause.message : "Could not load configuration.")).finally(() => setLoading(false));
    return () => controller.abort();
  }, [demoMode, reload]);
  const environment = firstStat(config, ["environment_status", "env_status", "environment", "api_keys"]);
  const thresholds = firstStat(config, ["thresholds", "routing", "policies"]);
  const tools = firstStat(config, ["tools", "registered_tools"]);
  const registry = firstStat(config, ["model_registry", "models", "registry"]);
  const envEntries = Object.entries(asRecord(environment));
  return <div className="page-stack">
    <DemoBanner />
    <PageHeading eyebrow="SYSTEM CONTROL" title="Settings" subtitle="Inspect configuration, environment status, thresholds, tools, and the model registry." right={<button className="secondary-button" onClick={() => setReload((value) => value + 1)}><RefreshCw size={14} /> Refresh</button>} />
    {error && <ErrorBanner message={error} onRetry={() => setReload((value) => value + 1)} />}
    <div className="settings-note"><ShieldCheck size={17} /><span><strong>Secrets are protected.</strong> Key values are never rendered. The documented backend exposes `GET /config` only, so configuration below is read-only until an update endpoint is available.</span><span className="read-only-tag">READ ONLY</span></div>
    {loading ? <div className="loading-panel"><LoaderCircle className="spin" size={20} /> Loading configuration…</div> : <div className="settings-grid">
      <section className="settings-card"><div className="settings-card-head"><span className="settings-icon blue"><Zap size={17} /></span><div><h2>Active mode</h2><p>From the server environment · change it in .env and restart the backend</p></div></div>
        <div className="env-list">
          <div className="env-row"><code>CHIRO_LLM_MODE</code><span className="read-only-tag">{asText(config.llm_mode, "unknown")}</span></div>
          <div className="env-row"><code>Local (Ollama) allowed</code><span className={`env-status ${config.allow_ollama === false ? "unset" : "set"}`}><span />{config.allow_ollama === false ? "No" : "Yes"}</span></div>
          <div className="env-row"><code>Cloud allowed</code><span className={`env-status ${config.allow_cloud === true ? "set" : "unset"}`}><span />{config.allow_cloud === true ? "Yes" : "No"}</span></div>
          <div className="env-row"><code>Search provider</code><span className="read-only-tag">{asText(config.search_provider, "unset")}</span></div>
        </div>
      </section>
      <section className="settings-card environment-card"><div className="settings-card-head"><span className="settings-icon mint"><ShieldCheck size={17} /></span><div><h2>Environment</h2><p>Configured status only · secret values hidden</p></div></div>
        {envEntries.length ? <div className="env-list">{envEntries.map(([key, value]) => {
          const item = asRecord(value); const configured = typeof value === "boolean" ? value : item.configured === true || item.set === true || (typeof value === "string" && !["not set", "unset", "missing", "not configured"].includes(value.toLowerCase()));
          return <div className="env-row" key={key}><code>{key}</code><span className={`env-status ${configured ? "set" : "unset"}`}><span />{configured ? "Configured" : "Not set"}</span></div>;
        })}</div> : <EmptyState icon={<ShieldCheck size={18} />} title="No environment status" body="The backend did not return environment-variable status." />}
      </section>
      <section className="settings-card"><div className="settings-card-head"><span className="settings-icon lavender"><Gauge size={17} /></span><div><h2>Thresholds & policies</h2><p>Routing and quality gate configuration</p></div></div><ConfigTree value={thresholds} emptyText="No threshold information was returned." /></section>
      <section className="settings-card"><div className="settings-card-head"><span className="settings-icon peach"><Zap size={17} /></span><div><h2>Registered tools</h2><p>Tools available to agent execution</p></div></div><ConfigTree value={tools} emptyText="No tools were returned by the backend." /></section>
      <section className="settings-card"><div className="settings-card-head"><span className="settings-icon blue"><Boxes size={17} /></span><div><h2>Model registry</h2><p>Raw model definitions from configuration</p></div></div><ConfigTree value={registry} emptyText="No model registry configuration was returned." /></section>
    </div>}
    {demoMode && <div className="settings-footnote"><Sparkles size={14} /> These are example statuses and configuration values, not readings from your backend.</div>}
  </div>;
}

function ConfigTree({ value, emptyText }: { value: unknown; emptyText: string }) {
  if (value === undefined || value === null || (Array.isArray(value) && value.length === 0) || (typeof value === "object" && !Array.isArray(value) && Object.keys(value as object).length === 0)) {
    return <div className="config-empty">{emptyText}</div>;
  }
  return <div className="config-tree">{Array.isArray(value) ? value.map((item, index) => <ConfigNode key={index} name={`Item ${index + 1}`} value={item} depth={0} />) : Object.entries(asRecord(value)).map(([key, child]) => <ConfigNode key={key} name={key} value={child} depth={0} />)}</div>;
}

function ConfigNode({ name, value, depth }: { name: string; value: unknown; depth: number }) {
  const record = asRecord(value); const array = asArray(value); const nested = (value !== null && typeof value === "object");
  if (nested) return <details className={`config-node depth-${Math.min(depth, 2)}`} open={depth === 0}>
    <summary><span className="config-node-caret"><ChevronRight size={13} /></span><span>{name.replaceAll("_", " ")}</span><small>{Array.isArray(value) ? `${array.length} items` : `${Object.keys(record).length} fields`}</small></summary>
    <div className="config-children">{Array.isArray(value) ? array.map((child, index) => <ConfigNode key={index} name={`Item ${index + 1}`} value={child} depth={depth + 1} />) : Object.entries(record).map(([key, child]) => <ConfigNode key={key} name={key} value={child} depth={depth + 1} />)}</div>
  </details>;
  return <div className="config-leaf"><span>{name.replaceAll("_", " ")}</span><strong>{displayValue(value)}</strong></div>;
}

function MetricTile({ label, value, detail, icon, accent = "blue" }: { label: string; value: string; detail?: string; icon: ReactNode; accent?: string }) {
  return <div className="metric-tile"><span className={`metric-icon ${accent}`}>{icon}</span><span className="metric-label">{label}</span><strong className="metric-value">{value}</strong>{detail && <small className="metric-detail">{detail}</small>}</div>;
}

function NotFoundPage() {
  return <div className="page-stack"><PageHeading eyebrow="CHIRO WORKSPACE" title="Page not found" subtitle="This workspace route does not exist." /><Link className="primary-button inline-button" to="/"><ArrowLeft size={15} /> Back to Chat</Link></div>;
}

export default App;
