import { Blocks, FolderOpen, Globe, MessageSquare, MonitorPlay, Sparkles, type LucideIcon } from "lucide-react";
import { BRAND_PATHS } from "./brandPaths";

/** The one place that decides what an integration looks like: integration id -> brand glyph (real, bundled) or a neutral fallback icon.
 *  Brand glyphs are inline SVG paths (see brandPaths.ts), so nothing is fetched at runtime and nothing can fail to load. */
const FALLBACK_ICON: Record<string, LucideIcon> = { filesystem: FolderOpen, fetch: Globe, playwright: MonitorPlay, slack: MessageSquare, skill: Sparkles };

export function IntegrationLogo({ id, size = 36, label }: { id: string; size?: number; label?: string }) {
  const path = BRAND_PATHS[id];
  const Fallback = FALLBACK_ICON[id] ?? Blocks;
  const glyph = Math.round(size * 0.55);
  return <span className={`logo-tile ${path ? "is-brand" : "is-fallback"}`} style={{ width: size, height: size }} role="img" aria-label={label ?? id}>
    {path ? <svg viewBox="0 0 24 24" width={glyph} height={glyph} fill="currentColor" aria-hidden="true"><path d={path} /></svg> : <Fallback size={glyph} aria-hidden="true" />}
  </span>;
}
