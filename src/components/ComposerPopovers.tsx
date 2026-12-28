import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Check, Cloud, FolderKanban, FolderOpen, GitBranch, Layers, Lock,
  Plus, Sparkles, Upload, Zap,
} from "lucide-react";
import type { ExecutionStrategy, ProviderPolicy } from "../types";
import type { ModeAvailability } from "../RunPanels";

function useOutsideClose(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);
  return ref;
}

export function ComposerPlusMenu({ disabled }: { disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const ref = useOutsideClose(open, () => setOpen(false));

  return (
    <div className="cpop-wrap" ref={ref}>
      <button
        type="button"
        className={`cpop-icon-btn ${open ? "is-open" : ""}`}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-label="Add or create"
        aria-expanded={open}
        title="Add file or create project"
      >
        <Plus size={16} strokeWidth={2.2} />
      </button>
      {open && (
        <div className="cpop-menu" role="menu">
          <button
            type="button"
            className="cpop-item"
            role="menuitem"
            onClick={() => { setOpen(false); navigate("/workspace"); }}
          >
            <span className="cpop-item-icon"><Upload size={15} /></span>
            <span><strong>Upload / import file</strong><small>Open your workspace files</small></span>
          </button>
          <button
            type="button"
            className="cpop-item"
            role="menuitem"
            onClick={() => { setOpen(false); navigate("/projects"); }}
          >
            <span className="cpop-item-icon"><FolderKanban size={15} /></span>
            <span><strong>New project</strong><small>Organize chats and files</small></span>
          </button>
          <button
            type="button"
            className="cpop-item"
            role="menuitem"
            onClick={() => { setOpen(false); navigate("/library"); }}
          >
            <span className="cpop-item-icon"><FolderOpen size={15} /></span>
            <span><strong>Prompt library</strong><small>Insert a saved prompt</small></span>
          </button>
        </div>
      )}
    </div>
  );
}

export function ModePicker({
  policy,
  onPolicy,
  availability,
  disabled,
}: {
  policy: ProviderPolicy;
  onPolicy: (v: ProviderPolicy) => void;
  availability: ModeAvailability | null;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useOutsideClose(open, () => setOpen(false));
  const noCloud = availability?.allowCloud === false;
  const noLocal = availability?.allowOllama === false;

  const options: { id: ProviderPolicy; label: string; desc: string; icon: React.ReactNode; off: boolean }[] = [
    { id: "hybrid", label: "Auto", desc: "Best local or cloud model", icon: <Sparkles size={15} />, off: noCloud || noLocal },
    { id: "local_only", label: "Local", desc: "Private, runs on device", icon: <Lock size={15} />, off: noLocal },
    { id: "cloud", label: "Cloud", desc: "Fast frontier models", icon: <Cloud size={15} />, off: noCloud },
  ];
  const current = options.find((o) => o.id === policy) ?? options[1];

  return (
    <div className="cpop-wrap" ref={ref}>
      <button
        type="button"
        className={`cpop-icon-btn ${open ? "is-open" : ""}`}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-label={`Model mode: ${current.label}`}
        aria-expanded={open}
        title={`Mode: ${current.label}`}
      >
        {current.icon}
      </button>
      {open && (
        <div className="cpop-menu" role="menu">
          <div className="cpop-head">Model mode</div>
          {options.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`cpop-item ${opt.id === policy ? "is-selected" : ""}`}
              disabled={opt.off}
              role="menuitemradio"
              aria-checked={opt.id === policy}
              onClick={() => { onPolicy(opt.id); setOpen(false); }}
            >
              <span className="cpop-item-icon">{opt.icon}</span>
              <span><strong>{opt.label}</strong><small>{opt.off ? "Unavailable on server" : opt.desc}</small></span>
              {opt.id === policy && <Check size={14} className="cpop-check" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function StrategyPicker({
  strategy,
  onStrategy,
  availability,
  disabled,
}: {
  strategy: ExecutionStrategy;
  onStrategy: (v: ExecutionStrategy) => void;
  availability: ModeAvailability | null;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useOutsideClose(open, () => setOpen(false));
  const noParallel = availability?.parallelEnabled === false;

  const options: { id: ExecutionStrategy; label: string; desc: string; icon: React.ReactNode; off: boolean }[] = [
    { id: "sequential", label: "Sequential", desc: "Step-by-step reasoning", icon: <Layers size={15} />, off: false },
    { id: "parallel", label: "Parallel", desc: "Faster multi-agent fan-out", icon: <Zap size={15} />, off: noParallel },
  ];
  const current = options.find((o) => o.id === strategy) ?? options[0];

  return (
    <div className="cpop-wrap" ref={ref}>
      <button
        type="button"
        className={`cpop-icon-btn ${open ? "is-open" : ""}`}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-label={`Execution: ${current.label}`}
        aria-expanded={open}
        title={`Execution: ${current.label}`}
      >
        <GitBranch size={15} />
      </button>
      {open && (
        <div className="cpop-menu" role="menu">
          <div className="cpop-head">Execution</div>
          {options.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`cpop-item ${opt.id === strategy ? "is-selected" : ""}`}
              disabled={opt.off}
              role="menuitemradio"
              aria-checked={opt.id === strategy}
              onClick={() => { onStrategy(opt.id); setOpen(false); }}
            >
              <span className="cpop-item-icon">{opt.icon}</span>
              <span><strong>{opt.label}</strong><small>{opt.off ? "Disabled on server" : opt.desc}</small></span>
              {opt.id === strategy && <Check size={14} className="cpop-check" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
