<div align="center">

# Replica

**Your personal digital replica — always on, living on your PC, and connected to the apps you use every day.**

![Status](https://img.shields.io/badge/status-in%20planning%20%26%20design-6366f1)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)
![AI](https://img.shields.io/badge/AI-Claude%20Agent%20SDK-d97757)
![Protocol](https://img.shields.io/badge/connectors-MCP%20%2B%20OAuth%202.0-10b981)

[Why Replica](#why-replica) · [How it works](#how-it-works) · [App connectors](#app-connectors) · [Privacy & guardrails](#privacy--guardrails) · [Design & roadmap](#design--roadmap) · [Getting started](#getting-started)

</div>

---

## Why Replica

Most AI assistants live in a browser tab you forget to open, or a terminal window you have to manually start and babysit. They don't know your inbox, your calendar, or your ongoing threads unless you copy-paste everything in by hand.

**Replica** is built to actually act as *your* replica:

> **Always open** in a clean desktop web app (running silently in your system tray) → **connected** to your apps like Gmail and Outlook → **remembers** your preferences and decisions → **strictly bounded** by folder and permission guardrails you control.

---

## How it works

1. **Always running, no terminal window.** Replica runs quietly in the background on your PC with a Windows system tray icon. Open it anytime from your taskbar or browser—no command prompt sitting open.
2. **Connect Claude once.** On first launch, a quick in-app onboarding connects your Claude Agent SDK (via your local Claude Code login or an Anthropic API key).
3. **Connect your apps.** Authorize Gmail, Outlook, or any third-party MCP app with one click. Start **read-only** so Replica can search, summarize, and keep track of things safely before ever enabling write actions.
4. **Memory that stays yours.** Replica maintains its own long-term memory (`MEMORY.md`), an append-only decision log (`decisions.md`), and daily notes—all stored locally in your private `agent-home/` folder.

---

## App connectors

Replica uses the **Model Context Protocol (MCP)** and **OAuth 2.0 (PKCE)** so connecting apps works the same way across built-in and third-party tools:

| Connector | Initial scope | What Replica can do |
|---|---|---|
| **Gmail** | Read-only (`gmail.readonly`) | Search threads, read messages, summarize urgent emails and follow-ups |
| **Outlook** | Read-only (`Mail.Read`) | List recent inbox items, search mail, pull context from personal or M365 accounts |
| **Custom MCP apps** | Configurable (`Read-only` / `Supervised` / `Full`) | Plug in any remote HTTP/SSE or local `stdio` MCP server (Calendar, Notion, GitHub, Linear, Slack, and more) |

Write actions (drafting/sending emails, creating events) will sit behind an explicit in-app **Approve / Deny** prompt.

---

## Privacy & guardrails

Because Replica connects to your personal apps and files, safety is built into the foundation:

- **Your data stays local.** OAuth tokens, config, logs, and memory live inside `agent-home/` on your PC—never synced to a third-party connector cloud.
- **Token isolation.** OAuth tokens are stored in a protected secrets folder that the agent itself is blocked from reading. Replica can invoke a connector's tools, never inspect or print your raw credentials.
- **Folder guardrails (`PathGuard`).** A `PreToolUse` hook runs before every tool call and blocks sensitive folders (`.ssh`, `.aws`, browser profiles, credential stores, and any custom folders you add), as well as Replica's own source code.
- **Read-only by default.** New connectors start read-only so even a prompt-injection hidden inside an incoming email cannot send or delete anything.

---

## Design & roadmap

Replica is transitioning from its initial v1 prototype (terminal + phone channels) to **v2: an always-on PC web app with pluggable app connectors**.

- **Interactive UI prototype:** open [`docs/ui-design.html`](docs/ui-design.html) directly in your browser to click through onboarding, chat, the Connectors Hub, Memory & Guardrails, and Settings.
- **Interactive System & Workflow Explorer:** open [`docs/system-workflows.html`](docs/system-workflows.html) in your browser to step through the architecture map, chat + `PathGuard` + MCP flows, OAuth PKCE & refresh mutex, 4-tier data & migrations, Software Factory loop, and ADRs.
- **System Design & Evolvable Data Model:** [`docs/SYSTEM_DESIGN.md`](docs/SYSTEM_DESIGN.md)
- **Agent-First Software Factory & Context System:** [`docs/SOFTWARE_FACTORY.md`](docs/SOFTWARE_FACTORY.md)
- **Architecture & execution plan:** [`docs/PLAN.md`](docs/PLAN.md)
- **Connector & OAuth research:** [`docs/CONNECTOR_RESEARCH.md`](docs/CONNECTOR_RESEARCH.md)

### Planned phases
1. **PC Web App + Onboarding** — localhost server, streaming chat UI, Claude Agent SDK setup gate, Memory & PathGuard views.
2. **Always-On Windows Experience** — silent system tray launcher, "Start with Windows", installable desktop web app.
3. **Built-in Read-Only Connectors** — Gmail & Outlook via local OAuth (PKCE) and in-process MCP tools.
4. **Custom MCP Hub** — add any third-party remote or local MCP server from the UI.
5. **Supervised Actions & Triggers** — in-app Approve/Deny cards for write actions, scheduled briefs, and optional mobile access.

---

## Getting started

> The v2 desktop web app is currently in the design/build phase. The working v1 prototype (terminal + web/Telegram/WhatsApp) is in `src/` and can be run today:

**Requirements:** Node.js 20+, and either Claude Code logged in on this PC or an Anthropic API key.

```powershell
git clone https://github.com/Burhan3737/replica.git
cd replica
npm install
npm start
```

Or double-click **`Replica.cmd`** on Windows. Run `npm run setup` anytime to change settings, and `npm test` / `npm run typecheck` to run checks.

---

## Repository structure

```text
src/               Core runtime, Claude Agent SDK loop, PathGuard, memory, channels
public/            Current v1 web client
test/              Unit tests (PathGuard, message splitting, channel routing)
docs/              v2 architecture plan, connector research, interactive UI mockup
.githooks/         Pre-commit secret & personal-data guard
```

Git ignores everything personal or machine-specific (`agent-home/`, `secrets/`, `.env*`, tokens, local databases, logs, and `.agentTempWork/`). See [`AGENTS.md`](AGENTS.md) for repository privacy rules.
