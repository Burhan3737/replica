# Replica v2 — PC Web App & App Connectors Plan

> **Goal:** Transform Replica from a terminal-first, phone-bridged CLI into a **lightweight, always-on PC web app** (no visible terminal window) powered by the **Claude Agent SDK**, with a **pluggable App Connectors system** (starting with read-only **Gmail** and **Outlook**, plus the ability to add any third-party app).

---

## 1. Research Findings: How Modern AI Apps Do Connectors & Always-On PC UI

### 1.1 How Claude, Claude Code, and ChatGPT Connect to Apps
Across Claude, Claude Code, ChatGPT, and Cursor, the industry has converged on two standards:

1. **MCP (Model Context Protocol)** — the universal "USB-C" layer between an AI agent and external apps. Instead of hardcoding every app into the agent loop, each app exposes standardized **tools** (e.g., `gmail_search_messages`, `gmail_read_thread`, `outlook_list_messages`) over MCP.
2. **OAuth 2.0 / 2.1 with PKCE** — users click **Connect**, authorize scoped permissions in Google/Microsoft's official login screen, and the app stores refreshable tokens securely without ever seeing passwords.

**Why this is huge for Replica:**
The `@anthropic-ai/claude-agent-sdk` (already in this project) **natively supports MCP** in three ways:
- **In-process SDK MCP servers (`createSdkMcpServer`)**: TypeScript tools defined directly inside Replica's Node backend—zero extra processes, full control over OAuth tokens and read-only guardrails.
- **Remote HTTP/SSE MCP servers**: Connect to any hosted third-party MCP server (including official remote MCP servers or SaaS endpoints with OAuth 2.1).
- **Local `stdio` MCP servers**: Plug in any open-source community MCP server (Notion, GitHub, Slack, Linear, Postgres, etc.) by command.

### 1.2 Comparing Connector Approaches for Replica

| Approach | How It Works | Pros | Cons |
|---|---|---|---|
| **A. Direct Local OAuth + In-Process MCP** | Replica hosts `http://127.0.0.1:7777/api/auth/<provider>/callback`, handles PKCE OAuth directly with Google & Microsoft, stores tokens locally, and exposes read-only tools via `createSdkMcpServer()`. | **100% private & local** (no third-party cloud holds your email tokens); free forever; strict read-only scopes; zero external SaaS dependency. | Requires a one-time ~5-minute OAuth app registration in Google Cloud Console (Gmail) and Microsoft Entra (Outlook). Each new built-in connector needs a small TS module. |
| **B. Managed Connector Platform (Composio / Arcade.dev / Nango / Pipedream Connect)** | Replica calls a connector platform's SDK/MCP endpoint. Clicking "Connect Gmail" opens their hosted OAuth flow; they manage tokens and expose 100–1,000+ pre-built app tools. | Instant 1-click "Connect" UX like ChatGPT/Claude; zero Google/Azure setup; immediate access to hundreds of apps. | Third-party cloud holds your OAuth tokens; subject to free-tier limits/pricing and external uptime. |
| **C. Hybrid (Recommended)** | **Built-in core connectors** (Gmail, Outlook) via Direct Local OAuth (or optional Composio adapter if you prefer zero-setup) **+ Universal Custom MCP Connector loader** so you can add any third-party MCP server from the UI. | Privacy & full control for your core personal email/calendar, **plus** unlimited extensibility to any third-party app via MCP. | Small one-time setup for Gmail/Outlook if using Direct Local OAuth. |

### 1.3 Important Provider Gotchas (Discovered in Research)
- **Gmail (Google OAuth on `localhost`):**
  - If a Google Cloud OAuth app is left in **Testing** mode, refresh tokens expire every **7 days**.
  - **Fix:** Switch the OAuth consent screen Publishing Status to **In Production** (no Google verification review is required for personal use—you just click *Advanced -> Go to Replica* once on the consent screen). Refresh tokens then stay valid long-term.
  - Use narrow read-only scope for Phase 1: `https://www.googleapis.com/auth/gmail.readonly`.
- **Outlook (Microsoft Graph on `localhost`):**
  - Register a free app in Microsoft Entra Admin Center with **Supported account types** set to *"Accounts in any organizational directory and personal Microsoft accounts"* (`common` authority) and **Allow public client flows = Yes** (no client secret needed; uses PKCE).
  - Use delegated read-only scopes: `User.Read`, `Mail.Read`, `offline_access`.
  - *Note:* Work/school Microsoft 365 accounts may require IT admin consent; personal Outlook/Hotmail accounts work immediately.

### 1.4 Always-On, No-Terminal PC App on Windows
Because `node.exe` spawns a console window by default on Windows, the cleanest lightweight way to keep Replica **always running silently** without heavy Electron/Chromium bundling is:
1. **Localhost Backend + Web App (`http://127.0.0.1:7777`):**
   - Runs as a single Node.js process serving both the REST/SSE API and the React web UI.
   - Installable via Chrome/Edge **"Install as App" (PWA)** so it opens in its own clean borderless window pinned to your Windows taskbar.
2. **Silent Windows System Tray Host (`ReplicaTray.exe`):**
   - A tiny (~15KB) C# WinForms tray executable compiled natively using Windows' built-in `csc.exe /target:winexe` (zero extra runtime dependencies).
   - Launches Node completely hidden (`CreateNoWindow = true`), enforces single-instance via a Mutex, and puts a **Replica icon in the system tray** with:
     - **Open Replica** (opens the web app)
     - **Status** (Running / Agent Busy)
     - **Start with Windows** (adds/removes shortcut in `shell:startup`)
     - **Restart** / **Quit**

---

## 2. Proposed Architecture

```text
┌─────────────────────────────────────────────────────────────────────┐
│                        Windows PC (Local)                           │
│                                                                     │
│  [System Tray Host] ──spawns hidden──► [Replica Node Server :7777]  │
│   (ReplicaTray.exe)                     │                           │
│                                         ├── Web UI (React + Vite)   │
│  [Browser / Installed PWA] ◄──HTTP/SSE──┤   • Onboarding Gate       │
│   http://127.0.0.1:7777                 │   • Chat & Tool Stream    │
│                                         │   • Connectors Hub        │
│                                         │   • Memory & Guardrails   │
│                                         │                           │
│                                         ├── Agent Core              │
│                                         │   • Claude Agent SDK      │
│                                         │   • PathGuard (PreToolUse)│
│                                         │   • Memory (MEMORY.md)    │
│                                         │                           │
│                                         └── Connector Engine        │
│                                             • OAuth Manager (PKCE)  │
│                                             • Built-in SDK MCPs:    │
│                                               - Gmail (read-only)   │
│                                               - Outlook (read-only) │
│                                             • Custom MCP Registry   │
│                                               (HTTP/SSE & stdio)    │
└─────────────────────────────────────────────────────────────────────┘
```

### What We Keep vs. Scrap from the Current Repo
- **Keep & Reuse:**
  - `src/guard.ts` + `test/guard.test.ts` — battle-tested Windows `PathGuard` (blocks sensitive folders, protects Replica's code & connector OAuth tokens from the agent).
  - `src/memory.ts` — `agent-home/` structure (`MEMORY.md`, `decisions.md`, daily journals, JSONL logs).
- **Scrap / Remove (for PC-first simplicity):**
  - Terminal interactive REPL (`src/channels/terminal.ts`) and CLI setup wizard (`src/setup.ts`).
  - Phone channels (`src/channels/telegram.ts`, `src/channels/whatsapp.ts`, `grammy`, `@whiskeysockets/baileys`, `qrcode-terminal`) and LAN/phone pairing auth.
  - Replace the single-file `public/index.html` with a clean component-based **React + Vite + Tailwind** frontend (`web/`).

---

## 3. User Experience Flow

### Step 1: First-Time Onboarding (In-Browser Wizard)
When you open Replica for the first time, you see a guided setup instead of a terminal prompt:
1. **Connect Claude Agent SDK (Required Gate):**
   - Auto-detects if Claude Code CLI is already authenticated on this PC, **or** lets you enter an `ANTHROPIC_API_KEY`.
   - Runs a quick connection check ("Connected to Claude ✓"). Chat stays locked until this passes.
2. **Basics & Safety:**
   - Agent name (default: `Replica`), working folder, and pre-selected sensitive blocked folders (`.ssh`, `.aws`, browser profiles, etc.).
3. **Connect Your First Apps (Optional / Can do later):**
   - Cards for **Gmail** and **Outlook** with a **Connect** button (and a **+ Add Custom Connector** button).

### Step 2: Main Workspace (Always-Open Web App)
- **Chat View:** Streaming responses, live collapsible tool-call cards (e.g., *"Searched Gmail for 'invoice'"*), stop button, new conversation button, conversation history.
- **Connectors Hub:**
  - Shows available & connected apps (Gmail, Outlook, plus any custom MCP servers you add).
  - Status badges (`Connected · Read-only`, `Not connected`, `Needs re-auth`), last synced/used time, **Connect / Disconnect / Test** buttons, and a list of tools exposed to Replica.
  - **"+ Add Custom Connector" modal:** Add any third-party **Remote MCP (HTTP/SSE URL)** or **Local MCP (`stdio` command + args + env)** so you can plug in Notion, GitHub, Slack, Calendar, etc. without touching code.
- **Memory & Guardrails View:** Inspect/edit `MEMORY.md`, view `decisions.md`, and manage blocked folders directly in the UI.
- **Settings View:** Switch Claude auth/model, toggle "Start with Windows", view daemon status.

---

## 4. Security & Token Isolation

1. **Zero Token Exposure to the Agent:** OAuth access/refresh tokens are stored in `agent-home/secrets/connectors.json`, which is added to `PathGuard`'s protected paths. The agent can **never** read the file or print your tokens—it can only invoke the connector's MCP tools.
2. **Read-Only Phase 1:** Initial Gmail and Outlook connectors request strictly read-only scopes (`gmail.readonly`, `Mail.Read`) and only register read/search tools (`search_emails`, `get_email`, `list_recent_emails`). Even if an email contains a prompt injection, the agent cannot send, delete, or modify mail.
3. **Localhost-Only Binding:** Server binds strictly to `127.0.0.1:7777` (not `0.0.0.0`) so nothing on your Wi-Fi/LAN can reach it while scoped to PC.

---

## 5. Phased Execution Plan

### Phase 1 — Clean Core + Web App + Claude Onboarding
- Strip out Telegram, WhatsApp, terminal REPL, and phone pairing.
- Set up clean backend (`src/server.ts`, `src/agent.ts`, `src/config.ts`) + React/Vite/Tailwind frontend (`web/`).
- Implement **Step 1 Onboarding Gate** (detect Claude Code login or validate Anthropic API key).
- Build core Chat UI (SSE streaming, live tool-use cards, `/stop`, `/new`), Memory viewer, and Blocked Folders manager.

### Phase 2 — Always-On Windows Experience
- Build `ReplicaTray.exe` (tiny C# WinForms tray host spawning Node silently with zero terminal window).
- Add "Start with Windows" toggle and PWA manifest so Replica can be installed as a standalone desktop window on the taskbar.

### Phase 3 — Connector Engine + First Read-Only Connectors (Gmail & Outlook)
- Build `ConnectorManager` (OAuth 2.0 PKCE loopback handler, token refresh, encrypted/isolated local token store).
- Implement **Gmail Read-Only Connector** (`gmail_list_recent`, `gmail_search`, `gmail_read_message`, `gmail_read_thread`) via `createSdkMcpServer`.
- Implement **Outlook Read-Only Connector** (`outlook_list_recent`, `outlook_search`, `outlook_read_message`) via Microsoft Graph + `createSdkMcpServer`.
- Build the **Connectors Hub UI** with Connect / Disconnect / Test flows and inline setup helper for OAuth credentials (or Composio key if chosen).

### Phase 4 — Universal Third-Party Connectors (Custom MCP)
- Add UI & backend persistence for custom **Remote HTTP/SSE MCP** and **Local `stdio` MCP** servers.
- Allow enabling/disabling individual connectors and inspecting the tools each one provides.

### Phase 5 — Future Expansion (Post-MVP)
- Write actions (drafting/sending emails, creating calendar events) gated behind an in-app **"Approve / Deny"** confirmation card.
- Background listeners / scheduled briefs (e.g., morning email summary).
- Additional first-party connectors (Google Calendar, Drive, Notion, Slack, etc.) and optional mobile access later.

---

## 6. Decisions Needed Before We Start Building

1. **Connector Auth Strategy for Gmail & Outlook:**
   - **Option A — Direct Local OAuth (100% local & private):** You do a one-time ~5-minute app setup in Google Cloud Console & Microsoft Entra and paste the Client ID into Replica. Tokens never leave your PC.
   - **Option B — Managed Connector Platform (e.g., Composio):** Zero Google/Microsoft developer console setup; instant 1-click connect for Gmail, Outlook, and 100s of other apps, but tokens live on Composio's cloud.
   - **Option C — Hybrid:** Start with Direct Local OAuth for Gmail/Outlook, plus Universal Custom MCP support for everything else.
2. **Current Codebase Cleanup:**
   - Should we initialize a git repo first and commit the current v1 state (so nothing is lost) before scrapping the terminal/Telegram/WhatsApp code for v2?
3. **Frontend Stack:**
   - **React + Vite + Tailwind** (recommended for a clean, snappy desktop web app), or keep it zero-build vanilla HTML/JS?
