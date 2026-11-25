<div align="center">

![CHIRO UI animated header banner](assets/chiro-ui-header.svg)

![React 18](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![TypeScript 5](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Vite 6](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white)
![Express 4](https://img.shields.io/badge/BFF-Express%204-000000?logo=express&logoColor=white)
![Tailwind CSS 4](https://img.shields.io/badge/Tailwind%20CSS-4-06B6D4?logo=tailwindcss&logoColor=white)

[Backend repository (CHIRO)](https://github.com/Aayushdubey101/Chiro) · [Full setup guide](https://github.com/Aayushdubey101/Chiro#run-locally) · [Frontend repository](https://github.com/Aayushdubey101/Chiro-ui)

![Animated CHIRO UI workspace preview showing sidebar navigation, live FastAPI status, streaming SSE response, and parallel wave execution trace](assets/chiro-workflow.svg)

**Chat with CHIRO, inspect live parallel DAG waves in real time, switch isolated projects, run local-only Computer Mode, manage MCP plugins & skills, and design n8n automations from one workspace.**

</div>

---

## What is CHIRO UI?

**CHIRO UI** is the React + TypeScript web application and Express BFF proxy for **[CHIRO](https://github.com/Aayushdubey101/Chiro)**, a local-first, model-agnostic multi-agent AI platform.

Instead of waiting on a black-box spinner, CHIRO UI streams SSE events as the backend plans tasks, routes models by capability, runs parallel agent waves, reflects, and passes 5-stage validation — and pairs that with project isolation, a sandboxed file workspace, an MCP & Skills hub, and an embedded n8n automation studio.

---

## Workspace Feature Tour

![Animated CHIRO UI feature tour covering Chat and Pipeline Trace, Computer Mode and Workspace Explorer, Plugins and Skills, and Automations with n8n](assets/chiro-ui-workspace-tour.svg)

### All 14 Workspace Routes

| Route | Page | What You Can Do |
| --- | --- | --- |
| `/` | **Chat** | Submit prompts, stream SSE agent output, pick routing policies & strategies, save answers to Library/Creations |
| `/pipeline` | **Pipeline trace** | Inspect task decomposition, DAG wave execution, model routing decisions, critic verdicts, and stage timings |
| `/computer` | **Computer mode** | Run dedicated `local_only` parallel execution with Ollama and an optional web-tools toggle |
| `/models` | **Agents & models** | View registered local & cloud models, Ollama reachability, and capability status |
| `/memory` | **Memory** | Inspect memory backends (SQLite / PostgreSQL + pgvector / ChromaDB) and run semantic vector search |
| `/projects` | **Projects** | Create, select, and isolate project contexts (including per-user default projects) |
| `/workspace` | **Workspace** | Browse, preview, create, edit, and delete files and folders inside the project's sandboxed workspace |
| `/tasks` | **Task history** | Revisit past project runs and inspect web search source provenance |
| `/library` | **Library** | Browse saved reference items and workspace artifacts |
| `/creations` | **Creations** | View and manage generated outputs saved from runs |
| `/plugins` | **Plugins & Skills** | Manage MCP servers (`stdio`, `streamable_http`, `http`), browse the **Discover** catalog, apply `mcpServers` JSON, approve individual tools, and edit project **Skills** (`.md` + YAML frontmatter) |
| `/automations` | **Automations** | Use the **AI Automation Builder** to generate & deploy n8n workflows from plain English, inspect executions, and edit directly inside the embedded same-origin **n8n** iframe |
| `/health` | **System health** | Progressive per-check health diagnostics (`/system/health/checks`), database/Ollama checks, and admin key validation |
| `/settings` | **Settings** | Review backend runtime configuration, routing preferences, and workspace status |

Additional workspace features include a slide-over **Work Drawer** (`WorkDrawer.tsx`), authentication views (`SignIn`, `SignUp`, `ForgotPassword`, `ResetPassword`), keyboard shortcuts, and an optional **Demo Preview Mode** (`CHIRO_DEMO_MODE=true`) when FastAPI is offline.

---

## How the UI Connects to CHIRO

![Animated CHIRO UI Express same-origin proxy architecture](assets/chiro-ui-proxy-flow.svg)

The Node/Express server (`server/index.ts`) runs on port **`3000`** and acts as a security-conscious Backend-for-Frontend (BFF):

- **Never leaks backend URLs or secrets to the browser:** `CHIRO_API_BASE` is read only on the Node server.
- **Same-origin API & SSE proxy (`/api/*`):** Forwards cookies, session state, and `X-CSRF-Token` headers directly to FastAPI (`http://127.0.0.1:8000` by default) while streaming SSE chunks unbuffered.
- **Same-origin n8n editor proxy (`/n8n/*`):** Obtains the signed-in user's private n8n editor session from the backend so the embedded n8n canvas works seamlessly without exposing n8n credentials in client code.

---

## Tech Stack

- **Frontend:** React 18, TypeScript 5, React Router 6
- **Build & Dev Tooling:** Vite 6, `tsx`
- **BFF & Proxy Server:** Express 4 (Node.js)
- **UI & Styling:** Radix UI primitives, Tailwind CSS 4, `tw-animate-css`, Lucide icons
- **Package Manager:** `pnpm@11.25.0` (pinned in [`package.json`](package.json))

---

## Run Locally

### Requirements

- **Node.js** and **pnpm `11.25.0`** (or Corepack enabled)
- The **[CHIRO backend](https://github.com/Aayushdubey101/Chiro)** running on port `8000` for live orchestration

### 1. Install & Configure

In PowerShell:

```powershell
git clone https://github.com/Aayushdubey101/Chiro-ui.git
Set-Location Chiro-ui
Copy-Item .env.example .env
pnpm install
```

Configure `chiro-ui/.env` for a live backend connection:

```dotenv
CHIRO_API_BASE=http://127.0.0.1:8000
CHIRO_DEMO_MODE=false
PORT=3000
```

| Variable | Purpose |
| --- | --- |
| `CHIRO_API_BASE` | Upstream FastAPI backend URL read by `server/index.ts` |
| `CHIRO_DEMO_MODE` | Set `true` to preview UI screens with labelled sample data when offline; `false` for live status |
| `PORT` | Port for the Express + Vite server (default `3000`) |

### 2. Start Development Server

```powershell
pnpm dev
```

Open **http://localhost:3000**. Make sure the FastAPI backend is also running (see the [CHIRO backend setup guide](https://github.com/Aayushdubey101/Chiro#1-start-the-backend-api)).

### 3. Type-Check, Build & Run Production

```powershell
pnpm run typecheck
pnpm run build
$env:NODE_ENV = "production"
pnpm start
```

`pnpm run build` runs `tsc --noEmit && vite build`. When `NODE_ENV=production`, Express serves the compiled assets from `dist/`.

---

## Project Layout

| Path | Role |
| --- | --- |
| `server/index.ts` | Express BFF server, `/api/*` FastAPI SSE proxy, and `/n8n/*` editor proxy |
| `src/App.tsx` | App shell, sidebar navigation, project & health contexts, and all 14 routes |
| `src/api.ts` | Typed REST + SSE client for all backend endpoints |
| `src/auth/` | Sign-in, sign-up, password reset, `AuthContext`, and CSRF helpers |
| `src/RunPanels.tsx` & `src/RunResult.tsx` | Execution controls, wave/task cards, streaming progress, formatted results |
| `src/ComputerPage.tsx` | Local-only Computer Mode workspace chat |
| `src/WorkspaceExplorer.tsx` & `src/WorkspacePages.tsx` | Sandboxed workspace file manager, Projects, History, Library, and Creations |
| `src/PluginsPage.tsx`, `src/McpDiscover.tsx`, `src/McpJson.tsx`, `src/SkillsTab.tsx` | MCP server management, Discover catalog, `mcpServers` JSON apply, and Skills Markdown editor |
| `src/AutomationsPage.tsx` & `src/AutomationBuilder.tsx` | AI workflow builder, n8n workflow/execution views, and embedded n8n editor |
| `src/SystemPanels.tsx` | Progressive System Health diagnostics, n8n status panel, and settings |
| `src/WorkDrawer.tsx` | Slide-over workspace activity drawer |
| `public/` | Static browser assets including `chiro-mark.svg` and `routes.json` |

---

## Security Notes

- Keep `.env` local and uncommitted; never store keys or session secrets in client code.
- Express proxies session cookies and `X-CSRF-Token` headers only to the configured `CHIRO_API_BASE`.
- Do not expose the development server or an unauthenticated backend on an untrusted network.

For full orchestration internals, provider configuration, and backend endpoints, see the **[CHIRO Backend README](https://github.com/Aayushdubey101/Chiro#readme)**.

---

<div align="center">

![CHIRO UI animated footer wave banner](assets/chiro-ui-footer.svg)

</div>
