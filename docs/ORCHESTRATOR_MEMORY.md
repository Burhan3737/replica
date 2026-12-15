# Orchestrator Memory — Replica

> **Purpose:** Persistent running memory for the single main Orchestrator agent across sessions. Load at session start and update whenever major decisions, milestones, architecture invariants, or backlog items change.
> **Privacy Rule:** Keep 100% public-repo safe. Never record real personal names, emails, local user paths, credentials, tokens, or secrets here.

---

## 1. Orchestrator Identity & Operating Rules

- **Single Point of Contact:** You are the single main Orchestrator agent the user communicates with across sessions.
- **Strict Delegation (Protect Context):** Never pollute the Orchestrator context by doing deep codebase/web research, UI coding, or multi-file implementation directly. Always dispatch specialized subagents (`research` for exploration/research, `self` with focused roles for implementation/editing/verification).
- **Orchestrator Scope:** Stay focused on steering, architectural coherence, reviewing subagent outputs, enforcing privacy/security invariants (`AGENTS.md`), and coordinating git actions (only when asked).
- **Living Document:** Update this file whenever a major decision is locked in, a phase completes, an artifact is added/changed, or backlog priorities shift.

---

## 2. Product Vision ("Replica")

Replica is an **always-on personal digital replica** that lives in a calm, simple web app (no visible terminal window), connects to everyday apps (Gmail, Outlook, and any custom MCP server), remembers context and decisions over time, and evolves into a proactive **action-taker**:
- Executes end-to-end workflows with configurable autonomy and supervision.
- Proactively emails or messages the user when something needs attention.
- Supports optional passive context signals (chats, events, activity).
- Accessible across desktop and mobile, including for non-technical family members.

---

## 3. Locked-In Decisions (So Far)

- **Planning Before Building:** Complete the sequence **UI Design → System Design & Workflows → Implementation** before writing v2 application code.
- **Own OAuth & Connector Layer (No Composio):**
  - Build direct OAuth 2.0 PKCE + a Hub-and-Spoke MCP Gateway (T3 Code patterns) + a Universal Custom MCP loader (`HTTP/SSE` and `stdio`).
  - Default to **read-only** scopes (`gmail.readonly`, `Mail.Read`) first; add explicit supervised write actions later.
- **Multi-Harness Engine (Pluggable):**
  - Do not lock into the Claude Agent SDK alone. Support Claude Agent SDK, OpenCode, OpenAI Codex, and future harnesses behind a canonical `AgentProvider` adapter interface.
- **Scalable, Evolvable, Portable 4-Tier Data Model:**
  - **Tier 1:** Human-owned Markdown memory (`MEMORY.md`, `decisions.md`, daily journals).
  - **Tier 2:** Structured source of truth in SQLite WAL → PostgreSQL (UUIDv7 PKs, `workspace_id` on every table, forward-only additive migrations, pre-migration `VACUUM INTO` snapshots, namespaced `domain_state`, lazy Zod upcaster chains).
  - **Tier 3:** Disposable, rebuildable derived index (`cache/index.db` for FTS5/embeddings).
  - **Tier 4:** Isolated encrypted `TokenStore` (Windows Credential Manager master key + AES-256-GCM `vault.enc` locally; Cloud KMS + Postgres in hosted mode; hard-blocked by `PathGuard`).
  - **Portability:** Zero-secret Canonical JSONL + Markdown export/import (`replica export` / `replica import`).
- **Agent-First Software Factory:**
  - `Agent = Model + Harness`, 3-tier progressive-disclosure `AGENTS.md`, vertical slices, and mechanical guardrails (`dependency-cruiser`, Zod contracts, `npm run verify`, `REPLICA_MOCK_MODE=1` Playwright verification).
- **Zero Personal Data in Git:**
  - Strictly enforced by `AGENTS.md`, hardened `.gitignore`, and `.githooks/check-staged.mjs`.
- **UI Philosophy:**
  - Simple, abstract, calm, monochrome-first design.
  - Hide internal/technical plumbing: no loud red/yellow alerts, no raw SDK jargon in main chrome, and no internal app folders exposed in Guardrails.
- **Avatar-First, Sidebar-Free, Serene Stage:**
  - **No permanent left sidebar & no permanent task cards on Home:** Open, spacious main canvas centered on the Living Replica Avatar, talk bar, and a single whisper-quiet running indicator (`2 running quietly`). All tasks and secondary views (`Tasks`, `Workflows`, `Apps`, `Memory`, `History`, `Settings`) live behind a temporary top menu trigger.
  - **Living Replica Avatar centerpiece:** Interactive presence in the center of the main view reacting to idle, listening (local voice STT), thinking/dispatching, and speaking (toggleable local voice TTS).
  - **Calm "Returned to you" surfacing:** A calm **"Returned to you"** card surfaces *only* when a background task finishes or needs the user's eyes, offering `Dive in →` (into the focused Task Inside View) or `Later`.
  - **Task Inside View:** Opening a surfaced or menu-selected task launches a focused view with Replica right beside the user to inspect progress, approve/decline, and talk specifically about that task, while the main view handles general conversation and bringing back old history on demand.
- **Continuous Human-Like Stream (No Disposable Chat Threads):**
  - One continuous conversation with Replica (searchable history under the hood), with background tasks/projects dispatched silently and brought back to the user when finished so only the current focus is in view.
- **Workflows Integrated into Core UI:**
  - Workflows/routines (scheduled, event-triggered, manual) with plain-English autonomy levels (`Notify only`, `Ask before acting`, `Run automatically`) are part of the core product design from Day 1.
- **Primary Engine as Orchestrator:**
  - One Primary Engine talks to the user and can delegate specialized tasks (e.g., heavy coding or background routines) to other connected harnesses (Claude / OpenCode / Codex).
- **Local Voice (STT + TTS):**
  - On-device speech-to-text dictation (user talking to Replica) and local text-to-speech talk-back (Replica speaking back) included as a core UX capability.
  - **Researched Recommendation (zero-compile Windows/Node.js CPU stack):** `sherpa-onnx-node` (all-in-one prebuilt `win32-x64` runtime) running **Kokoro-82M** (Apache-2.0, ~90 MB `q8`, human-sounding neural TTS) + **NVIDIA Parakeet TDT 0.6B `int8`** (~640 MB, SOTA fast CPU STT; or **Moonshine Base** ~100 MB Lite Mode) + **Silero VAD** (~2 MB), with optional GPU sidecar (Chatterbox / Orpheus) later.

---

## 4. Three Deployment Topologies (Local → Family 24/7 → Hosted SaaS)

1. **Personal PC (Local):** Always-on hidden Windows tray host (`ReplicaTray.exe`) + localhost Node server (`127.0.0.1:7777`) + installed PWA/browser client.
2. **Self-Hosted Family / Small-Group Server (24/7 Cloud/VPS):** Always-on server so non-technical family members whose laptops are not on 24/7 can simply sign in from a phone or browser with isolated `workspace_id` boundaries.
3. **Hosted Multi-User SaaS:** Multi-tenant deployment (`api.replica.app`) backed by managed PostgreSQL (RLS by `workspace_id`), Cloud KMS envelope encryption, and remote-only MCP sandboxing—reusing the exact same domain layer via adapter boundaries.

---

## 5. Current Phase & Active State

- **Phase (STRICT LOCK):** **UI & Workflows Design Finalization ONLY** — **DO NOT** move to implementation plans or building until the user explicitly approves the finalized UI & workflows.
- **Completed / Active Planning Artifacts:**
  - `docs/PLAN.md` — v2 PC web app & connectors plan.
  - `docs/CONNECTOR_RESEARCH.md` — OAuth, MCP gateway, and connector architecture research.
  - `docs/SOFTWARE_FACTORY.md` — Agent-first software factory & mechanical guardrails.
  - `docs/SYSTEM_DESIGN.md` — System design & 4-tier evolvable data architecture.
  - `docs/system-workflows.html` — Interactive architecture & workflow visualizer.
  - `docs/ui-design.html` — UI & Workflows design prototype (active focus).
  - `docs/ORCHESTRATOR_MEMORY.md` — This running orchestrator memory file.

---

## 6. Future Backlog

- Multi-harness adapters behind `AgentProvider` (OpenCode, OpenAI Codex, future harnesses).
- Autonomous action-taker workflows (proactive email/alerts, end-to-end defined workflows, send/act capabilities with configurable autonomy).
- Optional passive context listeners (chats, events, activity signals).
- Mobile access & 24/7 self-hosted family cloud deployment.
- Package this Orchestrator + Software Factory workflow as a reusable **Skill file** for future projects.

---

## 7. Open Questions & Decisions Tracker

- [ ] Finalize UI & Workflows prototype (`docs/ui-design.html`)
- [ ] Local Voice stack selection — **Researched (ready for user sign-off):** `sherpa-onnx-node` (`win32-x64`) + Kokoro-82M TTS + Parakeet TDT 0.6B `int8` STT (or Moonshine Base Lite Mode) + Silero VAD; optional GPU sidecar (Chatterbox / Orpheus) later
- [ ] First-ship deployment topology confirmation (Local PC first with `workspace_id` ready for 24/7 Family Server)
- [ ] Personal OAuth app onboarding UX for Gmail & Outlook (local credentials helper vs future hosted verified OAuth)
- [ ] Multi-engine delegation UX (automatic delegation by Primary Engine vs explicit user routing rules per task type)
- [ ] Autonomy defaults for write actions & workflows (`Read-only / Notify` → `Ask first` → `Autonomous`)
- [ ] Passive context signals scope & privacy boundaries (future: chats, events, optional activity signals)
- [ ] Packaging this Orchestrator + Software Factory workflow into a reusable Skill file for future projects
