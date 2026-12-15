# Replica

## About

**Replica** is built around a simple idea: an AI agent that actually acts as *your* personal replica.

Instead of living inside a browser tab you forget about or a terminal window you have to manually launch, Replica is designed to be **always on, always open, and connected to the apps you already use** (starting with Gmail, Outlook, and extensible third-party MCP connectors). It runs on your PC powered by the **Claude Agent SDK**, keeps its own long-term memory and decision log, respects strict folder guardrails so sensitive data stays off-limits, and connects to your tools through secure, permission-scoped connectors you control.

**Current Status & v2 Roadmap (PC Web App + App Connectors):**
- [v2 Architecture & Execution Plan](docs/PLAN.md) — shifting from terminal-first CLI to an always-on PC web app (system tray + localhost UI) with first-run Claude SDK onboarding and pluggable connectors.
- [Connector Architecture Research](docs/CONNECTOR_RESEARCH.md) — self-hosted multi-user OAuth (Google/Gmail CASA & Microsoft Entra), Composio comparison, and lessons from T3 Code's MCP Gateway.
- [Interactive UI Design Prototype](docs/ui-design.html) — open directly in your browser to click through the onboarding flow, chat, Connectors Hub, Memory & Guardrails, and Settings.

---

## Current v1 Prototype (Terminal + Phone Channels)

A personal agent that lives on your PC and that you talk to from your phone.

- Runs on this machine, in **its own terminal window**, on the Claude Agent SDK.
- Reach it from your phone via **Telegram**, **WhatsApp**, or the built-in **Replica web app**, or
  type in its terminal.
- On first start it asks which **folders to block**; it can never touch them.
- It keeps its own **memory and decision log** in its own folder (`agent-home/`) and manages it itself.

```
 phone ──Telegram──┐
 phone ──WhatsApp──┤
 phone ──web app───┼──► Replica (this PC) ──► Claude Agent SDK ──► tools (shell, files, web…)
 PC terminal ──────┘        │                        ▲
                            │                        └── folder guard (PreToolUse hook) denies blocked paths
                            └── agent-home/  memory, decisions, logs, config
```

## Start

Requirements: Node.js 20+, and either an Anthropic API key or Claude Code logged in on this PC.

```powershell
npm install
npm start          # runs in the current terminal
```

Or double-click **`Replica.cmd`** to open Replica in its own window (Windows Terminal if installed).

The first start runs a short setup:

1. **Name and root folder.** The agent's working directory. Default is the drive root, e.g. `C:\`.
2. **Blocked folders.** It offers the places on this PC that hold keys, passwords and browser data
   (`.ssh`, `.aws`, browser profiles, Windows credential stores…), then lets you add your own.
3. **Telegram** (optional): paste a bot token from @BotFather.
   **WhatsApp** (optional): choose "my own WhatsApp" or "a separate number" (see below).
4. **Web app**: choose a port (default 7777) and who can reach it: your Wi-Fi/LAN, only
   Tailscale, or only this PC.
5. **Model and API key** (optional). Leave the key empty to use this PC's Claude Code login.

Change anything later with `npm run setup`.

## Connect your phone

**Web app (same Wi-Fi).** On startup, the terminal prints a login link and a QR code. Scan it with
your phone. The link is **single-use and expires after 15 minutes**; it gives that phone its own
login session (90 days). Need another link? Type `/link` in the terminal. You can also open the page
and paste the access token shown in the terminal. Tip: "Add to Home Screen" makes it feel like an
app. The first time, Windows Firewall asks whether to allow Node.js; allow it on **Private**
networks only. LAN traffic is plain HTTP, so on shared or public Wi-Fi use Tailscale instead.

**Web app (anywhere).** Install [Tailscale](https://tailscale.com) on the PC and the phone, then
choose "Only over Tailscale" in `npm run setup`. Traffic is encrypted and the app is invisible to
your LAN. For HTTPS, run `tailscale serve 7777`. Do **not** port-forward this to the open internet:
whoever logs in controls your PC.

**Telegram (anywhere).** Create a bot with @BotFather, then paste the token during setup. On first
start the terminal shows `Telegram pairing: send "/pair 12345678"`. Send that to your bot within
10 minutes. The code works once and is cancelled after 5 wrong tries. To pair another account
later, type `/pair` in the terminal. Unpaired accounts get no reply at all; they're noted in the
terminal. No public URL or port forwarding is needed: Replica polls Telegram. Telegram bot chats
are not end-to-end encrypted.

**WhatsApp (anywhere).** Replica links to WhatsApp as a *linked device*, the same way WhatsApp
Web does, using the open-source [Baileys](https://baileys.wiki) library. On start, a QR code
appears in the terminal. On your phone, open WhatsApp > Settings > Linked devices > Link a device,
then scan it. Pick one of two modes in setup:

- **My own WhatsApp:** link your own account, then talk to Replica in your **"Message yourself"**
  chat. Replica reads only your own messages in that chat; all your other chats are ignored. Its
  replies start with `*Replica:*`.
- **A separate number:** link a spare number (a second SIM, or WhatsApp Business on the same
  phone with another number). Message that number from your phone. Strangers are ignored; pair
  yourself by sending the `/pair` code shown in the terminal, exactly like Telegram.

> **Risk:** this is not an official WhatsApp API. Automating an account is against WhatsApp's
> terms and the linked number **can be banned**. A spare number is the safe choice; low-volume
> personal use is lower risk, but there is no guarantee. Meta's official Cloud API isn't a
> practical alternative for a personal agent: it needs a Meta business account and a public
> webhook, charges per message, and since January 2026 restricts general-purpose AI assistants.

The link stays valid across restarts. Its session keys live in `agent-home/whatsapp-auth/`, which
the agent can't read. `/wa-unlink` (terminal) logs out; `/wa-link` shows a new QR code. If you
remove the device from your phone, Replica notices and asks you to link again. Groups,
broadcasts and channels are ignored. Text messages only for now. If self-chat messages aren't
being picked up, start Replica with `REPLICA_WA_DEBUG=1`. It then logs message ids and sender ids,
but not contents, to `agent-home/logs/whatsapp-debug.log`.

## Talking to it

Send anything. These commands work in every channel:

| Command | What it does |
|---|---|
| `/status` | What it's doing right now |
| `/stop` | Stop the current task and clear the queue |
| `/new` | Start a fresh conversation (long-term memory is kept) |
| `/memory` | Show its `MEMORY.md` |
| `/blocked` | List blocked folders |
| `/block <path>` | Block another folder, effective immediately |
| `/unblock <path>` | Unblock. **PC terminal only**, so a lost phone can't widen access |
| `/pair`, `/unpair` | Open a Telegram/WhatsApp pairing window, or remove all paired accounts. PC terminal only |
| `/wa-link`, `/wa-unlink` | Show a WhatsApp QR code to link, or unlink WhatsApp. PC terminal only |
| `/link` | New single-use phone login link and QR code. PC terminal only |
| `/logout-all` | Log out every phone from the web app. PC terminal only |

Messages are handled one at a time; extra ones queue. The conversation continues across restarts
(the session id is saved). The terminal window mirrors every channel: what you sent from the
phone, each tool the agent runs, anything blocked, and the cost of each reply.

## Its home folder: `agent-home/`

| Path | Written by | Contents |
|---|---|---|
| `memory/MEMORY.md` | agent | durable facts: you, your preferences, this PC, ongoing threads |
| `memory/decisions.md` | agent | append-only decision log: date, decision, why, who decided |
| `memory/journal/YYYY-MM-DD.md` | agent | daily notes when useful |
| `workspace/` | agent | its own scratch files |
| `logs/YYYY-MM-DD.jsonl` | Replica | raw log of every message and reply, with cost |
| `state.json` | Replica | current conversation session id |
| `config.json`, `.env`, `web-sessions.json`, `whatsapp-auth/` | setup / Replica | settings, tokens, API key, hashed web sessions, WhatsApp link keys. **The agent cannot read these.** |

`MEMORY.md` and recent decisions are injected into the agent's instructions on every message, so
it always "remembers" without having to look. Move the home with the `REPLICA_HOME` env var.
The folder is git-ignored.

## How folder blocking works, and its limits

A `PreToolUse` hook runs before **every** tool call, including subagents'. In the Agent SDK a hook
deny overrides every permission mode. The guard:

- resolves file-tool paths (Read/Write/Edit…) and denies anything inside a blocked folder. It
  checks both the path as written and its real location, so 8.3 short names (`C:\PROGRA~1`),
  junctions, symlinks, `\\localhost\C$\…`, `\\?\` prefixes, NTFS streams (`x::$DATA`) and
  trailing dots don't get around it;
- refuses Glob/Grep searches that sit inside a blocked folder **or would recurse into one** (so
  "search all of C:\" is refused; the agent searches narrower folders);
- scans shell commands and other tools' arguments for blocked paths in any common spelling:
  `C:\x`, `c:/x`, `/c/x`, `~`, `%USERPROFILE%`, `$env:USERPROFILE`, `${env:X}`, `$home`, relative
  paths, `-Path:x`, `if=x`. It resolves relative paths against every directory the shell has `cd`-ed
  into, including `cd /d` and `Set-Location -Path`;
- always protects **the whole Replica folder** (code, launcher, phone UI, settings), so the agent
  can't edit its own guard. The one exception is its home, `agent-home/`, minus the secret files
  in it.

The agent is also told which folders are off-limits, so it normally doesn't try.

**Limits:** shell checks are string-based. Wildcards (`C:\Sec*`), paths assembled at runtime,
symlinks/junctions, or a script that computes a path can get past them. For hard isolation, run
Replica under a separate Windows user and deny that user access to those folders with NTFS
permissions. The agent runs with permission prompts off, because a phone can't answer them, and is
told to ask before destructive actions.

## Development

```powershell
npm test           # guard + message-split tests
npm run typecheck
```

Code map: `src/index.ts` (startup), `src/setup.ts` (first-run wizard), `src/agent.ts` (queue, SDK
calls, commands), `src/guard.ts` (folder guard), `src/memory.ts` (home folder, system prompt, log),
`src/channels/{terminal,telegram,whatsapp,web}.ts`, `src/channels/text.ts` (message splitting, pairing), `public/` (phone UI).

## Decisions so far

- **Channels: Telegram, own web app, and WhatsApp via Baileys (opt-in).** WhatsApp's official
  Cloud API needs a Meta business account and a public webhook, charges per message, and
  restricts general-purpose AI assistants (2026 terms), so it doesn't fit a personal agent.
  Baileys (v7, WebSocket-based, no browser) was chosen over whatsapp-web.js, which drives a
  headless Chromium and breaks when WhatsApp Web changes. Both carry the same ban risk; setup
  says so and recommends a spare number.
- **TypeScript + Claude Agent SDK**, run with `tsx` (no build step).
- **Isolated from Claude Code settings** (`settingSources: []`). Replica has its own identity and
  memory, and doesn't pick up your coding-session CLAUDE.md or settings.
- **Auth:** Anthropic documents API-key auth for Agent SDK apps. Using your Claude Code login works
  on this PC, but the docs don't explicitly cover personal use of subscription auth via the SDK.
  Add a key with `npm run setup` if you want to be on the documented path.

## Open questions for later

What else to store in memory (contacts, routines, project notes?), whether it should run at
Windows startup, voice and image messages from the phone, approve-before-acting for risky commands
(a "yes/no" button on the phone), scheduled tasks, and running it on another machine.
