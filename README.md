<div align="center">

# Replica

**Your living personal digital replica — always on, right in front of you by text or local voice, with your tasks, routines, and everyday apps in one calm space.**

![Status](https://img.shields.io/badge/status-in%20design-6366f1)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)
![Engines](https://img.shields.io/badge/AI-Claude%20%7C%20OpenCode%20%7C%20Codex-d97757)
![Protocol](https://img.shields.io/badge/connectors-MCP%20%2B%20OAuth%202.0-10b981)
![Voice](https://img.shields.io/badge/voice-local%20STT%20%26%20TTS-0ea5e9)

[Why Replica](#why-replica) · [How it feels](#how-it-feels) · [App connectors](#app-connectors) · [Privacy & guardrails](#privacy--guardrails) · [Design & roadmap](#design--roadmap) · [Getting started](#getting-started)

</div>

---

## Why Replica

Most AI assistants are trapped in a browser tab you forget to open, buried behind a crowded sidebar of disposable *"Chat #47"* threads, or stuck in a terminal window you have to babysit. They don't know your inbox, your ongoing tasks, or your decisions unless you copy-paste everything in by hand.

**Replica** is built to feel like *your* actual replica:

> **One living presence** you talk to by text or voice → **your tasks right in front of you** → **connected** to the apps you use every day → **runs routines** at the autonomy level you choose → **strictly bounded** by privacy guardrails you control.

---

## How it feels

- **An open, calm space—no sidebar clutter.** No endless list of old chats. You open Replica to a quiet canvas with **your living Replica avatar** right in the center—listening, thinking, and responding in one continuous relationship, with past history searchable whenever you need it.
- **Tasks front-and-center.** Right below Replica, see what **Needs Attention**, what's **Running** quietly in the background, and what's in your **Backlog**. Click any task to step inside it, review progress, approve or decline an action, and talk through that specific task with Replica right beside you.
- **Talk or type with local voice.** Dictate naturally using on-device speech-to-text, and toggle Replica's local voice replies on or off anytime—no third-party voice cloud required.
- **Workflows & routines on your terms.** Set up morning briefs, inbox watchers, follow-up reminders, and recurring check-ins with clear, plain-English autonomy levels: **Notify only**, **Ask before acting**, or **Run automatically**.
- **Pluggable AI engines—zero lock-in.** Bring **Claude**, **OpenCode**, or **OpenAI Codex**. Your Primary Engine talks to you and can delegate heavy work to other connected engines, while your memory, apps, and guardrails stay yours even if you switch.
- **Built for everyone: PC → 24/7 Family Server → Cloud.** Runs silently in the background on your Windows PC today (no open terminal window), and is designed from day one to scale to an always-on 24/7 server so non-technical family members can sign in from any browser or phone—each with their own private workspace.

---

## App connectors

Replica uses the **Model Context Protocol (MCP)** and **OAuth 2.0 (PKCE)** so connecting built-in and third-party apps works the same way everywhere:

| Connector | Initial scope | What Replica can do |
|---|---|---|
| **Gmail** | Read-only (`gmail.readonly`) | Search threads, read messages, surface urgent emails and follow-ups |
| **Outlook** | Read-only (`Mail.Read`) | List recent inbox items, search mail, pull context from personal or M365 accounts |
| **Custom MCP apps** | Configurable (`Read-only` / `Supervised` / `Full`) | Plug in any remote HTTP/SSE or local `stdio` MCP server (Calendar, Notion, GitHub, Linear, Slack, and more) |

Write actions—like drafting or sending emails and creating events—sit behind an explicit in-app **Approve / Decline** step until you choose to grant more autonomy.

---

## Privacy & guardrails

Because Replica connects to your personal apps, voice, and files, safety is built into the foundation:

- **Your data stays yours.** Memory (`MEMORY.md`), your decision log (`decisions.md`), daily notes, config, and logs live in your private `agent-home/` folder—never synced to a third-party connector cloud, and exportable anytime.
- **Token isolation.** OAuth credentials are stored in an encrypted vault that the agent itself is blocked from reading. Replica can use a connector's tools, never inspect or print your raw tokens.
- **Folder guardrails (`PathGuard`).** Every tool call is checked before it runs, automatically blocking sensitive locations (`.ssh`, `.aws`, browser profiles, credential stores, and any custom folders you protect).
- **Read-only by default.** New connectors start read-only so an untrusted message or prompt injection inside an incoming email can never send, delete, or modify anything without your approval.

---

## Design & roadmap

Replica is transitioning from its initial v1 prototype (terminal + phone channels) to **v2: an avatar-first, always-on personal replica with spatial tasks, local voice, workflows, and pluggable apps & engines**.

- **Interactive UI & Workflows prototype:** open [`docs/ui-design.html`](docs/ui-design.html) in your browser to explore the avatar-first stage, spatial task board, Task Inside view, local voice controls, Workflows, Apps Hub, Memory, and Settings.
- **Interactive System & Workflow Explorer:** open [`docs/system-workflows.html`](docs/system-workflows.html) in your browser to walk through the architecture map, `PathGuard` + MCP flows, OAuth PKCE, 4-tier data model, and deployment topologies.
- **System Design & Evolvable Data Model:** [`docs/SYSTEM_DESIGN.md`](docs/SYSTEM_DESIGN.md)
- **Persistent Memory & Proactive Engine:** [`docs/MEMORY_AND_PROACTIVE.md`](docs/MEMORY_AND_PROACTIVE.md)
- **Agent-First Software Factory:** [`docs/SOFTWARE_FACTORY.md`](docs/SOFTWARE_FACTORY.md)
- **Architecture & execution plan:** [`docs/PLAN.md`](docs/PLAN.md)
- **Connector & OAuth research:** [`docs/CONNECTOR_RESEARCH.md`](docs/CONNECTOR_RESEARCH.md)

### Planned phases

1. **Avatar-First Web App & Onboarding** — open canvas with the living Replica avatar, spatial task stage, Task Inside view, local voice (STT + TTS), and pluggable engine setup.
2. **Always-On Windows Experience** — silent system tray host, "Start with Windows", and an installable desktop web app with no visible terminal window.
3. **Built-in Read-Only Connectors** — Gmail and Outlook via direct OAuth 2.0 (PKCE) and isolated encrypted token storage.
4. **Custom MCP Hub & Workflows** — plug in any remote or local MCP server and run scheduled or event-triggered routines with plain-English autonomy controls.
5. **Supervised Actions & 24/7 Family Server** — in-app Approve/Decline action cards, proactive notifications, and an always-on self-hosted server so family members can use Replica from any browser or phone.

---

## Getting started

> The v2 web app is currently in the design phase. The working v1 prototype (terminal + web/Telegram/WhatsApp) is in `src/` and can be run today:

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
src/               v1 runtime, agent loop, PathGuard, memory, and channels
public/            v1 web client
test/              Unit tests (PathGuard, message splitting, channel routing)
docs/              v2 interactive UI & system prototypes, architecture, and connector research
.githooks/         Pre-commit secret & personal-data guard
```

Git ignores everything personal or machine-specific (`agent-home/`, `secrets/`, `.env*`, tokens, local databases, logs, and `.agentTempWork/`). See [`AGENTS.md`](AGENTS.md) for repository privacy rules.
