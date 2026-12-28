export interface ConversationBranchNode {
  nodeId: string;
  parentId: string | null;
  role: "user" | "assistant" | "tool" | "system";
  content: string;
  modelId?: string;
}

export interface ArtifactDiffSummary {
  added: number;
  removed: number;
}

export function sanitizeArtifactHtml(rawHtml: string): string {
  return (rawHtml || "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, "")
    .replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*(["']?)\s*javascript:[^"'\s>]*\2/gi, '$1="#"');
}

export function countDiffLines(unifiedDiff: string): ArtifactDiffSummary {
  let added = 0;
  let removed = 0;
  for (const line of (unifiedDiff || "").split(/\r?\n/)) {
    if (line.startsWith("+") && !line.startsWith("+++")) added += 1;
    else if (line.startsWith("-") && !line.startsWith("---")) removed += 1;
  }
  return { added, removed };
}
