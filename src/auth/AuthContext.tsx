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

export async function submitAuth(path: string, body: unknown): Promise<void> {
  const response = await post(path, body);
  if (!response.ok) throw new Error(await errorText(response));
}

/** The signed-in account. Only a real server session counts; the legacy dev identity is not an account. */
async function fetchAccount(): Promise<AccountUser | null> {
  try {
    const response = await fetch("/api/auth/account");
    return response.ok ? ((await response.json()) as AccountUser) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AccountUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    void fetchAccount().then((account) => {
      if (alive) { setUser(account); setLoading(false); }
    });
    const expired = () => setUser(null);
    window.addEventListener("chiro:session-expired", expired);
    return () => { alive = false; window.removeEventListener("chiro:session-expired", expired); };
  }, []);

  const establish = useCallback(async () => {
    const account = await fetchAccount();
    if (!account) throw new Error("Signed in, but the session was not established. Check that cookies are enabled.");
    setUser(account);
  }, []);

  const value = useMemo<AuthState>(() => ({
    user,
    loading,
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
  }), [user, loading, establish]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
