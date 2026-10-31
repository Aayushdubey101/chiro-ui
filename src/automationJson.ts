import { asRecord } from "./types";

export interface DraftNode { id: string; name: string; type: string; typeVersion: number; position: [number, number]; parameters: Record<string, unknown> }
export interface DraftWorkflow { name: string; nodes: DraftNode[]; connections: Record<string, unknown> }

const TYPE_VERSIONS: Record<string, number> = {
  "n8n-nodes-base.webhook": 2, "n8n-nodes-base.scheduleTrigger": 1.2, "n8n-nodes-base.manualTrigger": 1, "n8n-nodes-base.httpRequest": 4.2,
  "n8n-nodes-base.set": 3.4, "n8n-nodes-base.if": 2.2, "n8n-nodes-base.code": 2, "n8n-nodes-base.respondToWebhook": 1.1,
  "n8n-nodes-base.emailSend": 2.1, "n8n-nodes-base.slack": 2.3, "n8n-nodes-base.googleSheets": 4.5,
};
const TYPE_RE = /^(n8n-nodes-base|@n8n\/n8n-nodes-langchain)\.[A-Za-z0-9]+$/;
export const MAX_NODES = 40;

export const BUILDER_PROMPT = `You are an n8n workflow builder. Reply with one short sentence, then ONE \`\`\`json block holding a complete n8n workflow: {"name":string,"nodes":[{"name":string,"type":string,"typeVersion":number,"parameters":{}}],"connections":{}}.
Allowed types (typeVersion): ${Object.entries(TYPE_VERSIONS).map(([t, v]) => `${t} (${v})`).join(", ")}.
connections format: {"Node A":{"main":[[{"node":"Node B","type":"main","index":0}]]}}. Start with exactly one trigger node.
Never include credentials, API keys or secrets: the user adds them inside n8n afterwards.`;

/** Pulls the JSON object out of a model reply (fenced block first, then the outermost braces). */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)?.[1];
  const candidate = fenced ?? (text.includes("{") ? text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1) : "");
  if (!candidate.trim()) return null;
  try { return JSON.parse(candidate); } catch { return null; }
}

/** Validates and normalises a model-written workflow. Returns an error string instead of throwing. Credentials are always stripped. */
export function normalizeWorkflow(value: unknown): DraftWorkflow | string {
  const raw = asRecord(value);
  const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : [];
  if (!rawNodes.length) return "The reply had no nodes.";
  if (rawNodes.length > MAX_NODES) return `Too many nodes (max ${MAX_NODES}).`;
  const names = new Set<string>();
  const nodes: DraftNode[] = [];
  for (const [i, item] of rawNodes.entries()) {
    const n = asRecord(item);
    const type = typeof n.type === "string" ? n.type : "";
    if (!TYPE_RE.test(type)) return `Node ${i + 1} has an unsupported type “${type || "missing"}”.`;
    let name = typeof n.name === "string" && n.name.trim() ? n.name.trim().slice(0, 60) : type.split(".").pop() ?? "Node";
    while (names.has(name)) name = `${name} ${i + 1}`;
    names.add(name);
    const pos = Array.isArray(n.position) && n.position.length === 2 && n.position.every((p) => typeof p === "number") ? [n.position[0], n.position[1]] as [number, number] : [i * 240, 0] as [number, number];
    nodes.push({ id: crypto.randomUUID(), name, type, typeVersion: typeof n.typeVersion === "number" ? n.typeVersion : TYPE_VERSIONS[type] ?? 1, position: pos, parameters: asRecord(n.parameters) });
  }
  const connections: Record<string, unknown> = {};
  for (const [from, outputs] of Object.entries(asRecord(raw.connections))) {
    if (!names.has(from)) continue;
    const main = asRecord(outputs).main;
    if (!Array.isArray(main)) continue;
    connections[from] = { main: main.map((slot) => (Array.isArray(slot) ? slot : []).map(asRecord).filter((c) => typeof c.node === "string" && names.has(c.node)).map((c) => ({ node: c.node, type: "main", index: typeof c.index === "number" ? c.index : 0 }))) };
  }
  const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, 100) : "Chiro automation";
  return { name, nodes, connections };
}

/** Self-check: run with `npx tsx src/automationJson.ts`. */
if (typeof process !== "undefined" && process.argv[1]?.endsWith("automationJson.ts")) {
  const w = normalizeWorkflow(extractJson('ok\n```json\n{"name":"t","nodes":[{"name":"A","type":"n8n-nodes-base.manualTrigger","credentials":{"x":1}},{"name":"B","type":"n8n-nodes-base.set"}],"connections":{"A":{"main":[[{"node":"B"},{"node":"Z"}]]}}}\n```'));
  if (typeof w === "string") throw new Error(w);
  console.assert(w.nodes.length === 2 && !("credentials" in w.nodes[0]) && JSON.stringify(w.connections).includes('"B"') && !JSON.stringify(w.connections).includes('"Z"'), "normalizeWorkflow");
  console.assert(typeof normalizeWorkflow({ nodes: [{ type: "evil.thing" }] }) === "string", "rejects unsupported type");
  console.log("automationJson ok");
}
