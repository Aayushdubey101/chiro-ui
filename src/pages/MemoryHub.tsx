import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle, ArrowRight, Bot, BrainCircuit, Check, Code2, Database,
  LoaderCircle, MessageSquare, Monitor, Plus, Save, Search, Trash2, Workflow,
} from "lucide-react";
import {
  addMemoryFact, deleteMemoryFact, loadMemoryProfile, saveMemoryProfile,
  type AgentScopeSetting, type MemoryProfileResponse, type MemoryScope,
} from "../api";

const SCOPES: { id: Exclude<MemoryScope, "all">; label: string; slash: string; desc: string; icon: React.ReactNode }[] = [
  { id: "chat", label: "Chat", slash: "/chat", desc: "General Q&A, brainstorming, and daily assistance", icon: <MessageSquare size={15} /> },
  { id: "computer", label: "Computer", slash: "/computer", desc: "Local computer & browser actions", icon: <Monitor size={15} /> },
  { id: "coder", label: "Coder", slash: "/coder", desc: "Code generation, debugging, and reviews", icon: <Code2 size={15} /> },
  { id: "research", label: "Research", slash: "/research", desc: "Deep search, reading, and summaries", icon: <Search size={15} /> },
  { id: "automations", label: "Automations", slash: "/automations", desc: "Workflows, triggers, and n8n tasks", icon: <Workflow size={15} /> },
];

const DEFAULT_SCOPES: Record<Exclude<MemoryScope, "all">, AgentScopeSetting> = {
  chat: { enabled: true, prompt: "" },
  computer: { enabled: true, prompt: "" },
  coder: { enabled: true, prompt: "" },
  research: { enabled: true, prompt: "" },
  automations: { enabled: true, prompt: "" },
};

export function MemoryHub() {
  const [aboutRole, setAboutRole] = useState("");
  const [preferredTone, setPreferredTone] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [memoryEnabled, setMemoryEnabled] = useState(true);
  const [agentScopes, setAgentScopes] = useState<Record<Exclude<MemoryScope, "all">, AgentScopeSetting>>(DEFAULT_SCOPES);
  const [facts, setFacts] = useState<MemoryProfileResponse["facts"]>([]);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  const [newFact, setNewFact] = useState("");
  const [newFactScope, setNewFactScope] = useState<MemoryScope>("all");
  const [factFilter, setFactFilter] = useState<MemoryScope>("all");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState("");
  const [error, setError] = useState("");

  const applyResponse = useCallback((data: MemoryProfileResponse) => {
    setAboutRole(data.about_role ?? "");
    setPreferredTone(data.preferred_tone ?? "");
    setSystemPrompt(data.system_prompt ?? "");
    setMemoryEnabled(data.memory_enabled !== false);
    setFacts(Array.isArray(data.facts) ? data.facts : []);
    setAgentScopes({ ...DEFAULT_SCOPES, ...(data.agent_scopes ?? {}) });
    setUpdatedAt(data.updated_at ?? null);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void loadMemoryProfile(controller.signal)
      .then(applyResponse)
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Could not load memory from PostgreSQL.");
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [applyResponse]);

  const flashSaved = (msg: string) => {
    setSavedNotice(msg);
    window.setTimeout(() => setSavedNotice(""), 2400);
  };

  const handleSaveProfile = async () => {
    setSaving(true);
    setError("");
    try {
      const updated = await saveMemoryProfile({
        about_role: aboutRole,
        preferred_tone: preferredTone,
        system_prompt: systemPrompt,
        memory_enabled: memoryEnabled,
        agent_scopes: agentScopes,
      });
      applyResponse(updated);
      flashSaved("Saved to PostgreSQL");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save memory profile.");
    } finally {
      setSaving(false);
    }
  };

  const handleAddFact = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = newFact.trim();
    if (!text) return;
    setError("");
    try {
      const updated = await addMemoryFact(text, newFactScope);
      applyResponse(updated);
      setNewFact("");
      flashSaved("Memory saved to PostgreSQL");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add memory.");
    }
  };

  const handleDeleteFact = async (id: string) => {
    setError("");
    try {
      const updated = await deleteMemoryFact(id);
      applyResponse(updated);
      flashSaved("Memory removed");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete memory.");
    }
  };

  const visibleFacts = useMemo(
    () => facts.filter((f) => factFilter === "all" || f.scope === factFilter),
    [facts, factFilter],
  );

  const updateScope = (id: Exclude<MemoryScope, "all">, patch: Partial<AgentScopeSetting>) => {
    setAgentScopes((prev) => ({
      ...prev,
      [id]: { ...prev[id], ...patch },
    }));
  };

  if (loading) {
    return (
      <div className="page-stack hub-page">
        <div className="loading-panel"><LoaderCircle className="spin" size={18} /> Loading your memory from PostgreSQL…</div>
      </div>
    );
  }

  return (
    <div className="page-stack hub-page">
      <div className="hub-head">
        <div>
          <h1>Memory</h1>
          <p>Your preferences, intent, system prompt, and per-agent memory rules — synced securely in PostgreSQL.</p>
        </div>
        <div className="hub-head-actions">
          <span className="hub-db-pill"><Database size={13} /> PostgreSQL</span>
          {savedNotice && <span className="hub-saved"><Check size={14} /> {savedNotice}</span>}
          <button type="button" className="primary-button" disabled={saving} onClick={() => void handleSaveProfile()}>
            {saving ? <LoaderCircle className="spin" size={14} /> : <Save size={14} />}
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>
      </div>

      {error && (
        <div className="error-banner"><AlertCircle size={16} /><span>{error}</span></div>
      )}

      <div className="hub-card hub-toggle-row">
        <div>
          <h2>Use memory across Chiro</h2>
          <p className="hub-card-sub" style={{ marginBottom: 0 }}>
            When enabled, your preferences and saved rules guide Chiro responses.
            {updatedAt ? ` Last updated ${new Date(updatedAt).toLocaleString()}.` : ""}
          </p>
        </div>
        <label className="hub-switch">
          <input
            type="checkbox"
            checked={memoryEnabled}
            onChange={(e) => setMemoryEnabled(e.target.checked)}
            aria-label="Enable memory"
          />
          <span className="hub-switch-track" />
        </label>
      </div>

      <div className="hub-memory-grid">
        <section className="hub-card">
          <h2>Personal preferences</h2>
          <p className="hub-card-sub">Tell Chiro about your role and how you want answers formatted.</p>
          <label className="hub-field">
            <span>About you / role</span>
            <input
              type="text"
              placeholder="e.g. Full-stack engineer building multi-agent AI platforms"
              value={aboutRole}
              onChange={(e) => setAboutRole(e.target.value)}
            />
          </label>
          <label className="hub-field">
            <span>Preferred tone & response style</span>
            <input
              type="text"
              placeholder="e.g. Direct, bullet points, Hinglish or simple English, no fluff"
              value={preferredTone}
              onChange={(e) => setPreferredTone(e.target.value)}
            />
          </label>
        </section>

        <section className="hub-card">
          <h2>Custom system prompt</h2>
          <p className="hub-card-sub">Global instructions applied across your agents by default.</p>
          <label className="hub-field">
            <textarea
              rows={5}
              placeholder="e.g. Verify every claim against actual code, keep filenames descriptive, and ask before risky changes."
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
            />
          </label>
        </section>
      </div>

      <section className="hub-card">
        <div className="hub-section-head">
          <div>
            <h2>Agent & slash memory rules</h2>
            <p className="hub-card-sub" style={{ marginBottom: 0 }}>
              Choose which agent or slash command uses memory, and add specific behavior instructions for each.
            </p>
          </div>
          <span className="hub-tag"><Bot size={12} /> Per-agent</span>
        </div>

        <div className="hub-agent-grid">
          {SCOPES.map((s) => {
            const cfg = agentScopes[s.id] ?? { enabled: true, prompt: "" };
            return (
              <div className="hub-agent-card" key={s.id}>
                <div className="hub-agent-top">
                  <div className="hub-agent-ident">
                    <span className="hub-agent-icon">{s.icon}</span>
                    <div>
                      <strong>{s.label} <code>{s.slash}</code></strong>
                      <small>{s.desc}</small>
                    </div>
                  </div>
                  <label className="hub-switch small">
                    <input
                      type="checkbox"
                      checked={cfg.enabled}
                      onChange={(e) => updateScope(s.id, { enabled: e.target.checked })}
                      aria-label={`Enable memory for ${s.label}`}
                    />
                    <span className="hub-switch-track" />
                  </label>
                </div>
                <textarea
                  rows={2}
                  disabled={!cfg.enabled}
                  placeholder={`Optional rule for ${s.slash} (e.g. prefer concise steps)…`}
                  value={cfg.prompt}
                  onChange={(e) => updateScope(s.id, { prompt: e.target.value })}
                />
              </div>
            );
          })}
        </div>
      </section>

      <section className="hub-card">
        <div className="hub-section-head">
          <div>
            <h2>Saved memories & intent</h2>
            <p className="hub-card-sub" style={{ marginBottom: 0 }}>
              Add habits, tech choices, or personal rules and scope them to all agents or a specific slash command.
            </p>
          </div>
          <div className="hub-chips">
            <button type="button" className={`hub-chip ${factFilter === "all" ? "active" : ""}`} onClick={() => setFactFilter("all")}>All ({facts.length})</button>
            {SCOPES.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`hub-chip ${factFilter === s.id ? "active" : ""}`}
                onClick={() => setFactFilter(s.id)}
              >
                {s.slash}
              </button>
            ))}
          </div>
        </div>

        <form className="hub-fact-form" onSubmit={(e) => void handleAddFact(e)}>
          <input
            type="text"
            placeholder="e.g. Prefer TypeScript and Python stdlib over extra packages"
            value={newFact}
            onChange={(e) => setNewFact(e.target.value)}
          />
          <select
            value={newFactScope}
            onChange={(e) => setNewFactScope(e.target.value as MemoryScope)}
            aria-label="Memory scope"
            className="hub-scope-select"
          >
            <option value="all">All agents</option>
            {SCOPES.map((s) => (
              <option key={s.id} value={s.id}>{s.slash}</option>
            ))}
          </select>
          <button type="submit" className="primary-button" disabled={!newFact.trim()}>
            <Plus size={14} /> Remember
          </button>
        </form>

        {visibleFacts.length === 0 ? (
          <div className="hub-inline-empty">
            <BrainCircuit size={18} />
            <span>No saved memories in this view yet. Add one above to store it in PostgreSQL.</span>
          </div>
        ) : (
          <ul className="hub-fact-list">
            {visibleFacts.map((fact) => (
              <li key={fact.id}>
                <div className="hub-fact-body">
                  <span>{fact.text}</span>
                  <small className="hub-tag">{fact.scope === "all" ? "all agents" : `/${fact.scope}`}</small>
                </div>
                <button type="button" className="icon-button" aria-label="Forget memory" onClick={() => void handleDeleteFact(fact.id)}>
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="hub-footer-link">
        <span>Looking for past chat runs?</span>
        <Link to="/tasks">Open History <ArrowRight size={14} /></Link>
      </div>
    </div>
  );
}
