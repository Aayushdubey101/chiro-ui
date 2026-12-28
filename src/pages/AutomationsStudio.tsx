import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle, Bot, Check, CheckCircle2, Clock3, Copy, Download, Eye,
  GitBranch, History, KeyRound, LayoutGrid, LoaderCircle, Pin, Play,
  Plus, RefreshCw, RotateCcw, Save, Search, Send, ShieldAlert, Trash2,
  Undo2, Redo2, Upload, Workflow, X, Zap, ZoomIn, ZoomOut,
} from "lucide-react";
import {
  clearStudioHistory, createStudioCredential, createStudioWorkflow, decideStudioRun, deleteStudioCredential,
  deleteStudioRun, deleteStudioWorkflow, generateStudioWorkflow, loadStudioCatalog, loadStudioCredentials,
  loadStudioRuns, loadStudioWorkflows, runStudioWorkflow, testStudioNode, updateStudioWorkflow,
  type StudioAppPreset, type StudioCredential, type StudioEdge, type StudioNode, type StudioNodeCatalogItem,
  type StudioRun, type StudioTemplate, type StudioWorkflow,
} from "../api";
import { useAuth } from "@/auth/AuthContext";

type StudioTab = "builder" | "workflows" | "executions" | "connections";

const NODE_W = 216;
const NODE_H = 74;

const TABS: { id: StudioTab; label: string; icon: React.ReactNode }[] = [
  { id: "builder", label: "Builder", icon: <GitBranch size={14} /> },
  { id: "workflows", label: "Workflows", icon: <Workflow size={14} /> },
  { id: "executions", label: "Executions", icon: <History size={14} /> },
  { id: "connections", label: "Connections", icon: <KeyRound size={14} /> },
];

const QUICK_CONNECTIONS: {
  name: string;
  provider: StudioCredential["provider"];
  config: string;
  hint: string;
}[] = [
  { name: "Gmail API / SMTP", provider: "smtp", config: '{"host":"smtp.gmail.com","port":587,"username":"","from_email":""}', hint: "App Password" },
  { name: "WhatsApp Cloud API", provider: "whatsapp", config: '{"phone_number_id":"","webhook_url":""}', hint: "Meta Access Token" },
  { name: "Slack Webhook", provider: "slack", config: '{"webhook_url":"https://hooks.slack.com/services/..."}', hint: "Optional Bearer / Leave blank" },
  { name: "Discord Webhook", provider: "discord", config: '{"webhook_url":"https://discord.com/api/webhooks/..."}', hint: "Optional / Leave blank" },
  { name: "Telegram Bot", provider: "telegram", config: '{}', hint: "BotFather Token" },
  { name: "Stripe API", provider: "http_bearer", config: '{"base_url":"https://api.stripe.com/v1"}', hint: "sk_live_... or sk_test_..." },
  { name: "Razorpay API", provider: "api_key", config: '{"header_name":"Authorization"}', hint: "Basic base64(key:secret)" },
  { name: "Shopify Admin API", provider: "api_key", config: '{"header_name":"X-Shopify-Access-Token"}', hint: "shpat_..." },
  { name: "Google Sheets API", provider: "http_bearer", config: '{"base_url":"https://sheets.googleapis.com/v4"}', hint: "OAuth Bearer Token" },
  { name: "GitHub API", provider: "http_bearer", config: '{"base_url":"https://api.github.com"}', hint: "ghp_..." },
];

function inferTriggerType(nodes: StudioNode[]): "manual" | "schedule" | "webhook" {
  if (nodes.some((n) => n.type === "schedule_trigger")) return "schedule";
  if (nodes.some((n) => n.type === "webhook_trigger")) return "webhook";
  return "manual";
}

function fmtWhen(iso: string | null) {
  return iso ? new Date(iso).toLocaleString() : "—";
}

function fmtMs(ms: number | null) {
  if (ms === null || ms === undefined) return "";
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
}

function statusClass(status: string | null) {
  if (status === "success" || status === "approved") return "ok";
  if (status === "error" || status === "rejected") return "err";
  if (status === "waiting" || status === "running") return "warn";
  if (status === "pinned") return "pin";
  if (status === "skipped") return "skip";
  return "idle";
}

function outputHandlesFor(type: string): { id: string; label: string; color: string; yPct: number }[] {
  if (type === "if_condition") {
    return [
      { id: "true", label: "T", color: "#16a34a", yPct: 30 },
      { id: "false", label: "F", color: "#dc2626", yPct: 72 },
    ];
  }
  if (type === "switch") {
    return [
      { id: "case_1", label: "1", color: "#7c3aed", yPct: 24 },
      { id: "case_2", label: "2", color: "#2563eb", yPct: 50 },
      { id: "default", label: "D", color: "#64748b", yPct: 76 },
    ];
  }
  return [{ id: "out", label: "", color: "#94a3b8", yPct: 50 }];
}

function edgeColor(handle?: string): string {
  if (handle === "true") return "#16a34a";
  if (handle === "false") return "#dc2626";
  if (handle === "case_1") return "#7c3aed";
  if (handle === "case_2") return "#2563eb";
  return "#94a3b8";
}

function edgePath(a: StudioNode, b: StudioNode, sourceHandle = "out"): string {
  const handles = outputHandlesFor(a.type);
  const h = handles.find((x) => x.id === sourceHandle) ?? handles[0];
  const x1 = a.x + NODE_W;
  const y1 = a.y + (NODE_H * h.yPct) / 100;
  const x2 = b.x;
  const y2 = b.y + NODE_H / 2;
  const dx = Math.max(58, Math.abs(x2 - x1) * 0.5);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export function AutomationsStudio({ demoMode = false }: { demoMode?: boolean }) {
  const { user: account } = useAuth();
  const [tab, setTab] = useState<StudioTab>("builder");
  const [catalog, setCatalog] = useState<StudioNodeCatalogItem[]>([]);
  const [presets, setPresets] = useState<StudioAppPreset[]>([]);
  const [templates, setTemplates] = useState<StudioTemplate[]>([]);
  const [aiPrompt, setAiPrompt] = useState("");
  const [generating, setGenerating] = useState(false);
  const [workflows, setWorkflows] = useState<StudioWorkflow[]>([]);
  const [runs, setRuns] = useState<StudioRun[]>([]);
  const [credentials, setCredentials] = useState<StudioCredential[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [pendingDeleteRun, setPendingDeleteRun] = useState<StudioRun | null>(null);
  const [deletingRun, setDeletingRun] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);

  // Builder state
  const [activeWfId, setActiveWfId] = useState<string | null>(null);
  const [wfName, setWfName] = useState("Untitled Automation");
  const [wfDesc, setWfDesc] = useState("");
  const [wfActive, setWfActive] = useState(false);
  const [wfWebhookToken, setWfWebhookToken] = useState<string | null>(null);
  const [nodes, setNodes] = useState<StudioNode[]>([
    { id: "trigger_1", type: "manual_trigger", label: "Manual Trigger", x: 80, y: 140, config: { sample_input: '{"topic": "AI agents"}' } },
    { id: "agent_1", type: "ai_agent", label: "CHIRO AI Agent", x: 360, y: 140, config: { provider: "auto", system_prompt: "You are a concise, accurate automation assistant.", prompt: "Write 3 key takeaways about:\n{{prev.output}}", use_memory: true } },
    { id: "transform_1", type: "transform", label: "Format Output", x: 640, y: 140, config: { template: "Automation Summary:\n\n{{prev.output}}" } },
  ]);
  const [edges, setEdges] = useState<StudioEdge[]>([
    { id: "e1", source: "trigger_1", target: "agent_1" },
    { id: "e2", source: "agent_1", target: "transform_1" },
  ]);
  const [pinnedData, setPinnedData] = useState<Record<string, unknown>>({});
  const [history, setHistory] = useState<{ nodes: StudioNode[]; edges: StudioEdge[] }[]>([]);
  const [redoStack, setRedoStack] = useState<{ nodes: StudioNode[]; edges: StudioEdge[] }[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>("agent_1");
  const [connectingFrom, setConnectingFrom] = useState<{ id: string; handle: string } | null>(null);
  const [pointerPos, setPointerPos] = useState<{ x: number; y: number } | null>(null);
  const [hoverTargetId, setHoverTargetId] = useState<string | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteSearch, setPaletteSearch] = useState("");
  const [zoom, setZoom] = useState(1);
  const [nodeStatuses, setNodeStatuses] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [testingNode, setTestingNode] = useState(false);
  const [nodeTestOutput, setNodeTestOutput] = useState<{ status: string; duration_ms: number; output?: unknown; error?: string } | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);

  // Connections form
  const [credName, setCredName] = useState("");
  const [credProvider, setCredProvider] = useState<StudioCredential["provider"]>("smtp");
  const [credConfigText, setCredConfigText] = useState('{"host":"smtp.gmail.com","port":587,"username":"","from_email":""}');
  const [credSecret, setCredSecret] = useState("");
  const [savingCred, setSavingCred] = useState(false);

  const dragRef = useRef<{ id: string; startX: number; startY: number; origX: number; origY: number } | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((kind: "ok" | "err", text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => setToast((t) => (t?.text === text ? null : t)), 3500);
  }, []);

  const prevAccountIdRef = useRef<string | undefined>(undefined);

  const refreshAll = useCallback(async () => {
    if (demoMode) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [cat, wfs, rs, creds] = await Promise.all([
        loadStudioCatalog(),
        loadStudioWorkflows(),
        loadStudioRuns(40),
        loadStudioCredentials(),
      ]);
      setCatalog(cat.nodes);
      setPresets(cat.presets ?? []);
      setTemplates(cat.templates);
      setWorkflows(wfs);
      setRuns(rs);
      setCredentials(creds);
      setSelectedRunId((cur) => (cur && rs.some((r) => r.id === cur) ? cur : (rs[0]?.id ?? null)));
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Failed to load Automation Studio.");
    } finally {
      setLoading(false);
    }
  }, [demoMode, showToast]);

  useEffect(() => {
    const acctId = account?.id;
    if (prevAccountIdRef.current !== undefined && prevAccountIdRef.current !== acctId) {
      // Clear previous account's client state only when the signed-in account actually changes.
      setActiveWfId(null);
      setWfWebhookToken(null);
      setWorkflows([]);
      setRuns([]);
      setCredentials([]);
      setSelectedRunId(null);
      setNodeStatuses({});
    }
    prevAccountIdRef.current = acctId;
    void refreshAll();
  }, [account?.id, refreshAll]);

  const catalogMap = useMemo(() => new Map(catalog.map((c) => [c.type, c])), [catalog]);
  const selectedNode = useMemo(() => nodes.find((n) => n.id === selectedNodeId) ?? null, [nodes, selectedNodeId]);
  const selectedRun = useMemo(() => runs.find((r) => r.id === selectedRunId) ?? null, [runs, selectedRunId]);

  const pushHistory = useCallback((curNodes: StudioNode[], curEdges: StudioEdge[]) => {
    setHistory((h) => [...h.slice(-19), { nodes: curNodes, edges: curEdges }]);
    setRedoStack([]);
  }, []);

  const openWorkflow = (wf: StudioWorkflow) => {
    setActiveWfId(wf.id);
    setWfName(wf.name);
    setWfDesc(wf.description);
    setWfActive(wf.active);
    setWfWebhookToken(wf.webhook_token);
    setNodes(wf.nodes);
    setEdges(wf.edges);
    setPinnedData(wf.pinned_data ?? {});
    setSelectedNodeId(wf.nodes[0]?.id ?? null);
    setNodeStatuses({});
    setNodeTestOutput(null);
    setTab("builder");
  };

  const openRunInBuilder = (run: StudioRun) => {
    const live = run.workflow_id ? workflows.find((w) => w.id === run.workflow_id) : undefined;
    if (live) {
      openWorkflow(live);
      return;
    }
    const snap = run.snapshot;
    if (snap && Array.isArray(snap.nodes) && snap.nodes.length > 0) {
      setActiveWfId(null);
      setWfWebhookToken(null);
      setWfName(snap.name || run.workflow_name || "Restored Workflow");
      setWfDesc(snap.description || run.workflow_description || "");
      setWfActive(false);
      setNodes(snap.nodes);
      setEdges(Array.isArray(snap.edges) ? snap.edges : []);
      setPinnedData(snap.pinned_data ?? {});
      setSelectedNodeId(snap.nodes[0]?.id ?? null);
      setNodeStatuses({});
      setNodeTestOutput(null);
      setTab("builder");
      showToast("ok", `Opened "${snap.name || run.workflow_name}" from history in Builder.`);
      return;
    }
    showToast("err", "No saved workflow snapshot available for this older run.");
  };

  const resetNewWorkflow = () => {
    setActiveWfId(null);
    setWfName("New Automation");
    setWfDesc("");
    setWfActive(false);
    setWfWebhookToken(null);
    const startNodes: StudioNode[] = [
      { id: "trigger_1", type: "manual_trigger", label: "Manual Trigger", x: 80, y: 140, config: { sample_input: '{"message": "hello"}' } },
    ];
    setNodes(startNodes);
    setEdges([]);
    setPinnedData({});
    setSelectedNodeId("trigger_1");
    setNodeStatuses({});
    setNodeTestOutput(null);
    setTab("builder");
  };

  const addNodeFromCatalog = (item: StudioNodeCatalogItem) => {
    pushHistory(nodes, edges);
    const id = `${item.type.split("_")[0]}_${Math.random().toString(36).slice(2, 7)}`;
    // Place the new node freely in the visible canvas area — NEVER auto-wire to a random selected node.
    const wrap = canvasRef.current?.parentElement;
    const baseX = wrap ? (wrap.scrollLeft + 140) / zoom : 180;
    const baseY = wrap ? (wrap.scrollTop + 120) / zoom : 140;
    const stagger = (nodes.length % 5) * 28;
    const newNode: StudioNode = {
      id,
      type: item.type,
      label: item.label,
      x: Math.round(Math.max(40, baseX + stagger)),
      y: Math.round(Math.max(40, baseY + stagger)),
      config: { ...item.defaults },
      retries: 1,
      timeout_seconds: 20,
    };
    setNodes((cur) => [...cur, newNode]);
    setSelectedNodeId(id);
    setNodeTestOutput(null);
  };

  const addPresetNode = (preset: StudioAppPreset) => {
    pushHistory(nodes, edges);
    const id = `${preset.id.replace("preset_", "")}_${Math.random().toString(36).slice(2, 6)}`;
    const wrap = canvasRef.current?.parentElement;
    const baseX = wrap ? (wrap.scrollLeft + 160) / zoom : 200;
    const baseY = wrap ? (wrap.scrollTop + 140) / zoom : 160;
    const stagger = (nodes.length % 5) * 28;
    const newNode: StudioNode = {
      id,
      type: preset.node.type,
      label: preset.node.label,
      x: Math.round(Math.max(40, baseX + stagger)),
      y: Math.round(Math.max(40, baseY + stagger)),
      config: { ...preset.node.config },
      retries: 1,
      timeout_seconds: 20,
    };
    setNodes((cur) => [...cur, newNode]);
    setSelectedNodeId(id);
    showToast("ok", `Added ${preset.name} preset node.`);
  };

  const handleGenerateWithAI = async (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = aiPrompt.trim();
    if (!prompt || generating) return;
    setGenerating(true);
    try {
      const gen = await generateStudioWorkflow(prompt);
      pushHistory(nodes, edges);
      setActiveWfId(null);
      setWfWebhookToken(null);
      setWfName(gen.name);
      setWfDesc(gen.description);
      setNodes(gen.nodes);
      setEdges(gen.edges);
      setSelectedNodeId(gen.nodes[0]?.id ?? null);
      setNodeStatuses({});
      setAiPrompt("");
      showToast("ok", `Built ${gen.nodes.length}-node workflow (${gen.source === "llm" ? gen.model ?? "AI" : "smart planner"}). Review & Save!`);
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Could not generate workflow.");
    } finally {
      setGenerating(false);
    }
  };

  const updateSelectedNode = (patch: Partial<StudioNode>) => {
    if (!selectedNodeId) return;
    setNodes((cur) => cur.map((n) => (n.id === selectedNodeId ? { ...n, ...patch } : n)));
  };

  const updateSelectedConfig = (key: string, value: unknown) => {
    if (!selectedNodeId) return;
    setNodes((cur) => cur.map((n) => (n.id === selectedNodeId ? { ...n, config: { ...n.config, [key]: value } } : n)));
  };

  const deleteNode = (id: string) => {
    pushHistory(nodes, edges);
    setNodes((cur) => cur.filter((n) => n.id !== id));
    setEdges((cur) => cur.filter((e) => e.source !== id && e.target !== id));
    if (selectedNodeId === id) setSelectedNodeId(null);
  };

  const deleteEdge = (id: string) => {
    pushHistory(nodes, edges);
    setEdges((cur) => cur.filter((e) => e.id !== id));
  };

  const handlePortConnect = (targetId: string) => {
    if (!connectingFrom || connectingFrom.id === targetId) {
      setConnectingFrom(null);
      setPointerPos(null);
      setHoverTargetId(null);
      return;
    }
    const handle = connectingFrom.handle || "out";
    if (!edges.some((e) => e.source === connectingFrom.id && e.target === targetId && (e.source_handle ?? "out") === handle)) {
      pushHistory(nodes, edges);
      setEdges((cur) => [...cur, { id: `e_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`, source: connectingFrom.id, target: targetId, source_handle: handle }]);
    }
    setConnectingFrom(null);
    setPointerPos(null);
    setHoverTargetId(null);
  };

  const duplicateSelectedNode = () => {
    if (!selectedNode) return;
    pushHistory(nodes, edges);
    const id = `${selectedNode.type.split("_")[0]}_${Math.random().toString(36).slice(2, 7)}`;
    const clone: StudioNode = {
      ...selectedNode,
      id,
      label: `${selectedNode.label} Copy`,
      x: selectedNode.x + 40,
      y: selectedNode.y + 96,
      config: { ...selectedNode.config },
    };
    setNodes((cur) => [...cur, clone]);
    setSelectedNodeId(id);
  };

  const autoLayout = () => {
    pushHistory(nodes, edges);
    const depth = new Map<string, number>();
    for (const n of nodes) depth.set(n.id, 0);
    for (let pass = 0; pass < nodes.length; pass += 1) {
      for (const e of edges) {
        const d = (depth.get(e.source) ?? 0) + 1;
        if (d > (depth.get(e.target) ?? 0)) depth.set(e.target, d);
      }
    }
    const cols = new Map<number, StudioNode[]>();
    for (const n of nodes) {
      const col = depth.get(n.id) ?? 0;
      const list = cols.get(col) ?? [];
      list.push(n);
      cols.set(col, list);
    }
    const pos = new Map<string, { x: number; y: number }>();
    for (const [col, list] of cols.entries()) {
      const totalH = list.length * 120;
      const startY = Math.max(48, 220 - totalH / 2);
      list.forEach((n, i) => pos.set(n.id, { x: 60 + col * 270, y: startY + i * 128 }));
    }
    setNodes((cur) => cur.map((n) => ({ ...n, ...(pos.get(n.id) ?? { x: n.x, y: n.y }) })));
  };

  const handleUndo = () => {
    if (!history.length) return;
    const prev = history[history.length - 1];
    setRedoStack((r) => [...r, { nodes, edges }]);
    setHistory((h) => h.slice(0, -1));
    setNodes(prev.nodes);
    setEdges(prev.edges);
  };

  const handleRedo = () => {
    if (!redoStack.length) return;
    const nxt = redoStack[redoStack.length - 1];
    setHistory((h) => [...h, { nodes, edges }]);
    setRedoStack((r) => r.slice(0, -1));
    setNodes(nxt.nodes);
    setEdges(nxt.edges);
  };

  const saveWorkflow = async (): Promise<StudioWorkflow | null> => {
    setSaving(true);
    try {
      const trigNode = nodes.find((n) => n.type === "schedule_trigger" || n.type === "webhook_trigger");
      const trigType = inferTriggerType(nodes);
      const trigCfg = trigNode ? trigNode.config : {};
      let saved: StudioWorkflow;
      if (activeWfId) {
        saved = await updateStudioWorkflow(activeWfId, {
          name: wfName.trim() || "Untitled Automation",
          description: wfDesc,
          active: wfActive,
          trigger_type: trigType,
          trigger_config: trigCfg,
          nodes,
          edges,
          pinned_data: pinnedData,
        });
      } else {
        saved = await createStudioWorkflow({
          name: wfName.trim() || "Untitled Automation",
          description: wfDesc,
          active: wfActive,
          trigger_type: trigType,
          trigger_config: trigCfg,
          nodes,
          edges,
          pinned_data: pinnedData,
        });
      }
      setActiveWfId(saved.id);
      setWfWebhookToken(saved.webhook_token);
      setWorkflows((cur) => [saved, ...cur.filter((w) => w.id !== saved.id)]);
      showToast("ok", `Saved "${saved.name}".`);
      return saved;
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Could not save workflow.");
      return null;
    } finally {
      setSaving(false);
    }
  };

  const runCurrentWorkflow = async (dryRun: boolean) => {
    setRunning(true);
    setNodeStatuses({});
    try {
      // Do not bump the saved workflow version on dry runs of an already-saved workflow.
      let targetId = activeWfId;
      if (!dryRun || !targetId) {
        const saved = await saveWorkflow();
        if (!saved) return;
        targetId = saved.id;
      }
      const run = await runStudioWorkflow(targetId, {}, dryRun);
      const map: Record<string, string> = {};
      for (const log of run.node_logs) map[log.node_id] = log.status;
      setNodeStatuses(map);
      setRuns((cur) => [run, ...cur]);
      setSelectedRunId(run.id);
      const label = dryRun ? "Simulated dry run" : "Run";
      showToast(run.status === "error" ? "err" : "ok", run.status === "error" ? (run.error_message ?? "Run failed.") : `${label} finished (${run.status}, ${fmtMs(run.duration_ms)}).`);
      if (run.status === "waiting" || run.status === "error") setTab("executions");
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Workflow execution failed.");
    } finally {
      setRunning(false);
    }
  };

  const handleTestNode = async (dryRun: boolean) => {
    if (!selectedNode) return;
    setTestingNode(true);
    setNodeTestOutput(null);
    try {
      const res = await testStudioNode(selectedNode, { text: "Sample automation input" }, dryRun);
      setNodeTestOutput(res);
      setNodeStatuses((cur) => ({ ...cur, [selectedNode.id]: res.status }));
    } catch (err) {
      setNodeTestOutput({ status: "error", duration_ms: 0, error: err instanceof Error ? err.message : "Node test failed." });
    } finally {
      setTestingNode(false);
    }
  };

  const togglePinNode = () => {
    if (!selectedNode) return;
    if (pinnedData[selectedNode.id] !== undefined) {
      const next = { ...pinnedData };
      delete next[selectedNode.id];
      setPinnedData(next);
      showToast("ok", `Unpinned ${selectedNode.label}.`);
    } else if (nodeTestOutput?.output !== undefined) {
      setPinnedData({ ...pinnedData, [selectedNode.id]: nodeTestOutput.output });
      showToast("ok", `Pinned output for ${selectedNode.label}.`);
    } else {
      showToast("err", "Run 'Test node' first to pin its output.");
    }
  };

  const useTemplate = async (tpl: StudioTemplate) => {
    try {
      const created = await createStudioWorkflow({
        name: tpl.name,
        description: tpl.description,
        trigger_type: tpl.trigger_type,
        trigger_config: tpl.trigger_config,
        nodes: tpl.nodes,
        edges: tpl.edges,
        active: false,
      });
      setWorkflows((cur) => [created, ...cur]);
      openWorkflow(created);
      showToast("ok", `Created workflow from "${tpl.name}".`);
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Could not create from template.");
    }
  };

  const handleDecision = async (runId: string, decision: "approve" | "reject") => {
    try {
      const updated = await decideStudioRun(runId, decision);
      setRuns((cur) => cur.map((r) => (r.id === runId ? { ...r, ...updated } : r)));
      showToast("ok", `Run ${decision === "approve" ? "approved" : "rejected"}.`);
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Failed to update run decision.");
    }
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify({ name: wfName, description: wfDesc, nodes, edges, pinned_data: pinnedData }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${wfName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "workflow"}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importJson = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as { name?: string; description?: string; nodes?: StudioNode[]; edges?: StudioEdge[]; pinned_data?: Record<string, unknown> };
        if (!Array.isArray(parsed.nodes)) throw new Error("Invalid workflow JSON (missing nodes).");
        pushHistory(nodes, edges);
        if (parsed.name) setWfName(parsed.name);
        if (parsed.description) setWfDesc(parsed.description);
        setNodes(parsed.nodes);
        setEdges(Array.isArray(parsed.edges) ? parsed.edges : []);
        setPinnedData(parsed.pinned_data ?? {});
        showToast("ok", "Imported workflow JSON.");
      } catch (err) {
        showToast("err", err instanceof Error ? err.message : "Invalid JSON file.");
      }
    };
    reader.readAsText(file);
  };

  const handleSaveCredential = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!credName.trim()) return;
    setSavingCred(true);
    try {
      let cfg: Record<string, unknown> = {};
      if (credConfigText.trim()) cfg = JSON.parse(credConfigText) as Record<string, unknown>;
      const created = await createStudioCredential({ name: credName.trim(), provider: credProvider, config: cfg, secret: credSecret });
      setCredentials((cur) => [created, ...cur]);
      setCredName("");
      setCredSecret("");
      showToast("ok", `Saved "${created.name}" securely.`);
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Could not save credential.");
    } finally {
      setSavingCred(false);
    }
  };

  const filteredCatalog = useMemo(() => {
    const q = paletteSearch.trim().toLowerCase();
    return catalog.filter((item) => !q || item.label.toLowerCase().includes(q) || item.category.toLowerCase().includes(q) || item.description.toLowerCase().includes(q));
  }, [catalog, paletteSearch]);

  const groupedCatalog = useMemo(() => {
    const map = new Map<string, StudioNodeCatalogItem[]>();
    for (const item of filteredCatalog) {
      const list = map.get(item.category) ?? [];
      list.push(item);
      map.set(item.category, list);
    }
    return Array.from(map.entries());
  }, [filteredCatalog]);

  // Global mouse dragging for canvas nodes AND live rubber-band arrow drawing
  useEffect(() => {
    const onMove = (ev: MouseEvent) => {
      const d = dragRef.current;
      if (d) {
        const nx = Math.max(16, d.origX + (ev.clientX - d.startX) / zoom);
        const ny = Math.max(16, d.origY + (ev.clientY - d.startY) / zoom);
        setNodes((cur) => cur.map((n) => (n.id === d.id ? { ...n, x: Math.round(nx), y: Math.round(ny) } : n)));
      }
      if (connectingFrom && canvasRef.current) {
        const rect = canvasRef.current.getBoundingClientRect();
        setPointerPos({
          x: (ev.clientX - rect.left) / zoom,
          y: (ev.clientY - rect.top) / zoom,
        });
      }
    };
    const onUp = () => {
      dragRef.current = null;
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        setConnectingFrom(null);
        setPointerPos(null);
        setHoverTargetId(null);
      }
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("keydown", onKey);
    };
  }, [zoom, connectingFrom]);

  const webhookUrl = activeWfId && wfWebhookToken ? `${window.location.origin}/api/automation-studio/webhooks/${activeWfId}/${wfWebhookToken}` : null;

  return (
    <div className="studio-page">
      <div className="studio-header">
        <div>
          <div className="eyebrow">AUTOMATIONS</div>
          <h1>Automation Studio</h1>
          <p>Build 24/7 AI workflows with local or cloud models, webhooks, email, WhatsApp, and browser actions.</p>
        </div>
        <div className="studio-header-actions">
          <button type="button" className="secondary-button" onClick={resetNewWorkflow}><Plus size={14} /> New workflow</button>
          <button type="button" className="secondary-button" onClick={() => void refreshAll()}><RefreshCw size={14} className={loading ? "spin" : ""} /> Refresh</button>
        </div>
      </div>

      {toast && (
        <div className={`studio-toast is-${toast.kind}`} role="status">
          {toast.kind === "ok" ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} aria-label="Dismiss"><X size={13} /></button>
        </div>
      )}

      <div className="studio-tabs" role="tablist" aria-label="Automation Studio views">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`studio-tab ${tab === t.id ? "active" : ""}`} onClick={() => setTab(t.id)}>
            {t.icon}<span>{t.label}</span>
          </button>
        ))}
      </div>

      {tab === "builder" && (
        <div className="studio-builder">
          <form className="studio-ai-bar" onSubmit={(e) => void handleGenerateWithAI(e)}>
            <Bot size={16} className="studio-ai-icon" />
            <input
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              placeholder="Describe what you want to automate…"
              aria-label="Describe the workflow you want AI to build"
            />
            <button type="submit" className="primary-button" disabled={generating || !aiPrompt.trim()}>
              {generating ? <LoaderCircle size={14} className="spin" /> : <Zap size={14} />}
              {generating ? "Building…" : "Build with AI"}
            </button>
          </form>

          <div className="studio-toolbar">
            <input className="studio-name-input" value={wfName} onChange={(e) => setWfName(e.target.value)} aria-label="Workflow name" placeholder="Workflow name" />
            <label className="studio-active-toggle" title="Turn on to run automatically on schedule or webhook">
              <span className="hub-switch small">
                <input type="checkbox" checked={wfActive} onChange={(e) => setWfActive(e.target.checked)} />
                <span className="hub-switch-track" />
              </span>
              <span>{wfActive ? "Active" : "Paused"}</span>
            </label>
            <div className="studio-toolbar-spacer" />
            <button type="button" className="secondary-button" onClick={() => setPaletteOpen((o) => !o)} title="Show or hide steps">
              <Plus size={14} /> Add step
            </button>
            <button type="button" className="secondary-button" disabled={saving} onClick={() => void saveWorkflow()}>
              {saving ? <LoaderCircle size={14} className="spin" /> : <Save size={14} />} Save
            </button>
            <button type="button" className="primary-button" disabled={running} onClick={() => void runCurrentWorkflow(false)}>
              {running ? <LoaderCircle size={14} className="spin" /> : <Play size={14} />} Run
            </button>
            <div style={{ position: "relative" }}>
              <button
                type="button"
                className="secondary-button"
                aria-expanded={toolsMenuOpen}
                onClick={() => setToolsMenuOpen((o) => !o)}
              >
                More
              </button>
              {toolsMenuOpen && (
                <div
                  className="studio-card"
                  style={{
                    position: "absolute",
                    right: 0,
                    top: "calc(100% + 6px)",
                    zIndex: 40,
                    width: 210,
                    padding: 8,
                    gap: 4,
                    boxShadow: "0 12px 32px rgba(17,24,39,0.14)",
                  }}
                >
                  <button type="button" className="secondary-button" style={{ justifyContent: "flex-start" }} disabled={running} onClick={() => { setToolsMenuOpen(false); void runCurrentWorkflow(true); }}>
                    <Eye size={14} /> Dry run (preview)
                  </button>
                  <button type="button" className="secondary-button" style={{ justifyContent: "flex-start" }} disabled={!history.length} onClick={() => { setToolsMenuOpen(false); handleUndo(); }}>
                    <Undo2 size={14} /> Undo
                  </button>
                  <button type="button" className="secondary-button" style={{ justifyContent: "flex-start" }} disabled={!redoStack.length} onClick={() => { setToolsMenuOpen(false); handleRedo(); }}>
                    <Redo2 size={14} /> Redo
                  </button>
                  <button type="button" className="secondary-button" style={{ justifyContent: "flex-start" }} onClick={() => { setToolsMenuOpen(false); autoLayout(); }}>
                    <LayoutGrid size={14} /> Auto-arrange
                  </button>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "4px 6px", gap: 6 }}>
                    <button type="button" className="secondary-button" onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.1).toFixed(2)))} title="Zoom out"><ZoomOut size={14} /></button>
                    <span className="studio-zoom-label">{Math.round(zoom * 100)}%</span>
                    <button type="button" className="secondary-button" onClick={() => setZoom((z) => Math.min(1.4, +(z + 0.1).toFixed(2)))} title="Zoom in"><ZoomIn size={14} /></button>
                  </div>
                  <button type="button" className="secondary-button" style={{ justifyContent: "flex-start" }} onClick={() => { setToolsMenuOpen(false); exportJson(); }}>
                    <Download size={14} /> Export JSON
                  </button>
                  <button type="button" className="secondary-button" style={{ justifyContent: "flex-start" }} onClick={() => { setToolsMenuOpen(false); importRef.current?.click(); }}>
                    <Upload size={14} /> Import JSON
                  </button>
                </div>
              )}
            </div>
            <input ref={importRef} type="file" accept=".json,application/json" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = ""; }} />
          </div>

          {webhookUrl && (
            <div className="studio-webhook-bar">
              <Zap size={13} />
              <span>Webhook URL:</span>
              <code>{webhookUrl}</code>
              <button type="button" className="hub-link-btn" onClick={() => { void navigator.clipboard.writeText(webhookUrl); showToast("ok", "Webhook URL copied."); }}><Copy size={13} /> Copy</button>
            </div>
          )}

          <div className="studio-workspace">
            {paletteOpen && (
              <aside className="studio-palette" aria-label="Node palette">
                <div className="studio-palette-search">
                  <Search size={14} />
                  <input value={paletteSearch} onChange={(e) => setPaletteSearch(e.target.value)} placeholder="Search nodes…" />
                </div>
                <div className="studio-palette-list">
                  {presets.length > 0 && !paletteSearch.trim() && (
                    <div className="studio-palette-group">
                      <div className="studio-palette-cat">App Presets (REST)</div>
                      {presets.map((preset) => (
                        <button key={preset.id} type="button" className="studio-palette-item" onClick={() => addPresetNode(preset)}>
                          <span className="studio-node-dot" style={{ background: preset.color }} />
                          <span className="studio-palette-copy">
                            <strong>{preset.name}</strong>
                            <small>{preset.description}</small>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  {groupedCatalog.map(([category, items]) => (
                    <div key={category} className="studio-palette-group">
                      <div className="studio-palette-cat">{category}</div>
                      {items.map((item) => (
                        <button key={item.type} type="button" className="studio-palette-item" onClick={() => addNodeFromCatalog(item)}>
                          <span className="studio-node-dot" style={{ background: item.color }} />
                          <span className="studio-palette-copy">
                            <strong>{item.label}</strong>
                            <small>{item.description}</small>
                          </span>
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              </aside>
            )}

            <div className="studio-canvas-wrap" onClick={() => { setConnectingFrom(null); setPointerPos(null); setHoverTargetId(null); }}>
              <div ref={canvasRef} className="studio-canvas" style={{ transform: `scale(${zoom})`, transformOrigin: "0 0" }}>
                <svg className="studio-edges-svg" width={2600} height={1200}>
                  <defs>
                    <marker id="studio-arrow-slate" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#94a3b8" /></marker>
                    <marker id="studio-arrow-green" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#16a34a" /></marker>
                    <marker id="studio-arrow-red" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#dc2626" /></marker>
                    <marker id="studio-arrow-purple" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#7c3aed" /></marker>
                    <marker id="studio-arrow-blue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#2563eb" /></marker>
                    <marker id="studio-arrow-teal" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#0f766e" /></marker>
                  </defs>
                  {edges.map((edge) => {
                    const a = nodes.find((n) => n.id === edge.source);
                    const b = nodes.find((n) => n.id === edge.target);
                    if (!a || !b) return null;
                    const stroke = edgeColor(edge.source_handle);
                    const markerId =
                      edge.source_handle === "true" ? "studio-arrow-green"
                        : edge.source_handle === "false" ? "studio-arrow-red"
                          : edge.source_handle === "case_1" ? "studio-arrow-purple"
                            : edge.source_handle === "case_2" ? "studio-arrow-blue"
                              : "studio-arrow-slate";
                    const d = edgePath(a, b, edge.source_handle);
                    return (
                      <g key={edge.id} onClick={(ev) => { ev.stopPropagation(); deleteEdge(edge.id); }} style={{ cursor: "pointer" }}>
                        <path d={d} fill="none" stroke="transparent" strokeWidth={14} style={{ pointerEvents: "stroke" }}>
                          <title>{edge.source_handle && edge.source_handle !== "out" ? `Branch: ${edge.source_handle} — click to remove` : "Click to remove connection"}</title>
                        </path>
                        <path d={d} className="studio-edge" style={{ stroke }} markerEnd={`url(#${markerId})`} />
                      </g>
                    );
                  })}
                  {connectingFrom && pointerPos && (() => {
                    const src = nodes.find((n) => n.id === connectingFrom.id);
                    if (!src) return null;
                    const hs = outputHandlesFor(src.type);
                    const h = hs.find((x) => x.id === connectingFrom.handle) ?? hs[0];
                    const x1 = src.x + NODE_W;
                    const y1 = src.y + (NODE_H * h.yPct) / 100;
                    const dx = Math.max(50, Math.abs(pointerPos.x - x1) * 0.5);
                    return (
                      <path
                        d={`M ${x1} ${y1} C ${x1 + dx} ${y1}, ${pointerPos.x - dx} ${pointerPos.y}, ${pointerPos.x} ${pointerPos.y}`}
                        fill="none"
                        stroke="#0f766e"
                        strokeWidth={2.6}
                        strokeDasharray="6 5"
                        markerEnd="url(#studio-arrow-teal)"
                      />
                    );
                  })()}
                </svg>

                {nodes.map((node) => {
                  const meta = catalogMap.get(node.type);
                  const st = pinnedData[node.id] !== undefined ? "pinned" : nodeStatuses[node.id] ?? "";
                  const outHandles = outputHandlesFor(node.type);
                  const isDropTarget = Boolean(connectingFrom && connectingFrom.id !== node.id);
                  return (
                    <div
                      key={node.id}
                      className={`studio-node ${selectedNodeId === node.id ? "is-selected" : ""} ${isDropTarget && hoverTargetId === node.id ? "is-drop-target" : ""} st-${statusClass(st)}`}
                      style={{ left: node.x, top: node.y, width: NODE_W, height: NODE_H }}
                      onMouseEnter={() => { if (isDropTarget) setHoverTargetId(node.id); }}
                      onMouseLeave={() => { if (hoverTargetId === node.id) setHoverTargetId(null); }}
                      onMouseUp={(ev) => {
                        if (isDropTarget) {
                          ev.stopPropagation();
                          handlePortConnect(node.id);
                        }
                      }}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        if (isDropTarget) {
                          handlePortConnect(node.id);
                          return;
                        }
                        setSelectedNodeId(node.id);
                        setNodeTestOutput(null);
                      }}
                      onMouseDown={(ev) => {
                        if ((ev.target as HTMLElement).closest(".studio-port") || connectingFrom) return;
                        dragRef.current = { id: node.id, startX: ev.clientX, startY: ev.clientY, origX: node.x, origY: node.y };
                      }}
                    >
                      <button
                        type="button"
                        className={`studio-port in ${isDropTarget ? "is-ready" : ""}`}
                        title="Drop or click here to connect input"
                        onMouseUp={(ev) => { ev.stopPropagation(); handlePortConnect(node.id); }}
                        onClick={(ev) => { ev.stopPropagation(); handlePortConnect(node.id); }}
                      />
                      <div className="studio-node-bar" style={{ background: meta?.color ?? "#0f766e" }} />
                      <div className="studio-node-body">
                        <div className="studio-node-top">
                          <strong>{node.label}</strong>
                          {pinnedData[node.id] !== undefined && <Pin size={12} className="studio-pin-icon" />}
                        </div>
                        <small>{meta?.label ?? node.type}{st ? ` · ${st}` : ""}</small>
                      </div>
                      {outHandles.map((h) => {
                        const isActive = connectingFrom?.id === node.id && connectingFrom?.handle === h.id;
                        return (
                          <button
                            key={h.id}
                            type="button"
                            className={`studio-port out ${h.label ? "has-label" : ""} ${isActive ? "is-active" : ""}`}
                            style={{ top: `${h.yPct}%`, borderColor: h.color }}
                            title={h.label ? `Drag from '${h.id}' to any node` : "Drag or click to draw arrow to any node (unlimited fan-out)"}
                            onMouseDown={(ev) => {
                              ev.stopPropagation();
                              ev.preventDefault();
                              if (canvasRef.current) {
                                const rect = canvasRef.current.getBoundingClientRect();
                                setPointerPos({ x: (ev.clientX - rect.left) / zoom, y: (ev.clientY - rect.top) / zoom });
                              }
                              setConnectingFrom({ id: node.id, handle: h.id });
                            }}
                            onClick={(ev) => {
                              ev.stopPropagation();
                            }}
                          >
                            {h.label}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
              {connectingFrom && <div className="studio-connect-hint">Drop or click on any target node to connect (Esc or click blank canvas to cancel).</div>}
            </div>

            {selectedNode && (
              <aside className="studio-inspector" aria-label="Node configuration">
                <div className="studio-inspector-head">
                  <div>
                    <strong>{selectedNode.label}</strong>
                    <small>{selectedNode.id} · {selectedNode.type}</small>
                  </div>
                  <div style={{ display: "flex", gap: 4 }}>
                    <button type="button" className="icon-button" onClick={duplicateSelectedNode} title="Duplicate node"><Copy size={14} /></button>
                    <button type="button" className="icon-button" onClick={() => deleteNode(selectedNode.id)} title="Delete node"><Trash2 size={15} /></button>
                  </div>
                </div>

                <label className="hub-field">
                  <span>Label</span>
                  <input value={selectedNode.label} onChange={(e) => updateSelectedNode({ label: e.target.value })} />
                </label>

                <div className="studio-inspector-fields">
                  {selectedNode.type === "ai_agent" && (
                    <>
                      <label className="hub-field">
                        <span>Model provider</span>
                        <select value={String(selectedNode.config.provider ?? "auto")} onChange={(e) => updateSelectedConfig("provider", e.target.value)}>
                          <option value="auto">Auto (CHIRO Router / Local Ollama)</option>
                          <option value="ollama">Local Ollama only</option>
                        </select>
                      </label>
                      <label className="hub-field">
                        <span>Model override (optional)</span>
                        <input value={String(selectedNode.config.model ?? "")} onChange={(e) => updateSelectedConfig("model", e.target.value)} placeholder="Leave blank for auto" />
                      </label>
                      <label className="hub-field">
                        <span>System prompt</span>
                        <textarea rows={2} value={String(selectedNode.config.system_prompt ?? "")} onChange={(e) => updateSelectedConfig("system_prompt", e.target.value)} />
                      </label>
                      <label className="hub-field">
                        <span>Prompt (use &#123;&#123;prev.output&#125;&#125;)</span>
                        <textarea rows={4} value={String(selectedNode.config.prompt ?? "")} onChange={(e) => updateSelectedConfig("prompt", e.target.value)} />
                      </label>
                      <label className="hub-toggle-row">
                        <span style={{ fontSize: 12.5 }}>Include CHIRO Memory</span>
                        <span className="hub-switch small">
                          <input type="checkbox" checked={selectedNode.config.use_memory !== false} onChange={(e) => updateSelectedConfig("use_memory", e.target.checked)} />
                          <span className="hub-switch-track" />
                        </span>
                      </label>
                    </>
                  )}

                  {selectedNode.type === "schedule_trigger" && (
                    <>
                      <label className="hub-field">
                        <span>Schedule mode</span>
                        <select value={String(selectedNode.config.mode ?? "interval")} onChange={(e) => updateSelectedConfig("mode", e.target.value)}>
                          <option value="interval">Every N minutes</option>
                          <option value="daily">Daily at specific time (UTC)</option>
                        </select>
                      </label>
                      {selectedNode.config.mode === "daily" ? (
                        <label className="hub-field">
                          <span>Daily time (HH:MM UTC)</span>
                          <input value={String(selectedNode.config.daily_time ?? "09:00")} onChange={(e) => updateSelectedConfig("daily_time", e.target.value)} />
                        </label>
                      ) : (
                        <label className="hub-field">
                          <span>Interval (minutes)</span>
                          <input type="number" min={1} max={10080} value={Number(selectedNode.config.interval_minutes ?? 60)} onChange={(e) => updateSelectedConfig("interval_minutes", Number(e.target.value))} />
                        </label>
                      )}
                    </>
                  )}

                  {selectedNode.type === "manual_trigger" && (
                    <label className="hub-field">
                      <span>Sample input JSON</span>
                      <textarea rows={3} value={String(selectedNode.config.sample_input ?? "{}")} onChange={(e) => updateSelectedConfig("sample_input", e.target.value)} />
                    </label>
                  )}

                  {selectedNode.type === "http_request" && (
                    <>
                      <label className="hub-field">
                        <span>Method</span>
                        <select value={String(selectedNode.config.method ?? "GET")} onChange={(e) => updateSelectedConfig("method", e.target.value)}>
                          <option>GET</option><option>POST</option><option>PUT</option><option>PATCH</option><option>DELETE</option>
                        </select>
                      </label>
                      <label className="hub-field">
                        <span>URL</span>
                        <input value={String(selectedNode.config.url ?? "")} onChange={(e) => updateSelectedConfig("url", e.target.value)} placeholder="https://..." />
                      </label>
                      <label className="hub-field">
                        <span>Headers (JSON)</span>
                        <textarea rows={2} value={String(selectedNode.config.headers_json ?? "{}")} onChange={(e) => updateSelectedConfig("headers_json", e.target.value)} />
                      </label>
                      <label className="hub-field">
                        <span>Body</span>
                        <textarea rows={3} value={String(selectedNode.config.body ?? "")} onChange={(e) => updateSelectedConfig("body", e.target.value)} />
                      </label>
                    </>
                  )}

                  {selectedNode.type === "browser_fetch" && (
                    <label className="hub-field">
                      <span>Web URL</span>
                      <input value={String(selectedNode.config.url ?? "")} onChange={(e) => updateSelectedConfig("url", e.target.value)} placeholder="https://example.com" />
                    </label>
                  )}

                  {(selectedNode.type === "email_send" || selectedNode.type === "whatsapp_send" || selectedNode.type === "telegram_send" || selectedNode.type === "slack_webhook" || selectedNode.type === "http_request") && (
                    <label className="hub-field">
                      <span>Credential (Connections tab)</span>
                      <select value={String(selectedNode.config.credential_id ?? "")} onChange={(e) => updateSelectedConfig("credential_id", e.target.value)}>
                        <option value="">None</option>
                        {credentials.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.provider})</option>)}
                      </select>
                    </label>
                  )}

                  {selectedNode.type === "email_send" && (
                    <>
                      <label className="hub-field"><span>To email</span><input value={String(selectedNode.config.to ?? "")} onChange={(e) => updateSelectedConfig("to", e.target.value)} placeholder="you@example.com" /></label>
                      <label className="hub-field"><span>Subject</span><input value={String(selectedNode.config.subject ?? "")} onChange={(e) => updateSelectedConfig("subject", e.target.value)} /></label>
                      <label className="hub-field"><span>Body</span><textarea rows={3} value={String(selectedNode.config.body ?? "")} onChange={(e) => updateSelectedConfig("body", e.target.value)} /></label>
                    </>
                  )}

                  {selectedNode.type === "whatsapp_send" && (
                    <>
                      <label className="hub-field"><span>Phone number (with country code)</span><input value={String(selectedNode.config.phone_number ?? "")} onChange={(e) => updateSelectedConfig("phone_number", e.target.value)} placeholder="919876543210" /></label>
                      <label className="hub-field"><span>Message</span><textarea rows={3} value={String(selectedNode.config.message ?? "")} onChange={(e) => updateSelectedConfig("message", e.target.value)} /></label>
                    </>
                  )}

                  {selectedNode.type === "telegram_send" && (
                    <>
                      <label className="hub-field"><span>Chat ID</span><input value={String(selectedNode.config.chat_id ?? "")} onChange={(e) => updateSelectedConfig("chat_id", e.target.value)} /></label>
                      <label className="hub-field"><span>Message</span><textarea rows={3} value={String(selectedNode.config.message ?? "")} onChange={(e) => updateSelectedConfig("message", e.target.value)} /></label>
                    </>
                  )}

                  {selectedNode.type === "slack_webhook" || selectedNode.type === "discord_webhook" ? (
                    <>
                      <label className="hub-field"><span>Webhook URL</span><input value={String(selectedNode.config.webhook_url ?? "")} onChange={(e) => updateSelectedConfig("webhook_url", e.target.value)} placeholder="https://..." /></label>
                      <label className="hub-field"><span>Message</span><textarea rows={3} value={String(selectedNode.config.message ?? "")} onChange={(e) => updateSelectedConfig("message", e.target.value)} /></label>
                    </>
                  ) : null}

                  {selectedNode.type === "ai_extractor" && (
                    <>
                      <label className="hub-field"><span>Fields to extract (comma-separated)</span><input value={String(selectedNode.config.fields ?? "name, email, intent, summary")} onChange={(e) => updateSelectedConfig("fields", e.target.value)} /></label>
                      <label className="hub-field"><span>Input text</span><textarea rows={3} value={String(selectedNode.config.input_text ?? "")} onChange={(e) => updateSelectedConfig("input_text", e.target.value)} /></label>
                    </>
                  )}

                  {selectedNode.type === "ai_summarizer" && (
                    <>
                      <label className="hub-field"><span>Summary style</span><input value={String(selectedNode.config.style ?? "3 concise bullet points")} onChange={(e) => updateSelectedConfig("style", e.target.value)} /></label>
                      <label className="hub-field"><span>Input text</span><textarea rows={3} value={String(selectedNode.config.input_text ?? "")} onChange={(e) => updateSelectedConfig("input_text", e.target.value)} /></label>
                    </>
                  )}

                  {selectedNode.type === "switch" && (
                    <>
                      <label className="hub-field"><span>Value to route</span><input value={String(selectedNode.config.value ?? "")} onChange={(e) => updateSelectedConfig("value", e.target.value)} /></label>
                      <label className="hub-field"><span>Case 1 contains</span><input value={String(selectedNode.config.case_1 ?? "")} onChange={(e) => updateSelectedConfig("case_1", e.target.value)} /></label>
                      <label className="hub-field"><span>Case 2 contains</span><input value={String(selectedNode.config.case_2 ?? "")} onChange={(e) => updateSelectedConfig("case_2", e.target.value)} /></label>
                    </>
                  )}

                  {selectedNode.type === "rss_read" && (
                    <>
                      <label className="hub-field"><span>RSS / Atom URL</span><input value={String(selectedNode.config.url ?? "")} onChange={(e) => updateSelectedConfig("url", e.target.value)} /></label>
                      <label className="hub-field"><span>Max items</span><input type="number" min={1} max={20} value={Number(selectedNode.config.limit ?? 5)} onChange={(e) => updateSelectedConfig("limit", Number(e.target.value))} /></label>
                    </>
                  )}

                  {selectedNode.type === "library_save" && (
                    <>
                      <label className="hub-field"><span>Filename</span><input value={String(selectedNode.config.filename ?? "automation-output.txt")} onChange={(e) => updateSelectedConfig("filename", e.target.value)} /></label>
                      <label className="hub-field"><span>Content</span><textarea rows={3} value={String(selectedNode.config.content ?? "")} onChange={(e) => updateSelectedConfig("content", e.target.value)} /></label>
                    </>
                  )}

                  {(selectedNode.type === "split_items" || selectedNode.type === "filter" || selectedNode.type === "json_parse" || selectedNode.type === "csv_parse" || selectedNode.type === "set_fields" || selectedNode.type === "stop_error") && (
                    <label className="hub-field">
                      <span>{selectedNode.type === "set_fields" ? "Fields JSON" : selectedNode.type === "stop_error" ? "Error message" : "Input"}</span>
                      <textarea
                        rows={3}
                        value={String(selectedNode.config[selectedNode.type === "set_fields" ? "fields_json" : selectedNode.type === "stop_error" ? "message" : "input"] ?? "")}
                        onChange={(e) => updateSelectedConfig(selectedNode.type === "set_fields" ? "fields_json" : selectedNode.type === "stop_error" ? "message" : "input", e.target.value)}
                      />
                    </label>
                  )}
                  {selectedNode.type === "filter" && (
                    <label className="hub-field"><span>Keep lines containing</span><input value={String(selectedNode.config.contains ?? "")} onChange={(e) => updateSelectedConfig("contains", e.target.value)} /></label>
                  )}
                  {selectedNode.type === "json_parse" && (
                    <label className="hub-field"><span>Field path (optional)</span><input value={String(selectedNode.config.field_path ?? "")} onChange={(e) => updateSelectedConfig("field_path", e.target.value)} placeholder="e.g. data.email" /></label>
                  )}

                  {selectedNode.type === "mcp_tool" && (
                    <>
                      <label className="hub-field"><span>MCP Tool ID (from /plugins)</span><input value={String(selectedNode.config.tool_id ?? "")} onChange={(e) => updateSelectedConfig("tool_id", e.target.value)} placeholder="e.g. filesystem.read_file" /></label>
                      <label className="hub-field"><span>Arguments JSON</span><textarea rows={3} value={String(selectedNode.config.arguments_json ?? "{}")} onChange={(e) => updateSelectedConfig("arguments_json", e.target.value)} /></label>
                    </>
                  )}

                  {selectedNode.type === "if_condition" && (
                    <>
                      <label className="hub-field"><span>Value</span><input value={String(selectedNode.config.left ?? "")} onChange={(e) => updateSelectedConfig("left", e.target.value)} /></label>
                      <label className="hub-field">
                        <span>Operator</span>
                        <select value={String(selectedNode.config.operator ?? "contains")} onChange={(e) => updateSelectedConfig("operator", e.target.value)}>
                          <option value="contains">contains</option><option value="equals">equals</option><option value="not_equals">not equals</option><option value="not_empty">not empty</option><option value="gt">greater than</option><option value="lt">less than</option>
                        </select>
                      </label>
                      <label className="hub-field"><span>Compare to</span><input value={String(selectedNode.config.right ?? "")} onChange={(e) => updateSelectedConfig("right", e.target.value)} /></label>
                    </>
                  )}

                  {(selectedNode.type === "transform" || selectedNode.type === "approval_gate") && (
                    <label className="hub-field">
                      <span>{selectedNode.type === "transform" ? "Template" : "Approval message"}</span>
                      <textarea rows={4} value={String(selectedNode.config[selectedNode.type === "transform" ? "template" : "message"] ?? "")} onChange={(e) => updateSelectedConfig(selectedNode.type === "transform" ? "template" : "message", e.target.value)} />
                    </label>
                  )}

                  {selectedNode.type === "delay" && (
                    <label className="hub-field"><span>Wait seconds (max 30s)</span><input type="number" min={0} max={30} value={Number(selectedNode.config.seconds ?? 2)} onChange={(e) => updateSelectedConfig("seconds", Number(e.target.value))} /></label>
                  )}

                  {(selectedNode.type === "memory_read" || selectedNode.type === "memory_write") && (
                    <>
                      <label className="hub-field">
                        <span>Scope</span>
                        <select value={String(selectedNode.config.scope ?? "automations")} onChange={(e) => updateSelectedConfig("scope", e.target.value)}>
                          <option value="automations">automations</option><option value="all">all</option><option value="chat">chat</option><option value="research">research</option><option value="coder">coder</option><option value="computer">computer</option>
                        </select>
                      </label>
                      {selectedNode.type === "memory_write" && (
                        <label className="hub-field"><span>Memory text</span><textarea rows={3} value={String(selectedNode.config.text ?? "")} onChange={(e) => updateSelectedConfig("text", e.target.value)} /></label>
                      )}
                    </>
                  )}

                  {selectedNode.type === "ai_router" && (
                    <>
                      <label className="hub-field"><span>Categories (comma-separated)</span><input value={String(selectedNode.config.categories ?? "lead, support, spam")} onChange={(e) => updateSelectedConfig("categories", e.target.value)} /></label>
                      <label className="hub-field"><span>Input text</span><textarea rows={3} value={String(selectedNode.config.input_text ?? "")} onChange={(e) => updateSelectedConfig("input_text", e.target.value)} /></label>
                    </>
                  )}

                  <div className="studio-retry-row">
                    <label className="hub-field"><span>Retries</span><input type="number" min={0} max={5} value={selectedNode.retries ?? 1} onChange={(e) => updateSelectedNode({ retries: Number(e.target.value) })} /></label>
                    <label className="hub-field"><span>Timeout (s)</span><input type="number" min={1} max={60} value={selectedNode.timeout_seconds ?? 20} onChange={(e) => updateSelectedNode({ timeout_seconds: Number(e.target.value) })} /></label>
                  </div>
                </div>

                <div className="studio-inspector-actions">
                  <button type="button" className="secondary-button" disabled={testingNode} onClick={() => void handleTestNode(true)}>
                    {testingNode ? <LoaderCircle size={13} className="spin" /> : <Play size={13} />} Test node
                  </button>
                  <button type="button" className="secondary-button" onClick={togglePinNode}>
                    <Pin size={13} /> {pinnedData[selectedNode.id] !== undefined ? "Unpin" : "Pin data"}
                  </button>
                </div>

                {nodeTestOutput && (
                  <pre className={`studio-output-pre is-${nodeTestOutput.status === "error" ? "err" : "ok"}`}>
                    {nodeTestOutput.error ? nodeTestOutput.error : JSON.stringify(nodeTestOutput.output, null, 2)}
                  </pre>
                )}
              </aside>
            )}
          </div>
        </div>
      )}

      {tab === "workflows" && (() => {
        const savedWorkflows = workflows.filter((wf) => !wf.active);
        return (
          <div className="studio-grid">
            {!savedWorkflows.length ? (
              <div className="hub-empty">
                <div className="hub-empty-icon"><Workflow size={22} /></div>
                <h3>No saved/paused workflows</h3>
                <p>Workflows that are currently active 24/7 appear in the Executions tab. Create a new draft here or pause an active one.</p>
                <div className="hub-empty-actions">
                  <button type="button" className="primary-button" onClick={resetNewWorkflow}>Create workflow</button>
                  {workflows.some((w) => w.active) && (
                    <button type="button" className="secondary-button" onClick={() => setTab("executions")}>View active</button>
                  )}
                </div>
              </div>
            ) : savedWorkflows.map((wf) => (
              <article key={wf.id} className="studio-card" style={{ cursor: "pointer" }} onClick={() => openWorkflow(wf)}>
                <div className="studio-card-head">
                  <strong>{wf.name}</strong>
                  <label className="hub-switch small" title="Activate 24/7 (moves to Executions)" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={wf.active} onChange={async (e) => {
                      const updated = await updateStudioWorkflow(wf.id, { active: e.target.checked });
                      setWorkflows((cur) => cur.map((w) => (w.id === wf.id ? updated : w)));
                      showToast("ok", updated.active ? `"${updated.name}" is now active (see Executions).` : `"${updated.name}" paused.`);
                    }} />
                    <span className="hub-switch-track" />
                  </label>
                </div>
                <p>{wf.description || `${wf.nodes.length} nodes · ${wf.edges.length} connections`}</p>
                <div className="studio-card-meta">
                  <span className="hub-tag"><Zap size={11} /> {wf.trigger_type}</span>
                  <span className={`studio-chip st-${statusClass(wf.last_status)}`}>{wf.last_status ?? "never run"}</span>
                  <small>Paused · v{wf.version}</small>
                </div>
                <div className="studio-card-actions" onClick={(e) => e.stopPropagation()}>
                  <button type="button" className="primary-button" onClick={() => openWorkflow(wf)}>Open</button>
                  <button type="button" className="secondary-button" onClick={async () => {
                    const r = await runStudioWorkflow(wf.id, {}, false);
                    setRuns((cur) => [r, ...cur]);
                    setSelectedRunId(r.id);
                    setTab("executions");
                  }}><Play size={13} /> Run</button>
                  <button type="button" className="secondary-button" onClick={async () => {
                    await deleteStudioWorkflow(wf.id);
                    setWorkflows((cur) => cur.filter((w) => w.id !== wf.id));
                    if (activeWfId === wf.id) setActiveWfId(null);
                    showToast("ok", `Deleted "${wf.name}".`);
                  }}><Trash2 size={13} /></button>
                </div>
              </article>
            ))}
          </div>
        );
      })()}

      {tab === "executions" && (() => {
        const activeWorkflows = workflows.filter((wf) => wf.active);
        const activeWfIds = new Set(activeWorkflows.map((wf) => wf.id));
        const liveRuns = runs.filter((r) => r.status === "running" || r.status === "waiting");
        // Show one entry per paused/deleted workflow; never repeat active workflow runs in History.
        const seenHistory = new Set<string>();
        const historyRuns = runs.filter((r) => {
          if (r.status === "running" || r.status === "waiting") return false;
          if (r.workflow_id && activeWfIds.has(r.workflow_id)) return false;
          const key = r.workflow_id || r.workflow_name;
          if (seenHistory.has(key)) return false;
          seenHistory.add(key);
          return true;
        });
        return (
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <section className="studio-card">
              <div className="studio-card-head">
                <div>
                  <strong>Active</strong>
                  <small style={{ display: "block", color: "#6b7280", fontSize: 12 }}>Currently running automations. Click Pause to move one back to Workflows and History.</small>
                </div>
              </div>
              {!activeWorkflows.length && !liveRuns.length ? (
                <div className="hub-inline-empty"><Play size={14} /> No active automations right now.</div>
              ) : (
                <div className="studio-grid">
                  {activeWorkflows.map((wf) => (
                    <article key={wf.id} className="studio-card" style={{ background: "#f0fdfa", borderColor: "#99f6e4", cursor: "pointer" }} onClick={() => openWorkflow(wf)}>
                      <div className="studio-card-head">
                        <strong>{wf.name}</strong>
                        <span className="studio-chip st-ok">{wf.trigger_type === "schedule" ? "Scheduled" : wf.trigger_type === "webhook" ? "Listening" : "Active"}</span>
                      </div>
                      <p>{wf.description || `${wf.nodes.length} nodes`}</p>
                      <div className="studio-card-actions" onClick={(e) => e.stopPropagation()}>
                        <button type="button" className="primary-button" onClick={() => openWorkflow(wf)}>Open</button>
                        <button type="button" className="secondary-button" onClick={async () => {
                          const r = await runStudioWorkflow(wf.id, {}, false);
                          setRuns((cur) => [r, ...cur]);
                          showToast("ok", `Triggered "${wf.name}".`);
                        }}><Play size={13} /> Run</button>
                        <button type="button" className="secondary-button" onClick={async () => {
                          const updated = await updateStudioWorkflow(wf.id, { active: false });
                          setWorkflows((cur) => cur.map((w) => (w.id === wf.id ? updated : w)));
                          showToast("ok", `Paused "${wf.name}" — moved to Workflows.`);
                        }}>Pause</button>
                      </div>
                    </article>
                  ))}
                  {liveRuns.map((r) => (
                    <article key={r.id} className="studio-card" style={{ borderColor: "#fde68a", background: "#fffbeb" }}>
                      <div className="studio-card-head">
                        <strong>{r.workflow_name}</strong>
                        <span className="studio-chip st-warn">{r.status}</span>
                      </div>
                      <p>{r.workflow_description || "Waiting for your decision."}</p>
                      <div className="studio-card-actions">
                        <button type="button" className="secondary-button" onClick={() => openRunInBuilder(r)}>Open</button>
                        {r.status === "waiting" && (
                          <>
                            <button type="button" className="primary-button" onClick={() => void handleDecision(r.id, "approve")}><Check size={14} /> Approve</button>
                            <button type="button" className="secondary-button" onClick={() => void handleDecision(r.id, "reject")}><ShieldAlert size={14} /> Reject</button>
                          </>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            <section className="studio-card">
              <div className="studio-card-head">
                <div>
                  <strong>History</strong>
                  <small style={{ display: "block", color: "#6b7280", fontSize: 12 }}>Past and deleted workflows. Click any item to open it in Builder.</small>
                </div>
                {historyRuns.length > 0 && (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={async () => {
                      await clearStudioHistory();
                      setRuns((cur) => cur.filter((r) => r.status === "running" || r.status === "waiting"));
                      setSelectedRunId(null);
                      showToast("ok", "History cleared.");
                    }}
                  >
                    <Trash2 size={13} /> Clear history
                  </button>
                )}
              </div>
              {!historyRuns.length ? (
                <div className="hub-inline-empty"><History size={15} /> History is empty.</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {historyRuns.map((r) => (
                    <div
                      key={r.id}
                      role="button"
                      tabIndex={0}
                      className="studio-exec-row"
                      style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}
                      onClick={() => openRunInBuilder(r)}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") openRunInBuilder(r); }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <strong>{r.workflow_name}</strong>
                          {r.dry_run && <span className="studio-chip st-warn">Simulated</span>}
                          {r.workflow_deleted && <span className="studio-chip st-skip">Deleted</span>}
                        </div>
                        <small style={{ display: "block", color: "#6b7280", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {r.workflow_description || `Saved snapshot · ${fmtWhen(r.started_at)}`}
                        </small>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                        <small style={{ color: "#9ca3af", fontSize: 11.5 }}>{fmtWhen(r.started_at)}</small>
                        <button type="button" className="secondary-button" onClick={() => openRunInBuilder(r)}>Open</button>
                        <button
                          type="button"
                          className="icon-button"
                          title="Delete workflow and history"
                          onClick={() => setPendingDeleteRun(r)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        );
      })()}

      {tab === "connections" && (
        <div className="studio-conn-grid">
          <form className="studio-card" onSubmit={(e) => void handleSaveCredential(e)}>
            <div className="studio-card-head"><strong>Add integration credential</strong><span className="hub-tag">Encrypted</span></div>
            <div className="studio-quick-conns" aria-label="Quick provider presets">
              {QUICK_CONNECTIONS.map((q) => (
                <button
                  key={q.name}
                  type="button"
                  className={`studio-quick-chip ${credName === q.name ? "active" : ""}`}
                  onClick={() => {
                    setCredName(q.name);
                    setCredProvider(q.provider);
                    setCredConfigText(q.config);
                  }}
                >
                  {q.name}
                </button>
              ))}
            </div>
            <label className="hub-field"><span>Name</span><input required value={credName} onChange={(e) => setCredName(e.target.value)} placeholder="e.g. Gmail API / SMTP" /></label>
            <label className="hub-field">
              <span>Provider</span>
              <select value={credProvider} onChange={(e) => {
                const p = e.target.value as StudioCredential["provider"];
                setCredProvider(p);
                if (p === "smtp") setCredConfigText('{"host":"smtp.gmail.com","port":587,"username":"","from_email":""}');
                else if (p === "whatsapp") setCredConfigText('{"phone_number_id":"","webhook_url":""}');
                else if (p === "slack") setCredConfigText('{"webhook_url":"https://hooks.slack.com/services/..."}');
                else if (p === "discord") setCredConfigText('{"webhook_url":"https://discord.com/api/webhooks/..."}');
                else if (p === "api_key") setCredConfigText('{"header_name":"X-API-Key"}');
                else setCredConfigText("{}");
              }}>
                <option value="smtp">Gmail / Email (SMTP)</option>
                <option value="whatsapp">WhatsApp (Cloud API / Webhook)</option>
                <option value="telegram">Telegram Bot Token</option>
                <option value="slack">Slack Webhook</option>
                <option value="discord">Discord Webhook</option>
                <option value="http_bearer">HTTP Bearer Token (Stripe / Sheets / GitHub)</option>
                <option value="api_key">Custom API Key (Razorpay / Shopify)</option>
              </select>
            </label>
            <label className="hub-field"><span>Config (non-secret JSON)</span><textarea rows={3} value={credConfigText} onChange={(e) => setCredConfigText(e.target.value)} /></label>
            <label className="hub-field"><span>API Key / App Password / Token (stored encrypted)</span><input type="password" value={credSecret} onChange={(e) => setCredSecret(e.target.value)} placeholder={QUICK_CONNECTIONS.find((q) => q.name === credName)?.hint ?? "••••••••"} /></label>
            <button type="submit" className="primary-button" disabled={savingCred}>{savingCred ? <LoaderCircle size={14} className="spin" /> : <Save size={14} />} Save connection</button>
          </form>

          <div className="studio-card">
            <div className="studio-card-head"><strong>Saved connections</strong><small>{credentials.length} saved</small></div>
            {!credentials.length ? (
              <div className="hub-inline-empty"><KeyRound size={15} /> No credentials saved yet.</div>
            ) : (
              <ul className="hub-fact-list">
                {credentials.map((c) => (
                  <li key={c.id}>
                    <div>
                      <strong>{c.name}</strong>{" "}
                      <span className="hub-tag">{c.provider}</span>{" "}
                      <small style={{ color: "#6b7280" }}>{c.has_secret ? "secret stored" : "no secret"}</small>
                    </div>
                    <button type="button" className="icon-button" onClick={async () => {
                      await deleteStudioCredential(c.id);
                      setCredentials((cur) => cur.filter((x) => x.id !== c.id));
                      showToast("ok", `Deleted "${c.name}".`);
                    }} title="Delete"><Trash2 size={14} /></button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {pendingDeleteRun && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-history-title"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 80,
            background: "rgba(17, 24, 39, 0.45)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
          onClick={() => { if (!deletingRun) setPendingDeleteRun(null); }}
        >
          <div
            className="studio-card"
            style={{ width: "100%", maxWidth: 420, padding: 20, gap: 14, boxShadow: "0 20px 50px rgba(0,0,0,0.18)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <ShieldAlert size={20} style={{ color: "#dc2626", flexShrink: 0 }} />
              <strong id="delete-history-title" style={{ fontSize: 15 }}>Delete workflow &amp; history?</strong>
            </div>
            <p style={{ margin: 0, fontSize: 13.5, color: "#374151", lineHeight: 1.5 }}>
              {pendingDeleteRun.workflow_id && !pendingDeleteRun.workflow_deleted
                ? `If you delete "${pendingDeleteRun.workflow_name}" from History, it will also be permanently deleted from Workflows along with all its saved runs.`
                : `This will permanently remove all saved history snapshots for "${pendingDeleteRun.workflow_name}".`}
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button
                type="button"
                className="secondary-button"
                disabled={deletingRun}
                onClick={() => setPendingDeleteRun(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary-button"
                style={{ background: "#dc2626", borderColor: "#dc2626" }}
                disabled={deletingRun}
                onClick={async () => {
                  const r = pendingDeleteRun;
                  setDeletingRun(true);
                  try {
                    await deleteStudioRun(r.id, true);
                    const key = r.workflow_id || r.workflow_name;
                    setRuns((cur) => cur.filter((x) => (x.workflow_id || x.workflow_name) !== key));
                    if (r.workflow_id) {
                      setWorkflows((cur) => cur.filter((w) => w.id !== r.workflow_id));
                      if (activeWfId === r.workflow_id) setActiveWfId(null);
                    }
                    if (selectedRunId === r.id) setSelectedRunId(null);
                    showToast("ok", `Deleted "${r.workflow_name}".`);
                    setPendingDeleteRun(null);
                  } catch (err) {
                    showToast("err", err instanceof Error ? err.message : "Could not delete workflow.");
                  } finally {
                    setDeletingRun(false);
                  }
                }}
              >
                {deletingRun ? "Deleting…" : "Delete permanently"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
