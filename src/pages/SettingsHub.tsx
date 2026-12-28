import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle, ArrowRight, BrainCircuit, Check, Database, Download, LoaderCircle,
  LogOut, Save, ShieldCheck, SlidersHorizontal, Sparkles, Trash2, User,
} from "lucide-react";
import {
  clearMemoryProfile, loadConfig, loadMemoryProfile, loadUserSettings, saveUserSettings,
  type UserSettingsData,
} from "../api";
import { useAuth } from "@/auth/AuthContext";
import type { JsonRecord } from "../types";
import { asText } from "../types";

type SettingsTab = "general" | "personalization" | "models" | "data" | "account" | "security";

const NAV_ITEMS: { id: SettingsTab; label: string; icon: React.ReactNode }[] = [
  { id: "general", label: "General", icon: <SlidersHorizontal size={15} /> },
  { id: "personalization", label: "Personalization", icon: <BrainCircuit size={15} /> },
  { id: "models", label: "Models & Search", icon: <Sparkles size={15} /> },
  { id: "data", label: "Data controls", icon: <Database size={15} /> },
  { id: "account", label: "Account", icon: <User size={15} /> },
  { id: "security", label: "Security", icon: <ShieldCheck size={15} /> },
];

const DEFAULT_SETTINGS: UserSettingsData = {
  theme: "light",
  language: "en",
  default_mode: "local_only",
  default_strategy: "sequential",
  enter_to_send: true,
  stream_responses: true,
  web_search_default: false,
  show_citations: true,
  auto_save_memory: true,
};

export function SettingsHub({ demoMode }: { demoMode: boolean }) {
  const { user: account, logout } = useAuth();
  const [tab, setTab] = useState<SettingsTab>("general");
  const [settings, setSettings] = useState<UserSettingsData>(DEFAULT_SETTINGS);
  const [serverCaps, setServerCaps] = useState<JsonRecord>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void Promise.all([
      loadUserSettings(controller.signal).then((r) => setSettings({ ...DEFAULT_SETTINGS, ...r.settings })),
      loadConfig(demoMode, controller.signal).then(setServerCaps).catch(() => ({})),
    ])
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Could not load settings.");
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [demoMode]);

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(""), 2400);
  };

  const persist = async (next: UserSettingsData) => {
    setSettings(next);
    setSaving(true);
    setError("");
    try {
      const saved = await saveUserSettings(next);
      setSettings({ ...DEFAULT_SETTINGS, ...saved.settings });
      flash("Saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save settings.");
    } finally {
      setSaving(false);
    }
  };

  const handleExportData = async () => {
    try {
      const memory = await loadMemoryProfile();
      const blob = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), settings, memory }, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "chiro-user-data.json";
      a.click();
      URL.revokeObjectURL(url);
      flash("Export downloaded");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed.");
    }
  };

  const handleClearMemory = async () => {
    if (!window.confirm("Clear all saved memory preferences, system prompt, and rules from PostgreSQL?")) return;
    try {
      await clearMemoryProfile();
      flash("Memory cleared");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not clear memory.");
    }
  };

  const handleClearDrafts = () => {
    try {
      window.localStorage.removeItem("chiro.creations.artifacts.v1");
      flash("Local drafts cleared");
    } catch {}
  };

  return (
    <div className="page-stack hub-page">
      <div className="hub-head">
        <div>
          <h1>Settings</h1>
          <p>Manage your Chiro preferences, personalization, data controls, and account.</p>
        </div>
        <div className="hub-head-actions">
          {saving && <span className="subtle-note"><LoaderCircle className="spin" size={13} /> Saving…</span>}
          {!saving && notice && <span className="hub-saved"><Check size={14} /> {notice}</span>}
        </div>
      </div>

      {error && <div className="error-banner"><AlertCircle size={16} /><span>{error}</span></div>}

      <div className="hub-settings-layout">
        <nav className="hub-settings-nav" aria-label="Settings sections">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`hub-settings-tab ${tab === item.id ? "active" : ""}`}
              onClick={() => setTab(item.id)}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="hub-card hub-settings-panel">
          {loading ? (
            <div className="loading-panel"><LoaderCircle className="spin" size={18} /> Loading settings…</div>
          ) : tab === "general" ? (
            <>
              <h2>General</h2>
              <p className="hub-card-sub">Core chat and workspace preferences saved to your account.</p>
              <div className="hub-setting-rows">
                <div className="hub-setting-row">
                  <div><strong>Appearance</strong><small>Choose light mode or follow your system preference.</small></div>
                  <select aria-label="Appearance" value={settings.theme} onChange={(e) => void persist({ ...settings, theme: e.target.value as "light" | "system" })}>
                    <option value="light">Light</option>
                    <option value="system">System</option>
                  </select>
                </div>
                <div className="hub-setting-row">
                  <div><strong>Response language</strong><small>Preferred language for model replies (UI stays English).</small></div>
                  <select aria-label="Response language" value={settings.language} onChange={(e) => void persist({ ...settings, language: e.target.value })}>
                    <option value="en">English</option>
                    <option value="hi">Hindi</option>
                    <option value="hinglish">Hinglish</option>
                  </select>
                </div>
                <div className="hub-setting-row">
                  <div><strong>Default model mode</strong><small>Starting mode for new chats.</small></div>
                  <select aria-label="Default model mode" value={settings.default_mode} onChange={(e) => void persist({ ...settings, default_mode: e.target.value as UserSettingsData["default_mode"] })}>
                    <option value="local_only">Local only</option>
                    <option value="hybrid">Auto (Hybrid)</option>
                    <option value="cloud">Cloud</option>
                  </select>
                </div>
                <div className="hub-setting-row">
                  <div><strong>Default execution strategy</strong><small>How multi-step tasks run by default.</small></div>
                  <select aria-label="Default execution strategy" value={settings.default_strategy} onChange={(e) => void persist({ ...settings, default_strategy: e.target.value as UserSettingsData["default_strategy"] })}>
                    <option value="sequential">Sequential</option>
                    <option value="parallel">Parallel</option>
                  </select>
                </div>
                <div className="hub-setting-row">
                  <div><strong>Press Enter to send</strong><small>Use Shift + Enter for a new line.</small></div>
                  <label className="hub-switch">
                    <input type="checkbox" aria-label="Press Enter to send" checked={settings.enter_to_send} onChange={(e) => void persist({ ...settings, enter_to_send: e.target.checked })} />
                    <span className="hub-switch-track" />
                  </label>
                </div>
                <div className="hub-setting-row">
                  <div><strong>Stream responses</strong><small>Show answers live as they are generated.</small></div>
                  <label className="hub-switch">
                    <input type="checkbox" aria-label="Stream responses" checked={settings.stream_responses} onChange={(e) => void persist({ ...settings, stream_responses: e.target.checked })} />
                    <span className="hub-switch-track" />
                  </label>
                </div>
              </div>
            </>
          ) : tab === "personalization" ? (
            <>
              <h2>Personalization</h2>
              <p className="hub-card-sub">Control how Chiro adapts to your style, tone, and custom instructions.</p>
              <div className="hub-setting-rows">
                <div className="hub-setting-row">
                  <div><strong>Auto-save memory preferences</strong><small>Keep preferences synced across sessions in PostgreSQL.</small></div>
                  <label className="hub-switch">
                    <input type="checkbox" checked={settings.auto_save_memory} onChange={(e) => void persist({ ...settings, auto_save_memory: e.target.checked })} />
                    <span className="hub-switch-track" />
                  </label>
                </div>
                <div className="hub-setting-row">
                  <div><strong>Show citations & sources</strong><small>Display source links when answers use search or files.</small></div>
                  <label className="hub-switch">
                    <input type="checkbox" checked={settings.show_citations} onChange={(e) => void persist({ ...settings, show_citations: e.target.checked })} />
                    <span className="hub-switch-track" />
                  </label>
                </div>
                <div className="hub-setting-row">
                  <div><strong>Custom instructions & agent memory</strong><small>Edit your role, system prompt, and per-agent slash rules.</small></div>
                  <Link to="/memory" className="secondary-button">Open Memory <ArrowRight size={14} /></Link>
                </div>
              </div>
            </>
          ) : tab === "models" ? (
            <>
              <h2>Models & Search</h2>
              <p className="hub-card-sub">Active capabilities and web search defaults for your workspace.</p>
              <div className="hub-setting-rows">
                <div className="hub-setting-row">
                  <div><strong>Default web search</strong><small>Allow chats to search the web automatically when needed.</small></div>
                  <label className="hub-switch">
                    <input type="checkbox" checked={settings.web_search_default} onChange={(e) => void persist({ ...settings, web_search_default: e.target.checked })} />
                    <span className="hub-switch-track" />
                  </label>
                </div>
                <div className="hub-setting-row">
                  <div><strong>Local models</strong><small>Run private models on your machine via Ollama.</small></div>
                  <span className={`hub-pill ${serverCaps.allow_ollama === false ? "idle" : "ok"}`}>
                    {serverCaps.allow_ollama === false ? "Off" : "Enabled"}
                  </span>
                </div>
                <div className="hub-setting-row">
                  <div><strong>Cloud models</strong><small>Optional hosted model providers when configured.</small></div>
                  <span className={`hub-pill ${serverCaps.allow_cloud === true ? "ok" : "idle"}`}>
                    {serverCaps.allow_cloud === true ? "Enabled" : "Off"}
                  </span>
                </div>
                <div className="hub-setting-row">
                  <div><strong>Search provider</strong><small>Configured web search backend.</small></div>
                  <span className="hub-tag">{asText(serverCaps.search_provider, "none")}</span>
                </div>
                <div className="hub-setting-row">
                  <div><strong>Browse agents & models</strong><small>Inspect available models and specialist roles.</small></div>
                  <Link to="/models" className="secondary-button">Open Agents & models <ArrowRight size={14} /></Link>
                </div>
              </div>
            </>
          ) : tab === "data" ? (
            <>
              <h2>Data controls</h2>
              <p className="hub-card-sub">Export or clear your stored settings, memory, and local drafts.</p>
              <div className="hub-setting-rows">
                <div className="hub-setting-row">
                  <div><strong>Export your data</strong><small>Download a JSON copy of your settings and PostgreSQL memory.</small></div>
                  <button type="button" className="secondary-button" onClick={() => void handleExportData()}>
                    <Download size={14} /> Export JSON
                  </button>
                </div>
                <div className="hub-setting-row">
                  <div><strong>Clear saved memory</strong><small>Remove your preferences, system prompt, and memory rules from PostgreSQL.</small></div>
                  <button type="button" className="secondary-button" onClick={() => void handleClearMemory()}>
                    <Trash2 size={14} /> Clear memory
                  </button>
                </div>
                <div className="hub-setting-row">
                  <div><strong>Clear local creation drafts</strong><small>Remove locally saved browser drafts from Creations.</small></div>
                  <button type="button" className="secondary-button" onClick={handleClearDrafts}>
                    <Trash2 size={14} /> Clear drafts
                  </button>
                </div>
              </div>
            </>
          ) : tab === "account" ? (
            <>
              <h2>Account</h2>
              <p className="hub-card-sub">Your profile details and active workspace session.</p>
              <div className="hub-setting-rows">
                <div className="hub-setting-row"><div><strong>Full name</strong><small>Displayed in your workspace.</small></div><span>{account?.full_name ?? "—"}</span></div>
                <div className="hub-setting-row"><div><strong>Email</strong><small>Used to sign in.</small></div><span>{account?.email ?? "—"}</span></div>
                <div className="hub-setting-row"><div><strong>Role</strong><small>Workspace permission level.</small></div><span className="hub-tag">{account?.role ?? "user"}</span></div>
                <div className="hub-setting-row">
                  <div><strong>Sign out</strong><small>End your current session on this browser.</small></div>
                  <button type="button" className="secondary-button" onClick={() => void logout()}><LogOut size={14} /> Sign out</button>
                </div>
              </div>
            </>
          ) : (
            <>
              <h2>Security</h2>
              <p className="hub-card-sub">Account protection and session security.</p>
              <div className="hub-setting-rows">
                <div className="hub-setting-row">
                  <div><strong>Session protection</strong><small>HttpOnly cookie session with CSRF verification.</small></div>
                  <span className="hub-pill ok">Active</span>
                </div>
                <div className="hub-setting-row">
                  <div><strong>Data isolation</strong><small>Your memory, settings, and workflows are scoped to your user account in PostgreSQL.</small></div>
                  <span className="hub-pill ok">Protected</span>
                </div>
                <div className="hub-setting-row">
                  <div><strong>Password reset</strong><small>Request a reset link for your account email.</small></div>
                  <Link to="/forgot-password" className="secondary-button">Reset password</Link>
                </div>
              </div>
            </>
          )}
          <div className="hub-settings-foot">
            <button type="button" className="primary-button" disabled={saving} onClick={() => void persist(settings)}>
              <Save size={14} /> Save settings
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
