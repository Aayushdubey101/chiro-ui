import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { csrfHeaders } from "@/auth/csrf";

export interface AccountUser {
  id: string;
  email: string;
  full_name: string;
  role: "user" | "admin";
}

interface AuthState {
  user: AccountUser | null;
  /** True until the first account check finishes, so protected routes never flash. */
  loading: boolean;
  /** Set when the account service could not be reached or answered with a server error (not when simply signed out). */
  error: string | null;
  /** Re-run the account check after a timeout or server error. */
  retry: () => void;
  login: (email: string, password: string) => Promise<void>;
  signup: (fullName: string, email: string, password: string, confirm: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

async function post(path: string, body?: unknown): Promise<Response> {
  return fetch(`/api/auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...csrfHeaders() },
    body: JSON.stringify(body ?? {}),
  });
}

async function errorText(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { detail?: unknown; error?: unknown };
    if (typeof body.detail === "string") return body.detail;
    if (Array.isArray(body.detail)) return "Please check the fields and try again.";
    if (typeof body.error === "string") return body.error;
  } catch {
    // fall through
  }
  return response.status >= 500 ? "The account service is unavailable. Try again shortly." : "Request failed.";
}

export async function submitAuth(path: string, body: unknown): Promise<Record<string, unknown>> {
  const response = await post(path, body);
  if (!response.ok) throw new Error(await errorText(response));
  try {
    return (await response.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** The signed-in account. Only a real server session counts; the legacy dev identity is not an account. */
const ACCOUNT_TIMEOUT_MS = 8000;

type AccountCheck = { user: AccountUser | null; error: string | null };

let inflightAccountCheck: Promise<AccountCheck> | null = null;

/** 401 = signed out (not an error). Deduplicated so React StrictMode never fires two /api/auth/account calls. */
async function checkAccount(): Promise<AccountCheck> {
  if (inflightAccountCheck) return inflightAccountCheck;
  inflightAccountCheck = (async () => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), ACCOUNT_TIMEOUT_MS);
    try {
      const response = await fetch("/api/auth/account", { signal: controller.signal });
      if (response.ok) return { user: (await response.json()) as AccountUser, error: null };
      if (response.status >= 500) return { user: null, error: "The account service is unavailable. Check that the backend and its database are running, then retry." };
      return { user: null, error: null };
    } catch (e) {
      const timedOut = e instanceof DOMException && e.name === "AbortError";
      return { user: null, error: timedOut ? "The account service did not respond in time. Retry in a moment." : "Could not reach the server. Check your connection and retry." };
    } finally {
      window.clearTimeout(timer);
      window.setTimeout(() => { inflightAccountCheck = null; }, 50);
    }
  })();
  return inflightAccountCheck;
}

async function fetchAccount(): Promise<AccountUser | null> {
  return (await checkAccount()).user;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AccountUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => { setError(null); setLoading(true); setAttempt((n) => n + 1); }, []);

  useEffect(() => {
    let alive = true;
    void checkAccount().then((result) => {
      if (alive) { setUser(result.user); setError(result.error); setLoading(false); }
    });
    const expired = () => setUser(null);
    window.addEventListener("chiro:session-expired", expired);
    return () => { alive = false; window.removeEventListener("chiro:session-expired", expired); };
  }, [attempt]);

  const establish = useCallback(async () => {
    const account = await fetchAccount();
    if (!account) throw new Error("Signed in, but the session was not established. Check that cookies are enabled.");
    setUser(account);
  }, []);

  const value = useMemo<AuthState>(() => ({
    user,
    loading,
    error,
    retry,
    login: async (email, password) => { await submitAuth("login", { email, password }); await establish(); },
    signup: async (fullName, email, password, confirm) => {
      await submitAuth("signup", { full_name: fullName, email, password, password_confirm: confirm });
      await establish();
    },
    logout: async () => {
      await post("logout").catch(() => undefined);
      // Drop every per-tab cache of the previous account, then hard-reload so no in-memory state survives.
      window.sessionStorage.clear();
      window.location.assign("/login");
    },
  }), [user, loading, error, retry, establish]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
