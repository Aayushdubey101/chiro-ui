import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { FolderTree, Globe2, X } from "lucide-react";
import { BrowserPanel } from "./BrowserPanel";
import { WorkspaceExplorer } from "./WorkspaceExplorer";
import { useProject } from "./App";

export type DrawerKind = "browser" | "workspace";
interface DrawerState { open: DrawerKind | null; toggle: (kind: DrawerKind) => void; show: (kind: DrawerKind) => void; close: () => void }

const DrawerContext = createContext<DrawerState>({ open: null, toggle: () => undefined, show: () => undefined, close: () => undefined });
export const useDrawer = () => useContext(DrawerContext);

/** One right-side drawer for the whole shell, so Chat, Computer and every other page get identical Browser / Workspace behaviour. */
export function DrawerProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<DrawerKind | null>(null);
  const toggle = useCallback((kind: DrawerKind) => setOpen((current) => (current === kind ? null : kind)), []);
  const show = useCallback((kind: DrawerKind) => setOpen(kind), []);
  const close = useCallback(() => setOpen(null), []);
  const value = useMemo(() => ({ open, toggle, show, close }), [open, toggle, show, close]);
  return <DrawerContext.Provider value={value}>{children}</DrawerContext.Provider>;
}

/** The two header icon buttons. */
export function DrawerButtons() {
  const { open, toggle } = useDrawer();
  return <div className="drawer-buttons" role="group" aria-label="Work panels">
    <button className={`icon-button drawer-button ${open === "browser" ? "active" : ""}`} aria-label="Browser" aria-expanded={open === "browser"} aria-controls="work-drawer" title="Browser" onClick={() => toggle("browser")}><Globe2 size={19} /></button>
    <button className={`icon-button drawer-button ${open === "workspace" ? "active" : ""}`} aria-label="Workspace" aria-expanded={open === "workspace"} aria-controls="work-drawer" title="Workspace files" onClick={() => toggle("workspace")}><FolderTree size={19} /></button>
  </div>;
}

export function WorkDrawer() {
  const { open, show, close } = useDrawer();
  const { currentProjectId } = useProject();
  const [visited, setVisited] = useState<Set<DrawerKind>>(new Set());
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const isOpen = open !== null;

  useEffect(() => {
    if (!open) return;
    setVisited((current) => (current.has(open) ? current : new Set(current).add(open)));
  }, [open]);
  useEffect(() => {
    if (!isOpen) return;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); opener.current?.focus?.(); };
  }, [isOpen, close]);

  if (!open && visited.size === 0) return null;
  return <>
    {open && <button className="drawer-scrim" aria-label="Close panel" tabIndex={-1} onClick={close} />}
    <aside id="work-drawer" className={`work-drawer ${open ? "is-open" : ""}`} role="dialog" aria-modal="false" aria-label={open === "workspace" ? "Workspace files" : "Browser"} aria-hidden={!open}>
      <div className="work-drawer-head">
        <div className="seg" role="tablist" aria-label="Panel">
          <button role="tab" aria-selected={open === "browser"} className={open === "browser" ? "active" : ""} onClick={() => show("browser")}><Globe2 size={15} /> Browser</button>
          <button role="tab" aria-selected={open === "workspace"} className={open === "workspace" ? "active" : ""} onClick={() => show("workspace")}><FolderTree size={15} /> Workspace</button>
        </div>
        <span className="work-drawer-project" title="Active workspace">{currentProjectId === "default" || currentProjectId.startsWith("u_") ? "My Workspace" : currentProjectId}</span>
        <button ref={closeRef} className="icon-button" onClick={close} aria-label="Close panel" title="Close (Esc)"><X size={19} /></button>
      </div>
      <div className="work-drawer-body">
        {visited.has("browser") && <div className="work-drawer-panel" hidden={open !== "browser"}><BrowserPanel /></div>}
        {visited.has("workspace") && <div className="work-drawer-panel" hidden={open !== "workspace"}><WorkspaceExplorer layout="stack" /></div>}
      </div>
    </aside>
  </>;
}
