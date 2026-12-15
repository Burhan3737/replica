# Replica Software Factory & Context Architecture

> **Purpose:** Authoritative engineering specification for building and evolving Replica as an **agent-first software factory**. Every convention, boundary, script, and verification loop in this document is designed so coding agents can implement, verify, and ship changes autonomously with high reliability while humans orchestrate, review, and interrogate the system effortlessly.

---

## 1. Core Philosophy: `Agent = Model + Harness`

In Replica, **the model is a commodity; the harness is the moat.** Capability scales with how clear the context is, how tight the feedback loops are, and how reliably mechanical checks catch mistakes before a human ever sees a diff.

### Operating Principles

1. **Agents are the primary code authors; humans are the orchestrators.**
   Humans define intent, approve architecture and security tradeoffs, and inspect or understand the codebase *through* agents rather than by manually tracing files line-by-line.
2. **When human-editing cleverness conflicts with autonomous agent reliability, optimize for agents.**
   - **Explicitness over cleverness:** Prefer boring, linear control flow over metaprogramming, reflection, decorators, or implicit conventions.
   - **Flat, predictable naming:** File names state what they do (`gmail-connector.ts`, `oauth-token-store.ts`, `chat-stream.routes.ts`). Avoid generic dumping grounds (`utils.ts`, `helpers.ts`, `misc.ts`).
   - **Small, context-sized files (~150–300 lines):** Every module should fit comfortably in a single read with room to spare. If a file crosses ~350 lines, split it along a clear responsibility seam.
   - **Zero magic globals:** No implicit singletons, hidden `process.env` reads scattered through business logic, or ambient mutation. Pass dependencies explicitly (configuration, logger, token store, clock, SDK client).
   - **Mechanical guardrails over prose:** If a rule matters (layer boundaries, token isolation, strict nullability, dead doc links), enforce it in TypeScript, ESLint, `dependency-cruiser`, or a verification script—not just in a markdown paragraph.
3. **How humans effortlessly understand an agent-optimized codebase:**
   - **Crisp architectural maps** in `AGENTS.md` and `docs/architecture/` give an instant mental model.
   - **Single-source-of-truth contracts** in `packages/contracts` define every API route, SSE event, connector tool schema, and config shape in one place.
   - **High-signal, anti-drift context** means any human can ask an agent *"how does Gmail token refresh work?"* or *"what blocks the agent from reading OAuth tokens?"* and get a fast, exact, file-linked answer grounded in live code.

---

## 2. 3-Tier Progressive-Disclosure Context System

Dumping every rule and doc into one giant prompt degrades agent accuracy and guarantees doc rot. Replica uses a **3-tier progressive-disclosure hierarchy** so agents load only the context relevant to the task at hand.

```text
Tier 1: /AGENTS.md                     (~80-100 lines, always loaded — router + hard rules)
   │
   ├── Tier 2: packages/*/AGENTS.md    (~30-60 lines each, loaded when touching that slice)
   │
   └── Tier 3: docs/architecture/*     (ADRs & invariants, loaded on demand)
               docs/exec-plans/active/* (Feature specs & acceptance criteria, loaded per task)
```

### Tier 1 — Root `AGENTS.md` (~80–100 lines, Hard Budget)

Root `AGENTS.md` is a **router and safety contract**, never a tutorial or code encyclopedia.
- **Commands first (top 15 lines):** Exact commands for `npm run verify`, `npm run test:e2e`, `npm run dev`, and mock-mode runs.
- **Repository map:** One-line purpose per workspace package and top-level directory, pointing to Tier 2 `AGENTS.md` files.
- **Hard Guardrails (`Always / Ask First / Never`):**
  - **Always:** Run `npm run verify` before reporting done; parse external inputs with Zod; keep `.githooks` active; use fictional placeholder data (`alex@example.com`, `demo-client-id`) in tests and docs.
  - **Ask First:** Adding write/mutating connector scopes (Gmail/Outlook remain read-only by default); changing `PathGuard` protected paths; adding new external dependencies or changing the dependency graph.
  - **Never:** Commit secrets, tokens, `.env`, `agent-home/`, `secrets/`, `.agentTempWork/`, or personal data; bypass hooks (`--no-verify`); import across slice internals; bind the server to `0.0.0.0` (must stay `127.0.0.1`).
- **Zero code snippets:** Code pasted into `AGENTS.md` rots within weeks. Link to the canonical source file instead.

### Tier 2 — Module-Local `AGENTS.md`

Each vertical slice contains its own concise `AGENTS.md` (~30–60 lines):
- `packages/contracts/AGENTS.md` — Zod schema conventions, backward-compatibility rules, zero runtime side effects.
- `packages/core/AGENTS.md` — `PathGuard` invariants, Claude Agent SDK wrapper boundaries, `agent-home/` memory layout, mock adapter interface.
- `packages/connectors/AGENTS.md` — Token isolation rules, OAuth PKCE loopback flow, read-only scope default, `createSdkMcpServer` tool registration pattern.
- `packages/server/AGENTS.md` — Localhost-only binding (`127.0.0.1:7777`), route validation with `packages/contracts`, SSE streaming protocol, error envelope format.
- `packages/web/AGENTS.md` — Strict isolation (imports **only** `packages/contracts` + HTTP/SSE), component structure, Playwright `data-testid` conventions.
- `tray/AGENTS.md` — Single-instance mutex, hidden Node process spawning (`CreateNoWindow = true`), Windows Startup shortcut behavior.

### Tier 3 — On-Demand Specs & ExecPlans

- **`docs/architecture/`** — Durable Architecture Decision Records (ADRs) and system invariant docs (e.g., `001-token-isolation.md`, `002-sse-protocol.md`, `003-mock-mode.md`).
- **`docs/exec-plans/active/<feature>.md`** — Active implementation specs with:
  1. Goal & non-goals
  2. Contract changes (`packages/contracts`)
  3. Security / privacy impact
  4. Concrete acceptance criteria (unit + E2E test assertions)
  5. Verification checklist
- **`docs/exec-plans/completed/`** — Archived plans moved here once merged, preserving decision history without cluttering active work.

### Anti-Drift Controls

Context rot is treated as a build failure:

1. **`scripts/check-docs.mjs` (runs inside `npm run verify`):**
   - Scans root `AGENTS.md`, all `packages/*/AGENTS.md`, and `docs/**/*.md` for backticked or markdown-linked repository paths.
   - Fails the build if any referenced file or directory does not exist.
   - Enforces the root `AGENTS.md` line budget (fails if > 110 lines) so Tier 1 stays a tight router.
2. **Self-Updating PR Directive:**
   - Any PR that adds a package, moves a public entry point, adds a script, or changes an invariant **must** update the corresponding Tier 1/2/3 doc in the same branch.
3. **Periodic Doc-Hygiene Pass:**
   - At the end of each milestone/phase, run a dedicated cleanup task to archive finished `docs/exec-plans/active/` files to `completed/`, prune obsolete references, and verify every Tier 2 `AGENTS.md` still matches reality.

---

## 3. Agent-Optimized Tech Stack & Vertical-Slice Folder Structure

### Tech Stack

| Layer | Technology | Why It Optimizes for Agents |
|---|---|---|
| **Language & Monorepo** | TypeScript 5+ (strict), Node.js >= 20, `npm` workspaces | Single language end-to-end; fast native workspace resolution with zero exotic build tools. |
| **Contracts & Validation** | Zod (`packages/contracts`) | Single source of truth for runtime validation + static TS types; eliminates frontend/backend drift. |
| **Agent Runtime** | `@anthropic-ai/claude-agent-sdk` | Native in-process MCP (`createSdkMcpServer`), `PreToolUse` hooks for `PathGuard`, structured streaming. |
| **Backend Server** | Node HTTP / Fastify or Express (localhost `127.0.0.1:7777`) | Predictable request/response + SSE streaming; trivially testable in-process without opening real sockets. |
| **Frontend Web App** | React + Vite + Tailwind CSS | Mainstream ecosystem with rock-solid TS types, fast HMR, and deterministic Playwright selectors. |
| **Windows Tray Host** | C# WinForms (`ReplicaTray.exe` via `csc.exe`) | ~15KB native binary, zero Electron bloat, silent Node spawning. |
| **Testing** | Vitest (unit/integration) + Playwright (UI/E2E) | Fast co-located unit tests + real browser E2E verification under `REPLICA_MOCK_MODE=1`. |
| **Static Guardrails** | `tsc`, ESLint (`eslint-plugin-boundaries`), `dependency-cruiser` | Machine-enforced architecture boundaries with self-correcting error messages. |

### Target Directory Tree

```text
replica/
├── AGENTS.md                           # Tier 1 router & hard rules (~80-100 lines)
├── package.json                        # Root npm workspaces + canonical verify scripts
├── tsconfig.base.json                  # Shared strict TypeScript compiler options
├── eslint.config.mjs                   # Lint + eslint-plugin-boundaries rules
├── .dependency-cruiser.cjs             # Architecture & token-isolation graph rules
├── .githooks/
│   ├── pre-commit                      # Invokes check-staged.mjs
│   └── check-staged.mjs                # Blocks secrets, personal data, runtime state
├── packages/
│   ├── contracts/                      # Shared Zod schemas & TS types (zero internal deps)
│   │   ├── AGENTS.md
│   │   ├── package.json
│   │   └── src/
│   │       ├── index.ts                # Public barrel
│   │       ├── config.schema.ts
│   │       ├── config.schema.test.ts
│   │       ├── chat.schema.ts
│   │       ├── connector.schema.ts
│   │       └── sse.schema.ts
│   ├── core/                           # Agent runtime, PathGuard, memory, mock SDK
│   │   ├── AGENTS.md
│   │   ├── package.json
│   │   └── src/
│   │       ├── index.ts                # Public barrel
│   │       ├── guard/
│   │       │   ├── path-guard.ts
│   │       │   └── path-guard.test.ts
│   │       ├── memory/
│   │       │   ├── memory-store.ts
│   │       │   └── memory-store.test.ts
│   │       └── agent/
│   │           ├── agent-runner.ts
│   │           ├── agent-runner.test.ts
│   │           └── mock-agent-runner.ts
│   ├── connectors/                     # OAuth PKCE, isolated token store, MCP servers
│   │   ├── AGENTS.md
│   │   ├── package.json
│   │   └── src/
│   │       ├── index.ts                # Public barrel
│   │       ├── auth/
│   │       │   ├── oauth-pkce.ts
│   │       │   ├── oauth-pkce.test.ts
│   │       │   ├── token-store.ts      # ONLY module allowed to read/write secrets/
│   │       │   └── token-store.test.ts
│   │       ├── gmail/
│   │       │   ├── gmail-connector.ts
│   │       │   ├── gmail-connector.test.ts
│   │       │   └── gmail-mock.ts
│   │       ├── outlook/
│   │       │   ├── outlook-connector.ts
│   │       │   ├── outlook-connector.test.ts
│   │       │   └── outlook-mock.ts
│   │       └── custom-mcp/
│   │           ├── custom-mcp-registry.ts
│   │           └── custom-mcp-registry.test.ts
│   ├── server/                         # Localhost HTTP/SSE API & static web host
│   │   ├── AGENTS.md
│   │   ├── package.json
│   │   └── src/
│   │       ├── index.ts                # Public barrel / createApp()
│   │       ├── main.ts                 # Process entrypoint (binds 127.0.0.1:7777)
│   │       ├── routes/
│   │       │   ├── health.routes.ts
│   │       │   ├── onboarding.routes.ts
│   │       │   ├── chat.routes.ts
│   │       │   ├── connectors.routes.ts
│   │       │   └── memory.routes.ts
│   │       └── routes/chat.routes.test.ts
│   └── web/                            # React + Vite + Tailwind PWA frontend
│       ├── AGENTS.md
│       ├── package.json
│       ├── index.html
│       └── src/
│           ├── main.tsx
│           ├── api/                    # Typed fetch + SSE client (uses @replica/contracts)
│           ├── features/
│           │   ├── onboarding/
│           │   ├── chat/
│           │   ├── connectors/
│           │   ├── memory/
│           │   └── settings/
│           └── components/             # Shared UI primitives
├── tray/                               # Native Windows system tray host
│   ├── AGENTS.md
│   └── ReplicaTray.cs
├── e2e/                                # Playwright full-stack tests (REPLICA_MOCK_MODE=1)
│   ├── playwright.config.ts
│   ├── onboarding.spec.ts
│   ├── chat-stream.spec.ts
│   └── connectors-hub.spec.ts
├── docs/
│   ├── PLAN.md
│   ├── SOFTWARE_FACTORY.md             # This specification
│   ├── architecture/                   # Tier 3 ADRs & invariants
│   └── exec-plans/
│       ├── active/                     # In-flight feature plans
│       └── completed/                  # Archived feature plans
└── scripts/
    ├── check-docs.mjs                  # Verifies doc links & Tier 1 line budget
    └── build-tray.ps1                  # Compiles ReplicaTray.exe via csc.exe
```

### Strict Unidirectional Dependency Graph

Imports flow strictly **one way**. Cycles and layer-skipping are mechanically forbidden:

```text
                  ┌──────────────────────┐
                  │  @replica/contracts  │  (Zod schemas & pure TS types)
                  └──────────┬───────────┘
           ┌─────────────────┼─────────────────┐
           ▼                 │                 ▼
  ┌─────────────────┐        │        ┌─────────────────┐
  │  @replica/core  │        │        │  @replica/web   │  (Imports ONLY contracts;
  └────────┬────────┘        │        │                 │   talks to server via
           ▼                 │        └────────▲────────┘   HTTP/SSE only)
  ┌─────────────────────┐    │                 │
  │ @replica/connectors │    │         HTTP / SSE (runtime)
  └────────┬────────────┘    │                 │
           ▼                 ▼                 │
  ┌────────────────────────────────────────────┴───┐
  │                 @replica/server                │
  └────────────────────────────────────────────────┘
```

### Vertical-Slice & Co-Location Rules

1. **Public `index.ts` barrel per package:** Cross-package imports must target the package root (e.g., `@replica/core`, `@replica/connectors`), never deep internal paths (`@replica/core/src/guard/path-guard`).
2. **Co-located tests:** Every non-trivial module `foo.ts` has `foo.test.ts` right beside it. Agents find, read, and update tests in the same directory without hunting through a mirrored `test/` tree.
3. **Web isolation:** `packages/web` has **zero** runtime or type imports from `core`, `connectors`, or `server`. All API payloads and SSE events are shared exclusively through `@replica/contracts`.

---

## 4. Mechanical Guardrails (With Self-Correcting Remediation Messages)

When an agent violates a rule, a vague error like `Forbidden dependency` wastes turns. Every automated check in Replica emits a structured **`ERROR / REASON / FIX`** message so the agent self-corrects on the very next edit.

### 4.1 Strict TypeScript (`tsconfig.base.json`)

Every workspace package extends `tsconfig.base.json` with maximum compile-time safety:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "noPropertyAccessFromIndexSignature": true,
    "isolatedModules": true,
    "verbatimModuleSyntax": true,
    "noEmit": true
  }
}
```

### 4.2 Zod "Parse, Don't Validate" at Every External Boundary

Never trust `as SomeType` casts on external data. Every external boundary parses through a Zod schema from `@replica/contracts` before data enters internal logic:
- **HTTP request bodies, query params, and route params** in `packages/server/src/routes/*`
- **SSE event payloads** emitted by `server` and consumed by `web`
- **MCP tool inputs & outputs** in `packages/connectors`
- **OAuth token files & app config files** read from disk
- **Environment variables** parsed once at startup into a typed `AppEnv` object

### 4.3 `dependency-cruiser` + `eslint-plugin-boundaries`

Both tools enforce the architecture graph and security invariants during `npm run verify`:

| Rule | Enforces | Remediation Message Pattern |
|---|---|---|
| `no-circular` | Zero circular dependencies across all packages | `ERROR: Circular dependency detected.` / `REASON: Cycles break predictable initialization and agent reasoning.` / `FIX: Extract shared types to @replica/contracts or invert the dependency via a callback/interface.` |
| `layer-direction` | `contracts -> core -> connectors -> server`; `web -> contracts` only | `ERROR: Illegal cross-layer import from <from> to <to>.` / `REASON: Replica enforces a strict unidirectional dependency graph.` / `FIX: Move shared schemas to @replica/contracts or expose the capability through the lower layer's public index.ts.` |
| `no-deep-slice-imports` | Cross-package imports must go through package `index.ts` | `ERROR: Deep import into another package's internal file.` / `REASON: Internal files are private to their vertical slice.` / `FIX: Export the symbol from <package>/src/index.ts and import from '@replica/<package>'.` |
| `token-isolation` | Only `packages/connectors/src/auth/token-store.ts` may access `token-store` internals or `secrets/` path constants | `ERROR: Unauthorized access to connector token storage from <from>.` / `REASON: Token Isolation invariant — agent code, server routes, and web UI must never read raw OAuth tokens.` / `FIX: Call the high-level ConnectorManager/MCP tool interface in @replica/connectors instead.` |
| `path-guard-required` | `agent-runner.ts` must import and wire `PathGuard` before invoking the Claude Agent SDK | `ERROR: Claude Agent SDK invoked outside guarded agent-runner.` / `REASON: Every agent tool call must pass through PathGuard PreToolUse hooks.` / `FIX: Route all SDK queries through @replica/core's guarded AgentRunner.` |

Example `.dependency-cruiser.cjs` rule with self-correcting message:

```javascript
{
  name: 'token-isolation-boundary',
  severity: 'error',
  comment: [
    'ERROR: Only packages/connectors/src/auth/ may import token-store.ts.',
    'REASON: Token Isolation invariant prevents raw OAuth access/refresh tokens from leaking to agent prompts, logs, or UI.',
    'FIX: Expose a read-only status DTO or invoke the connector MCP tool via @replica/connectors instead.'
  ].join('\n'),
  from: { pathNot: '^packages/connectors/src/auth/' },
  to: { path: '^packages/connectors/src/auth/token-store\\.ts$' }
}
```

### 4.4 Pre-Commit Privacy & Secret Guard (`.githooks/check-staged.mjs`)

Enabled via `git config core.hooksPath .githooks`, the pre-commit hook runs `.githooks/check-staged.mjs` on every commit and blocks:
- **Secret patterns:** Anthropic keys (`sk-ant-...`), Google OAuth secrets (`GOCSPX-...`), private key headers (`-----BEGIN ... PRIVATE KEY-----`), bearer/refresh tokens.
- **Forbidden paths:** `.env*`, `agent-home/`, `secrets/`, `*.sqlite`, `*.db`, `*.jsonl`, `MEMORY.md`, `decisions.md`, `.agentTempWork/`.
- **Error output:** Prints the exact staged file, matched rule, and remediation (`git reset HEAD <file>` and replace with fictional placeholder data such as `alex@example.com` or `demo-client-id`).

---

## 5. The Autonomous Verification & PR Loop ("Software Factory Blueprint")

### 5.1 Single Canonical Verification Command

Agents never guess which checks to run. One command validates the entire repository deterministically:

```bash
npm run verify
```

`npm run verify` executes in strict fail-fast order:
1. **`npm run typecheck`** — `tsc -b` / `tsc --noEmit` across all workspace packages.
2. **`npm run lint`** — ESLint + `eslint-plugin-boundaries` across `packages/` and `e2e/`.
3. **`npm run check:arch`** — `dependency-cruiser` validating layer direction, barrel boundaries, and Token Isolation.
4. **`npm run check:docs`** — `node scripts/check-docs.mjs` verifying every linked path in `AGENTS.md` and `docs/` exists and Tier 1 stays within its line budget.
5. **`npm run test`** — Vitest unit & integration test suite across all packages.

For UI or end-to-end changes, agents additionally run:

```bash
npm run test:e2e
```

### 5.2 Deterministic `REPLICA_MOCK_MODE=1`

Real credentials (Anthropic API keys, Gmail/Outlook OAuth tokens) are **never** required for autonomous development or CI verification.

When `REPLICA_MOCK_MODE=1` is set:
- **Mock Claude Agent Runner (`packages/core/src/agent/mock-agent-runner.ts`):**
  - Streams deterministic, realistic SSE token chunks and tool-call lifecycle events (`tool_start`, `tool_result`, `assistant_delta`, `done`) with zero network calls.
  - Still runs through the real `PathGuard` `PreToolUse` hook so security guardrails are tested end-to-end.
- **Mock Connectors (`gmail-mock.ts`, `outlook-mock.ts`):**
  - Simulate PKCE OAuth connect/disconnect flows instantaneously on `127.0.0.1:7777`.
  - Serve deterministic fictional email fixtures (`alex@example.com`, `sam@example.com`, `"Q3 Invoice #1042"`, `"Project Kickoff Notes"`).
- **Isolated Ephemeral Home:**
  - `REPLICA_HOME` points to a fresh temporary directory per Playwright worker so tests never touch a developer's real `agent-home/` and run cleanly in parallel.
- **Result:** An agent can boot the real server + React UI and run the full Playwright suite (`onboarding`, `chat-stream`, `connectors-hub`, `path-guard-blocks`) in seconds with zero external dependencies.

### 5.3 The 6-Step Autonomous Workflow

Every feature, refactor, or bugfix follows this exact loop:

```text
[1. Spec] ──► [2. Contract] ──► [3. Tests] ──► [4. Implement] ──► [5. Verify] ──► [6. PR Summary]
```

1. **Spec (`docs/exec-plans/active/<slug>.md`):**
   - Read Tier 1 `AGENTS.md`, relevant Tier 2 `packages/*/AGENTS.md`, and any linked Tier 3 ADRs.
   - Write or confirm the active ExecPlan with explicit scope, non-goals, security impact, and acceptance criteria.
2. **Contract (`packages/contracts`):**
   - Define or update Zod schemas for any new/changed API payloads, SSE events, config fields, or MCP tool I/O first.
   - Export through `packages/contracts/src/index.ts`.
3. **Tests (Co-located `*.test.ts` + `e2e/*.spec.ts`):**
   - Write failing unit/integration tests beside the target modules and, for user-facing changes, a Playwright spec running under `REPLICA_MOCK_MODE=1`.
4. **Implementation (Isolated Branch / Git Worktree):**
   - Work on a dedicated feature branch (e.g., `feat/gmail-connector`) or isolated git worktree (`git worktree add`) so parallel agents never stomp on each other's working tree.
   - Keep files small (~150–300 lines), explicit, and strictly within their slice's dependency rules.
   - Update affected Tier 1/2/3 docs if paths, commands, or invariants changed.
5. **Verify:**
   - Run `npm run verify` (and `npm run test:e2e` for UI/API/connector changes).
   - If any check fails, read the `ERROR / REASON / FIX` output, fix the root cause, and re-run until green.
   - Run `git status` and `git diff --cached` to confirm zero secrets, personal data, or `.agentTempWork/` files are staged.
6. **PR Summary (Report to Human Orchestrator):**
   Every completed task or PR must deliver a crisp, scannable report containing:
   - **What changed & why:** 2–4 bullets linked to key files.
   - **Contract & architecture impact:** Schemas added/modified; confirmation that layer and Token Isolation rules pass.
   - **Verification evidence:** Exact commands run (`npm run verify`, `npm run test:e2e`) and pass/fail counts.
   - **Docs updated:** Which `AGENTS.md` / `docs/` files were updated (or `None required`).
   - **Human decisions / follow-ups:** Any open questions, trade-offs, or next-phase items needing human approval.
