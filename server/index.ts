import express, { type NextFunction, type Request, type Response } from "express";
import { createServer as createViteServer } from "vite";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const app = express();
const port = Number(process.env.PORT ?? 3000);
const apiBase = (process.env.CHIRO_API_BASE ?? "http://127.0.0.1:8000").replace(/\/+$/, "");
// Sample data is an explicit opt-in (CHIRO_DEMO_MODE=true); it is never the default, so a backend
// failure shows up as a real error instead of silently switching the UI to sample data.
const demoMode = process.env.CHIRO_DEMO_MODE === "true";
const isProduction = process.env.NODE_ENV === "production";

app.disable("x-powered-by");

// Same-origin reverse proxy to the self-hosted n8n (started with N8N_PATH=/n8n/). Same origin is what lets n8n's
// X-Frame-Options: SAMEORIGIN allow the editor inside Chiro. n8n serves from / and only bakes /n8n/ into its HTML, so the prefix is stripped.
const n8nUpstream = new URL(process.env.N8N_UPSTREAM ?? "http://127.0.0.1:5678");
const n8nPrefix = "/n8n";
// n8n runs unmodified. The backend gives every CHIRO user a private n8n account (members only see their own project; CHIRO
// administrators get the n8n owner) and hands out its session token, which is injected here as n8n's auth cookie. The
// browser never holds n8n credentials and nobody sees an n8n login page. Tokens are cached briefly per CHIRO cookie.
type EditorSession = { token: string } | { status: number; error: string };
const editorSessions = new Map<string, { token: string; until: number }>();
async function n8nEditorSession(cookie: string | undefined): Promise<EditorSession> {
  if (!cookie?.includes("chiro_session=")) return { status: 401, error: "Sign in to CHIRO to use automations." };
  const hit = editorSessions.get(cookie);
  if (hit && hit.until > Date.now()) return { token: hit.token };
  try {
    // The first call creates the user's n8n account, which takes a few seconds.
    const r = await fetch(`${apiBase}/integrations/n8n/editor-session`, { headers: { Cookie: cookie }, signal: AbortSignal.timeout(30_000) });
    const body = (await r.json().catch(() => ({}))) as { token?: string; detail?: { message?: string } };
    if (!r.ok || !body.token) return { status: r.status === 401 ? 401 : 502, error: body.detail?.message ?? "The automation editor is unavailable right now." };
    if (editorSessions.size > 1000) editorSessions.clear(); // ponytail: crude bound; an LRU if many sessions are live at once
    editorSessions.set(cookie, { token: body.token, until: Date.now() + 5 * 60_000 });
    return { token: body.token };
  } catch {
    return { status: 502, error: "The automation editor is unavailable right now." };
  }
}
// CHIRO's own cookies never reach n8n, and any n8n-auth the browser sends is replaced by the caller's own.
const n8nCookies = (cookie: string | undefined, token: string) =>
  [...(cookie ?? "").split(/;s*/).filter((c) => c && !/^(chiro_(session|csrf)|n8n-auth)=/.test(c)), `n8n-auth=${token}`].join("; ");
// The n8n account is managed by CHIRO: signing in/out or changing its email, password or MFA from the editor would break it.
function n8nAccountChange(method: string, url: string): boolean {
  const p = url.split("?")[0];
  return method !== "GET" && (p === "/rest/login" || p === "/rest/me" || p.startsWith("/rest/me/password") || p.startsWith("/rest/mfa"));
}
app.use(n8nPrefix, async (req, res) => {
  const session = await n8nEditorSession(req.headers.cookie);
  if (!("token" in session)) {
    if (session.status === 401 && (req.headers.accept ?? "").includes("text/html")) {
      res.status(401).type("html").send(
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Sign in required — CHIRO</title></head><body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#f4f5f7;color:#111827"><div style="background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:28px 32px;max-width:380px;text-align:center"><h1 style="margin:0 0 8px;font-size:18px">Sign in to CHIRO</h1><p style="margin:0 0 20px;color:#4b5563;font-size:14px">${session.error}</p><a href="/login?next=%2Fautomations" style="display:inline-block;background:#111827;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:14px;font-weight:500">Go to sign in</a></div></body></html>`,
      );
      return;
    }
    res.status(session.status).type("text/plain").send(session.error);
    return;
  }
  if (req.url.split("?")[0] === "/rest/logout") { res.json({ data: { loggedOut: true } }); return; }
  if (n8nAccountChange(req.method, req.url)) { res.status(403).json({ message: "This account is managed by CHIRO." }); return; }
  const upstream = http.request({
    host: n8nUpstream.hostname, port: n8nUpstream.port, method: req.method, path: req.url,
    headers: { ...req.headers, cookie: n8nCookies(req.headers.cookie, session.token), "x-forwarded-host": req.headers.host ?? "", "x-forwarded-proto": "http" },
  }, (up) => {
    // n8n refreshes its auth cookie now and then; the browser must never receive it.
    const setCookie = up.headers["set-cookie"]?.filter((c) => !c.startsWith("n8n-auth="));
    res.writeHead(up.statusCode ?? 502, { ...up.headers, "set-cookie": setCookie ?? [] });
    up.pipe(res);
  });
  upstream.on("error", () => { if (!res.headersSent) res.status(502).type("text/plain").send("n8n is not reachable. It starts together with the CHIRO backend."); else res.destroy(); });
  req.pipe(upstream);
});
app.use(express.json({ limit: "256kb" }));

app.get("/api/health", async (_req, res) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    const upstream = await fetch(`${apiBase}/live`, { signal: controller.signal, headers: { Accept: "application/json" } });
    res.json({
      connected: upstream.ok,
      demoMode,
      message: upstream.ok ? "FastAPI backend is reachable." : `FastAPI returned status ${upstream.status}.`,
      checkedAt: new Date().toISOString(),
    });
  } catch {
    res.json({
      connected: false,
      demoMode,
      message: demoMode ? "FastAPI is not connected; sample preview data is active." : "FastAPI is not connected.",
      checkedAt: new Date().toISOString(),
    });
  } finally {
    clearTimeout(timeout);
  }
});

function configuredStatus(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (value === null || value === undefined) return false;
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (typeof record.configured === "boolean") return record.configured;
    if (typeof record.set === "boolean") return record.set;
    return Object.keys(record).length > 0;
  }
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return normalized !== "" && !["not set", "unset", "missing", "none", "null", "false", "not configured"].includes(normalized);
  }
  return Boolean(value);
}

function redactSensitive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSensitive);
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    const secretName = /(api[_-]?key|access[_-]?key|client[_-]?secret|token|secret|password|credential|private[_-]?key|authorization|bearer|auth)/i;
    const containsSecretName = entries.some(([field, child]) =>
      ["name", "env", "environment", "variable", "key"].includes(field.toLowerCase()) && typeof child === "string" && secretName.test(child),
    );
    const result: Record<string, unknown> = {};
    for (const [key, child] of entries) {
      if (/(api[_-]?key|access[_-]?key|client[_-]?secret|token|secret|password|credential|private[_-]?key|authorization|bearer|auth|key)$/i.test(key) || (key.toLowerCase() === "value" && containsSecretName)) {
        result[key] = { configured: configuredStatus(child) };
      } else {
        result[key] = redactSensitive(child);
      }
    }
    return result;
  }
  return value;
}

async function proxyRequest(req: Request, res: Response, next: NextFunction, endpoint: string, method: "GET" | "POST" | "DELETE" | "PUT") {
  const controller = new AbortController();
  const timeout = method === "POST" || method === "PUT" ? setTimeout(() => controller.abort(), 300_000) : setTimeout(() => controller.abort(), 20_000);
  if (method === "POST" || method === "PUT") {
    res.on("close", () => {
      if (!res.writableEnded) controller.abort();
    });
  }

  try {
    const url = new URL(`${apiBase}${endpoint}`);
    if (method === "GET" || method === "DELETE") {
      for (const [key, value] of Object.entries(req.query)) {
        if (typeof value === "string") url.searchParams.set(key, value);
      }
    }
    const headers: Record<string, string> = {
      Accept: (req.headers["accept"] as string) || (endpoint.includes("/stream") ? "text/event-stream" : "application/json"),
    };
    if (method === "POST" || method === "PUT") {
      headers["Content-Type"] = "application/json";
    }
    if (req.headers["authorization"]) {
      headers["Authorization"] = req.headers["authorization"] as string;
    }
    if (req.headers["x-api-key"]) {
      headers["X-API-Key"] = req.headers["x-api-key"] as string;
    }
    if (req.headers["cookie"]) headers["Cookie"] = req.headers["cookie"] as string;
    if (req.headers["x-csrf-token"]) headers["X-CSRF-Token"] = req.headers["x-csrf-token"] as string;

    const upstream = await fetch(url, {
      method,
      headers,
      body: method === "POST" || method === "PUT" ? JSON.stringify(req.body ?? {}) : undefined,
      signal: controller.signal,
    });

    res.status(upstream.status);
    const setCookies = upstream.headers.getSetCookie();
    if (setCookies.length) res.setHeader("Set-Cookie", setCookies);
    const contentType = upstream.headers.get("content-type");
    if (contentType) res.setHeader("Content-Type", contentType);
    if (method === "POST" || method === "PUT") {
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("X-Accel-Buffering", "no");
    }
    if (!upstream.body) {
      res.end();
      return;
    }

    if (method === "POST" || method === "PUT") {
      const reader = upstream.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done || res.destroyed) break;
          res.write(Buffer.from(value));
        }
      } finally {
        reader.releaseLock();
      }
      if (!res.destroyed) res.end();
      return;
    }

    const text = await upstream.text();
    if (endpoint === "/config" && upstream.ok) {
      try {
        res.json(redactSensitive(JSON.parse(text)));
      } catch {
        res.type("text/plain").send("The backend returned invalid configuration JSON.");
      }
      return;
    }
    res.send(text);
  } catch (error) {
    if (res.headersSent || res.destroyed) return;
    const message = error instanceof Error && error.name === "AbortError" ? "The request to FastAPI timed out." : "Could not reach the FastAPI backend.";
    res.status(502).json({ error: message });
    if (process.env.NODE_ENV !== "production") console.warn(`[chiro-proxy] ${endpoint}:`, error instanceof Error ? error.message : error);
  } finally {
    clearTimeout(timeout);
    if (res.headersSent && res.writableEnded) return;
  }
  void next;
}

app.get("/api/auth/me", (req, res, next) => void proxyRequest(req, res, next, "/auth/me", "GET"));
app.post("/api/auth/token", (req, res, next) => void proxyRequest(req, res, next, "/auth/token", "POST"));
app.get("/api/auth/account", (req, res, next) => void proxyRequest(req, res, next, "/auth/account", "GET"));
for (const route of ["signup", "login", "logout", "refresh", "forgot-password", "reset-password"]) {
  app.post(`/api/auth/${route}`, (req, res, next) => void proxyRequest(req, res, next, `/auth/${route}`, "POST"));
}
app.get("/api/models", (req, res, next) => void proxyRequest(req, res, next, "/models", "GET"));
app.get("/api/history", (req, res, next) => void proxyRequest(req, res, next, "/history", "GET"));
app.get("/api/memory/stats", (req, res, next) => void proxyRequest(req, res, next, "/memory/stats", "GET"));
app.get("/api/memory/status", (req, res, next) => void proxyRequest(req, res, next, "/memory/status", "GET"));
app.post("/api/memory/search", (req, res, next) => void proxyRequest(req, res, next, "/memory/search", "POST"));
app.get("/api/projects", (req, res, next) => void proxyRequest(req, res, next, "/projects", "GET"));
app.post("/api/projects", (req, res, next) => void proxyRequest(req, res, next, "/projects", "POST"));
app.get("/api/projects/:id", (req, res, next) => void proxyRequest(req, res, next, `/projects/${encodeURIComponent(req.params.id)}`, "GET"));
app.delete("/api/projects/:id", (req, res, next) => void proxyRequest(req, res, next, `/projects/${encodeURIComponent(req.params.id)}`, "DELETE"));
app.get("/api/projects/:id/history", (req, res, next) => void proxyRequest(req, res, next, `/projects/${encodeURIComponent(req.params.id)}/history`, "GET"));
app.get("/api/projects/:id/sources", (req, res, next) => void proxyRequest(req, res, next, `/projects/${encodeURIComponent(req.params.id)}/sources`, "GET"));
app.get("/api/config", (req, res, next) => void proxyRequest(req, res, next, "/config", "GET"));
app.get("/api/search", (req, res, next) => void proxyRequest(req, res, next, "/search", "GET"));
app.post("/api/search", (req, res, next) => void proxyRequest(req, res, next, "/search", "POST"));
app.post("/api/query", (req, res, next) => void proxyRequest(req, res, next, "/query", "POST"));
app.post("/api/query/stream", (req, res, next) => void proxyRequest(req, res, next, "/query/stream", "POST"));
app.post("/api/query/parallel", (req, res, next) => void proxyRequest(req, res, next, "/query/parallel", "POST"));
app.post("/api/query/parallel/stream", (req, res, next) => void proxyRequest(req, res, next, "/query/parallel/stream", "POST"));
app.get("/api/plugins/servers", (req, res, next) => void proxyRequest(req, res, next, "/plugins/servers", "GET"));
app.post("/api/plugins/servers", (req, res, next) => void proxyRequest(req, res, next, "/plugins/servers", "POST"));
app.post("/api/plugins/servers/validate", (req, res, next) => void proxyRequest(req, res, next, "/plugins/servers/validate", "POST"));
app.post("/api/plugins/servers/test", (req, res, next) => void proxyRequest(req, res, next, "/plugins/servers/test", "POST"));
app.get("/api/plugins/servers/:id", (req, res, next) => void proxyRequest(req, res, next, `/plugins/servers/${encodeURIComponent(req.params.id)}`, "GET"));
app.delete("/api/plugins/servers/:id", (req, res, next) => void proxyRequest(req, res, next, `/plugins/servers/${encodeURIComponent(req.params.id)}`, "DELETE"));
app.post("/api/plugins/servers/:id/connect", (req, res, next) => void proxyRequest(req, res, next, `/plugins/servers/${encodeURIComponent(req.params.id)}/connect`, "POST"));
app.post("/api/plugins/servers/:id/disconnect", (req, res, next) => void proxyRequest(req, res, next, `/plugins/servers/${encodeURIComponent(req.params.id)}/disconnect`, "POST"));
app.get("/api/plugins/tools", (req, res, next) => void proxyRequest(req, res, next, "/plugins/tools", "GET"));
app.get("/api/plugins/catalog", (req, res, next) => void proxyRequest(req, res, next, "/plugins/catalog", "GET"));
app.post("/api/plugins/catalog/:id/build", (req, res, next) => void proxyRequest(req, res, next, `/plugins/catalog/${encodeURIComponent(req.params.id)}/build`, "POST"));
app.get("/api/plugins/config", (req, res, next) => void proxyRequest(req, res, next, "/plugins/config", "GET"));
app.post("/api/plugins/config/validate", (req, res, next) => void proxyRequest(req, res, next, "/plugins/config/validate", "POST"));
app.post("/api/plugins/config/apply", (req, res, next) => void proxyRequest(req, res, next, "/plugins/config/apply", "POST"));
// Skills are per project: the project id rides in the query string for every method (POST/PUT do not forward the browser query).
const skillsQuery = (req: Request) => `?project_id=${encodeURIComponent(typeof req.query.project_id === "string" ? req.query.project_id : "default")}`;
const skillPath = (req: Request) => `/plugins/skills/${encodeURIComponent(String(req.params.id))}`;
app.get("/api/plugins/skills", (req, res, next) => void proxyRequest(req, res, next, `/plugins/skills${skillsQuery(req)}`, "GET"));
app.post("/api/plugins/skills", (req, res, next) => void proxyRequest(req, res, next, `/plugins/skills${skillsQuery(req)}`, "POST"));
app.post("/api/plugins/skills/validate", (req, res, next) => void proxyRequest(req, res, next, `/plugins/skills/validate${skillsQuery(req)}`, "POST"));
app.get("/api/plugins/skills/:id", (req, res, next) => void proxyRequest(req, res, next, `${skillPath(req)}${skillsQuery(req)}`, "GET"));
app.put("/api/plugins/skills/:id", (req, res, next) => void proxyRequest(req, res, next, `${skillPath(req)}${skillsQuery(req)}`, "PUT"));
app.delete("/api/plugins/skills/:id", (req, res, next) => void proxyRequest(req, res, next, `${skillPath(req)}${skillsQuery(req)}`, "DELETE"));
app.post("/api/plugins/skills/:id/toggle", (req, res, next) => void proxyRequest(req, res, next, `${skillPath(req)}/toggle${skillsQuery(req)}`, "POST"));
app.post("/api/plugins/servers/:id/toggle", (req, res, next) => void proxyRequest(req, res, next, `/plugins/servers/${encodeURIComponent(req.params.id)}/toggle`, "POST"));
app.post("/api/plugins/tools/:id/toggle", (req, res, next) => void proxyRequest(req, res, next, `/plugins/tools/${encodeURIComponent(req.params.id)}/toggle`, "POST"));
app.post("/api/plugins/execute", (req, res, next) => void proxyRequest(req, res, next, "/plugins/execute", "POST"));
for (const route of ["automations", "library", "creations"]) {
  app.get(`/api/${route}`, (req, res, next) => void proxyRequest(req, res, next, `/${route}`, "GET"));
  app.post(`/api/${route}`, (req, res, next) => void proxyRequest(req, res, next, `/${route}`, "POST"));
  app.delete(`/api/${route}/:id`, (req, res, next) => void proxyRequest(req, res, next, `/${route}/${encodeURIComponent(req.params.id)}`, "DELETE"));
}
app.get("/api/workspace/files", (req, res, next) => void proxyRequest(req, res, next, "/workspace/files", "GET"));
app.get("/api/workspace/file", (req, res, next) => void proxyRequest(req, res, next, "/workspace/file", "GET"));
app.put("/api/workspace/file", (req, res, next) => void proxyRequest(req, res, next, "/workspace/file", "PUT"));
app.delete("/api/workspace/file", (req, res, next) => void proxyRequest(req, res, next, "/workspace/file", "DELETE"));
app.post("/api/workspace/dir", (req, res, next) => void proxyRequest(req, res, next, "/workspace/dir", "POST"));
app.get("/api/system/health", (req, res, next) => void proxyRequest(req, res, next, "/system/health", "GET"));
app.get("/api/system/health/checks", (req, res, next) => void proxyRequest(req, res, next, "/system/health/checks", "GET"));
app.get("/api/system/health/check/:id", (req, res, next) => void proxyRequest(req, res, next, `/system/health/check/${encodeURIComponent(req.params.id)}`, "GET"));
app.get("/api/integrations/n8n/status", (req, res, next) => void proxyRequest(req, res, next, "/integrations/n8n/status", "GET"));
app.get("/api/integrations/n8n/workflows", (req, res, next) => void proxyRequest(req, res, next, "/integrations/n8n/workflows", "GET"));
app.get("/api/integrations/n8n/audit", (req, res, next) => void proxyRequest(req, res, next, "/integrations/n8n/audit", "GET"));
app.get("/api/integrations/n8n/executions", (req, res, next) => void proxyRequest(req, res, next, "/integrations/n8n/executions", "GET"));
app.get("/api/integrations/n8n/workflows/:id", (req, res, next) => void proxyRequest(req, res, next, `/integrations/n8n/workflows/${encodeURIComponent(req.params.id)}`, "GET"));
app.get("/api/integrations/n8n/workflows/:id/executions", (req, res, next) => void proxyRequest(req, res, next, `/integrations/n8n/workflows/${encodeURIComponent(req.params.id)}/executions`, "GET"));
app.post("/api/integrations/n8n/workflows/:id/activate", (req, res, next) => void proxyRequest(req, res, next, `/integrations/n8n/workflows/${encodeURIComponent(req.params.id)}/activate`, "POST"));
app.post("/api/integrations/n8n/workflows/:id/deactivate", (req, res, next) => void proxyRequest(req, res, next, `/integrations/n8n/workflows/${encodeURIComponent(req.params.id)}/deactivate`, "POST"));
app.post("/api/integrations/n8n/trigger", (req, res, next) => void proxyRequest(req, res, next, "/integrations/n8n/trigger", "POST"));
// Workflows are created, owned and deleted through the backend (it holds the n8n API key and records who owns what).
app.post("/api/integrations/n8n/workflows", (req, res, next) => void proxyRequest(req, res, next, "/integrations/n8n/workflows", "POST"));
app.delete("/api/integrations/n8n/workflows/:id", (req, res, next) => void proxyRequest(req, res, next, `/integrations/n8n/workflows/${encodeURIComponent(req.params.id)}`, "DELETE"));
app.post("/api/integrations/n8n/workflows/:id/claim", (req, res, next) => void proxyRequest(req, res, next, `/integrations/n8n/workflows/${encodeURIComponent(req.params.id)}/claim`, "POST"));
app.get("/api/preferences/memory", (req, res, next) => void proxyRequest(req, res, next, "/preferences/memory", "GET"));
app.put("/api/preferences/memory", (req, res, next) => void proxyRequest(req, res, next, "/preferences/memory", "PUT"));
app.delete("/api/preferences/memory", (req, res, next) => void proxyRequest(req, res, next, "/preferences/memory", "DELETE"));
app.post("/api/preferences/memory/facts", (req, res, next) => void proxyRequest(req, res, next, "/preferences/memory/facts", "POST"));
app.delete("/api/preferences/memory/facts/:id", (req, res, next) => void proxyRequest(req, res, next, `/preferences/memory/facts/${encodeURIComponent(req.params.id)}`, "DELETE"));
app.get("/api/preferences/settings", (req, res, next) => void proxyRequest(req, res, next, "/preferences/settings", "GET"));
app.put("/api/preferences/settings", (req, res, next) => void proxyRequest(req, res, next, "/preferences/settings", "PUT"));
app.all("/api/*", (_req, res) => res.status(404).json({ error: "Unknown Chiro API route." }));


if (isProduction) {
  const dist = path.join(root, "dist");
  app.use(express.static(dist));
  app.get("*", (_req, res) => res.sendFile(path.join(dist, "index.html")));
} else {
  const vite = await createViteServer({
    root,
    configFile: path.join(root, "vite.config.ts"),
    server: { middlewareMode: true, hmr: { server: undefined } },
    appType: "spa",
  });
  app.use(vite.middlewares);
}

const host = process.env.HOST ?? "127.0.0.1";
const server = app.listen(port, host, () => {
  console.log(`Chiro workspace listening on http://${host}:${port}`);
  console.log(`FastAPI upstream: ${apiBase}`);
});

// n8n's editor push channel is a WebSocket under /n8n/rest/push; tunnel the upgrade as raw TCP.
server.on("upgrade", (req, socket, head) => {
  if (!req.url?.startsWith(`${n8nPrefix}/`)) return;
  socket.on("error", () => socket.destroy());
  void n8nEditorSession(req.headers.cookie).then((session) => {
    if (!("token" in session)) { socket.destroy(); return; }
    const upstream = net.connect(Number(n8nUpstream.port), n8nUpstream.hostname, () => {
      const upstreamPath = req.url!.slice(n8nPrefix.length);
      const lines = Object.entries({ ...req.headers, cookie: n8nCookies(req.headers.cookie, session.token) }).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : v}`);
      upstream.write([`${req.method} ${upstreamPath} HTTP/1.1`, ...lines, "", ""].join("\r\n"));
      upstream.write(head);
      socket.pipe(upstream).pipe(socket);
    });
    upstream.on("error", () => socket.destroy());
    socket.on("close", () => upstream.destroy());
  });
});
