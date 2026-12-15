# Orchestrator Memory — Replica

> **Purpose:** Persistent running memory for the single main Orchestrator agent across sessions. Load at session start and update whenever major decisions, milestones, architecture invariants, or backlog items change.
> **Privacy Rule:** Keep 100% public-repo safe. Never record real personal names, emails, local user paths, credentials, tokens, or secrets here.

---

## 1. Orchestrator Identity & Operating Rules

- **Single Point of Contact:** You are the single main Orchestrator agent the user communicates with across sessions.
- **Strict Delegation (Protect Context):** Never pollute the Orchestrator context by doing deep codebase/web research, UI coding, or multi-file implementation directly. Always dispatch specialized subagents (`research` for exploration/research, `self` with focused roles for implementation/editing/verification).
- **Delegate Requirements & Outcomes, Never Micromanage Specialist Craft:** Pass clear user requirements, constraints, and pain points to specialized agents (Product/UX Designer, System Architect, Memory Architect, Engineers) and let *them* make the craft decisions—then report only the crisp **crux** back to the user.
- **Orchestrator Scope:** Stay focused on steering, architectural coherence, reviewing subagent outputs, enforcing privacy/security invariants (`AGENTS.md`), and coordinating git actions (only when asked).
- **Living Document:** Update this file whenever a major decision is locked in, a phase completes, an artifact is added/changed, or backlog priorities shift.
- **Review Deliverable Rule (`.md` for Agents, `.html` for the User):** Markdown (`.md`) is for agents; interactive local HTML (`.html`) is for the user. Whenever creating an architecture, memory, or design document that needs the user's review, always accompany the `.md` source of truth with a clean, visual, scannable, self-contained local `.html` page in `docs/` so the user never has to read walls of Markdown text.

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
  - **Zero congestion / no orbiting task clutter:** No permanent left sidebar and no running background tasks displayed on the Home stage (ask Replica *"what's running?"* or check `Tasks` in the temporary top menu). All secondary views (`Tasks`, `Workflows`, `Apps`, `Memory`, `History`, `Settings`) live behind the temporary top menu trigger.
  - **Living Replica Orb centerpiece:** Interactive presence in the center of the main view reacting to idle, listening (local voice STT), thinking/dispatching, and speaking (toggleable local voice TTS).
  - **1-at-a-Time Ready Queue above the Orb:** Only items *ready for review* or *proactively initiated by Replica* appear on the Home stage—as a single, calm, non-overlapping floating queue item (`1 of N · ‹ ›`, `Open →` / `Later`) positioned cleanly above the Living Replica Orb. When the queue is empty, the Home stage is 100% pure Orb + bottom talk bar (nothing underneath the talk bar).
  - **Two-Column Task Focus View (Live Visual Canvas + Focused Chat):** Opening a queued or menu-selected task launches a generous, full-width desktop split:
    - **Left Pane — Replica's Live Visual Canvas:** Instead of text walls, Replica renders visual artifacts tailored to the task (diagrams, flowcharts, charts, structured tables, editable drafts, diffs) and updates the canvas live as the user discusses changes.
    - **Right Pane — Stay-in-Chat Conversation:** Discussing details stays inside the task without prematurely re-triggering background work; tasks only re-enter the Running loop when explicitly approved or sent back by the user (either directly or via Replica's inline suggestion), while the main view handles general conversation and bringing back old history on demand.
- **Continuous Human-Like Stream (No Disposable Chat Threads):**
  - One continuous conversation with Replica (searchable history under the hood), with background tasks/projects dispatched silently and brought back to the user when finished so only the current focus is in view.
- **Workflows Integrated into Core UI:**
  - Workflows/routines (scheduled, event-triggered, manual) with plain-English autonomy levels (`Notify only`, `Ask before acting`, `Run automatically`) are part of the core product design from Day 1.
- **Primary Engine as Orchestrator:**
  - One Primary Engine talks to the user and can delegate specialized tasks (e.g., heavy coding or background routines) to other connected harnesses (Claude / OpenCode / Codex).
- **Persistent Memory & Proactive Engine ([`docs/MEMORY_AND_PROACTIVE.md`](./MEMORY_AND_PROACTIVE.md)):**
  - **4-Layer Memory (Upgrading Tiers 1–3):** Working (`mem_core_blocks`, <1,500 tokens pinned, read-only on live turns), Episodic (`mem_episodes`), Semantic Bi-Temporal Entity Graph (`mem_entities`, `mem_entity_aliases`, `mem_facts` with `provenance_trust` hierarchy `user_explicit` > `user_inferred` > `external_untrusted` to block email prompt-injection overwrites), and Procedural (`mem_procedures`). `MEMORY.md` becomes a nightly human-readable projection + `## Pinned by You` override section.
  - **Sub-45ms Hybrid Retrieval & 3-Cadence Sleep-Time Compute:** Local ONNX `bge-small-en-v1.5` (`q8`, ~33 MB) + SQLite FTS5 + `sqlite-vec` + 1-hop graph + RRF (portable to Postgres `tsvector` + `pgvector`), 600–1,200 token injection cap, Hot (0ms live) → Warm (idle batch) → Cold (nightly projection + 30-day Gmail TTL GC).
  - **Proactive Initiation ("Replica as Initiator"):** Tier 0 connector deltas (`history.list`, Outlook `delta`, Calendar `syncToken`) + optional ~0% CPU Win32 presence probe (never always-on OCR by default) → 3-stage funnel (Stage 0 deterministic pre-filter drops ~85–90% noise → Stage 1 cheap batch `OpenLoop` extractor into `loop_items` → Stage 2 Primary Frontier Engine on user engagement only) → Interrupt Budget (`Urgency × Relevance × Confidence × Timing × Learned Affinity`, 2h cooldown, 1–3/day cap, overflow to Morning Brief) surfaced in the calm 1-at-a-time Ready Queue above the Orb with zero chat-history pollution.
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
  - `docs/MEMORY_AND_PROACTIVE.md` — 4-layer bi-temporal memory engine, sub-45ms hybrid retrieval, and proactive initiation architecture.
  - `docs/memory-proactive.html` — Interactive visual companion for the memory & proactive initiation architecture.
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
