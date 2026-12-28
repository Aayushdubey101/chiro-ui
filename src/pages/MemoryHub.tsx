import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle, BrainCircuit, Check, ChevronDown, LoaderCircle, Plus, Save, Trash2,
} from "lucide-react";
import {
  addMemoryFact, deleteMemoryFact, loadMemoryProfile, saveMemoryProfile,
  type AgentScopeSetting, type MemoryProfileResponse, type MemoryScope,
} from "../api";

const SCOPES: { id: Exclude<MemoryScope, "all">; label: string }[] = [
  { id: "chat", label: "Chat" },
  { id: "computer", label: "Computer" },
  { id: "coder", label: "Coder" },
  { id: "research", label: "Research" },
  { id: "automations", label: "Automations" },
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

  const [newFact, setNewFact] = useState("");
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
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void loadMemoryProfile(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) applyResponse(data);
      })
      .catch((err) => {
        if (controller.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) return;
        setError(err instanceof Error ? err.message : "Could not load your memory.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [applyResponse]);

  const flashSaved = (msg: string) => {
    setSavedNotice(msg);
    window.setTimeout(() => setSavedNotice(""), 2200);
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
      flashSaved("Saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save changes.");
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
      const updated = await addMemoryFact(text, "all");
      applyResponse(updated);
      setNewFact("");
      flashSaved("Remembered");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save memory.");
    }
  };

  const handleDeleteFact = async (id: string) => {
    setError("");
    try {
      const updated = await deleteMemoryFact(id);
      applyResponse(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete memory.");
    }
  };

  const updateScope = (id: Exclude<MemoryScope, "all">, patch: Partial<AgentScopeSetting>) => {
    setAgentScopes((prev) => ({
      ...prev,
      [id]: { ...prev[id], ...patch },
    }));
  };

  if (loading) {
    return (
      <div className="page-stack hub-page">
        <div className="loading-panel"><LoaderCircle className="spin" size={18} /> Loading memory…</div>
      </div>
    );
  }

  return (
    <div className="page-stack hub-page" style={{ maxWidth: 760 }}>
      <div className="hub-head">
        <div>
          <h1>Memory</h1>
          <p>What Chiro remembers about you and how you like replies.</p>
        </div>
        <div className="hub-head-actions">
          {savedNotice && <span className="hub-saved"><Check size={14} /> {savedNotice}</span>}
          <label className="hub-switch" title={memoryEnabled ? "Memory is on" : "Memory is off"}>
            <input
              type="checkbox"
              checked={memoryEnabled}
              onChange={(e) => setMemoryEnabled(e.target.checked)}
              aria-label="Enable memory"
            />
            <span className="hub-switch-track" />
          </label>
          <button type="button" className="primary-button" disabled={saving} onClick={() => void handleSaveProfile()}>
            {saving ? <LoaderCircle className="spin" size={14} /> : <Save size={14} />}
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>

      {error && (
        <div className="error-banner" role="alert"><AlertCircle size={16} /><span>{error}</span></div>
      )}

      <section className="hub-card">
        <h2>Saved memories</h2>
        <p className="hub-card-sub">Short facts or rules Chiro should keep in mind automatically.</p>

        <form className="hub-fact-form" onSubmit={(e) => void handleAddFact(e)}>
          <input
            type="text"
            placeholder="e.g. Keep answers short and use bullet points"
            value={newFact}
            onChange={(e) => setNewFact(e.target.value)}
            aria-label="New memory"
          />
          <button type="submit" className="primary-button" disabled={!newFact.trim()}>
            <Plus size={14} /> Add
          </button>
        </form>

        {facts.length === 0 ? (
          <div className="hub-inline-empty">
            <BrainCircuit size={18} />
            <span>No saved memories yet.</span>
          </div>
        ) : (
          <ul className="hub-fact-list">
            {facts.map((fact) => (
              <li key={fact.id}>
                <span>{fact.text}</span>
                {fact.scope && fact.scope !== "all" && (
                  <small className="hub-tag" style={{ flexShrink: 0 }}>{fact.scope}</small>
                )}
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Delete memory ${fact.text}`}
                  onClick={() => void handleDeleteFact(fact.id)}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="hub-card">
        <h2>Custom instructions</h2>
        <p className="hub-card-sub">Optional context applied to your chats.</p>
        <label className="hub-field">
          <span>About you</span>
          <input
            type="text"
            placeholder="Your role, focus, or background"
            value={aboutRole}
            onChange={(e) => setAboutRole(e.target.value)}
          />
        </label>
        <label className="hub-field">
          <span>How Chiro should respond</span>
          <textarea
            rows={3}
            placeholder="Preferred tone, format, or working style"
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
          />
        </label>
      </section>

      <details className="hub-card" style={{ padding: "14px 18px" }}>
        <summary style={{ display: "flex", alignItems: "center", justifyContent: "space-between", cursor: "pointer", fontWeight: 600, fontSize: 13.5, color: "#374151" }}>
          <span>Advanced: per-agent rules</span>
          <ChevronDown size={15} />
        </summary>
        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 14 }}>
          <label className="hub-field">
            <span>Preferred tone</span>
            <input
              type="text"
              placeholder="e.g. Direct, simple English, no fluff"
              value={preferredTone}
              onChange={(e) => setPreferredTone(e.target.value)}
            />
          </label>
          {SCOPES.map((s) => {
            const cfg = agentScopes[s.id] ?? { enabled: true, prompt: "" };
            return (
              <div key={s.id} style={{ display: "flex", flexDirection: "column", gap: 6, paddingTop: 8, borderTop: "1px solid #f3f4f6" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <strong style={{ fontSize: 13 }}>{s.label}</strong>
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
                <input
                  type="text"
                  disabled={!cfg.enabled}
                  placeholder={`Optional rule for ${s.label}…`}
                  value={cfg.prompt}
                  onChange={(e) => updateScope(s.id, { prompt: e.target.value })}
                />
              </div>
            );
          })}
        </div>
      </details>
    </div>
  );
}
