# Replica v2 — System Design & Evolvable Data Architecture

> **Status:** Architecture Specification (Planning Phase)  
> **Scope:** Pluggable multi-harness (`Claude` | `OpenCode` | `Codex`) control plane spanning three deployment topologies — **Personal PC (Local Always-On)**, **Family / Small-Group 24/7 Server**, and **Hosted Multi-User SaaS** — without rewriting domain logic.  
> **Companion Visual Explorer:** Open [`docs/system-workflows.html`](./system-workflows.html) directly in any browser for interactive diagrams, sequence steppers, and migration simulations.

---

## 1. High-Level System Architecture

Replica is designed around a **single local control plane** on Windows that owns the agent runtime, durable state, secrets, and connector gateway. The browser/PWA UI is a thin, stateless client communicating exclusively over a typed HTTP/SSE contract.

### 1.1 Always-On Windows PC Topology

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│                           Windows PC (127.0.0.1)                             │
│                                                                              │
│  ┌────────────────────┐  spawns hidden   ┌────────────────────────────────┐  │
│  │  ReplicaTray.exe   │ (CreateNoWindow) │   Replica Server (Node.js)     │  │
│  │  • C# WinForms     ├─────────────────►│   http://127.0.0.1:7777        │  │
│  │  • Single-instance │                  │                                │  │
│  │    Mutex           │                  │  ┌──────────────────────────┐  │  │
│  │  • Tray menu &     │                  │  │  Typed Contract Layer    │  │  │
│  │    Start w/ Win    │                  │  │  (Zod REST + SSE Stream) │  │  │
│  └────────────────────┘                  │  └────────────┬─────────────┘  │  │
│                                          │               │                │  │
│  ┌────────────────────┐   HTTP / SSE     │  ┌────────────▼─────────────┐  │  │
│  │  Installed PWA /   │◄────────────────►│  │  AgentCore & Guardrails  │  │  │
│  │  Browser Client    │   (same-origin)  │  │  • Pluggable AgentProvider│  │  │
│  │  (React + Vite)    │                  │  │    (Claude|OpenCode|Codex)│  │  │
│  │  • Chat & Tools    │                  │  │  • PathGuard / Native Map│  │  │
│  │  • Connectors Hub  │                  │  │  • Approval/Elicitation  │  │  │
│  │  • Memory & Safety │                  │  └─────┬──────────────┬─────┘  │  │
│  │  • Memory & Safety │                  │        │              │        │  │
│  └────────────────────┘                  │  ┌─────▼─────┐  ┌─────▼─────┐  │  │
│                                          │  │ Hub-Spoke │  │ 4-Tier    │  │  │
│                                          │  │ MCP Gwy   │  │ Storage & │  │  │
│                                          │  │ • Gmail   │  │ TokenStore│  │  │
│                                          │  │ • Outlook │  │ (Tier 1-4)│  │  │
│                                          │  │ • Custom  │  └───────────┘  │  │
│                                          │  └───────────┘                 │  │
│                                          └────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 1.2 Three Deployment Topologies (Same Core, Zero Rewrites)

Domain logic (agent orchestration, prompt assembly, tool permission checks, connector tool handlers, memory formatting) never imports OS-specific, harness-specific, or DB-driver-specific modules directly. The exact same `workspace_id` + `TokenStore` + `StorageAdapter` + `AgentProvider` core powers **three deployment topologies**:

1. **Personal PC (Local Always-On):** `ReplicaTray.exe` + `127.0.0.1:7777` + SQLite WAL + Windows Credential Manager (`@napi-rs/keyring` + `vault.enc`). Zero cloud dependency; ideal for a single power user whose PC stays on.
2. **Family / Small-Group 24/7 Server (Self-Hosted VPS / Cloud):** One always-on Replica server running 24/7 (e.g., `https://replica.family.example`) so non-technical family members whose laptops are **not** on 24/7 simply sign in from their phone or browser. Each person gets an isolated `workspace_id`, their own Tier 1 Markdown memory, and their own OAuth connections—zero repo forking or laptop uptime required.
3. **Hosted Multi-User SaaS (`api.replica.app`):** Public-scale multi-tenant deployment with KMS-encrypted Postgres + verified OAuth apps (Google CASA Tier 2 + Microsoft Publisher Verification).

| Concern | 1. Personal PC (`127.0.0.1:7777`) | 2. Family / Small-Group 24/7 Server | 3. Hosted Multi-User SaaS (`api.replica.app`) | Boundary Interface |
|---|---|---|---|---|
| **Process Host** | `ReplicaTray.exe` (C# WinForms, `CreateNoWindow=true`, Mutex) | Single always-on Docker / systemd Node service behind Caddy/Nginx TLS | Containerized Node.js pods behind HTTPS load balancer | Process entrypoint only |
| **Client Auth** | Loopback-only bind (`127.0.0.1`) + CSRF origin check | Invite-only passkey / magic-link / OIDC login per family member (`workspace_id`) | Public OIDC / session auth + strict `workspace_id` tenant scoping | `AuthContext` middleware |
| **Tier 1 Memory** | Local `agent-home/memory/*.md` on NTFS | Per-member isolated directory `workspaces/<workspace_id>/memory/*.md` | Object storage / synced workspace volume per `workspace_id` | `MemoryFileStore` |
| **Tier 2 Source of Truth** | SQLite (WAL mode) at `agent-home/data/replica.db` | SQLite WAL (small group) or single Postgres instance scoped by `workspace_id` | Managed PostgreSQL (pooled, RLS by `workspace_id`) | Drizzle Repository Interfaces |
| **Tier 3 Derived Index** | Local `agent-home/cache/index.db` (FTS5 + embeddings) | Shared `cache/index.db` partitioned by `workspace_id` (rebuildable) | Managed search / pgvector index (ephemeral, rebuildable) | `SearchIndexStore` |
| **Tier 4 Secrets** | Windows Credential Manager (`@napi-rs/keyring`) + `vault.enc` | Server-managed Master Key (OS keyring / env KMS) + per-workspace encrypted vault | Envelope encryption: Cloud KMS + `KmsPostgresTokenStore` | `TokenStore` |
| **OAuth Callback** | `http://127.0.0.1:7777/api/auth/<provider>/callback` | `https://replica.family.example/oauth/<provider>/callback` | `https://api.replica.app/oauth/<provider>/callback` | `OAuthRedirectResolver` |
| **Refresh Lock** | In-process per-connection Promise mutex | In-process mutex (single node) or Postgres `SELECT ... FOR UPDATE` | Postgres `SELECT ... FOR UPDATE` / Redis distributed lock | `TokenStore.withRefreshLock` |
| **Tool Guardrails** | Centralized MCP Gateway + `PathGuard` mapped to active `AgentProvider` | Centralized MCP Gateway + per-workspace sandboxed tools | Centralized MCP Gateway + isolated per-tenant containers / remote MCPs | `ToolPolicyGuard` + `McpGateway` |

#### Autonomous Action-Taker Trajectory
Replica's architecture is intentionally staged to evolve from a safe assistant into a trustworthy **Autonomous Action-Taker** under explicit, user-configured autonomy tiers:
- **Stage 1 (MVP — Read-Only):** Read-only Gmail & Outlook connectors (`gmail.readonly`, `Mail.Read`) + human-in-the-loop chat.
- **Stage 2 (Supervised Writes):** Draft/send emails, create calendar events, or open issues gated behind explicit UI **Approve / Deny** cards (`supervised` tier).
- **Stage 3 (Proactive Outreach):** Always-on 24/7 triggers (scheduled morning briefs, urgent inbox alerts) where Replica proactively emails or notifies the user.
- **Stage 4 (Scoped Autonomy & Optional Passive Context):** End-to-end recurring workflows and opt-in passive context signals governed by explicit per-tool budgets, audit logs, and one-click revocation.

### 1.3 Single Client-Server Typed Contract Boundary

Inspired by **T3 Code's** single transport boundary, the frontend and backend share a strict Zod contract package (`src/contracts/`). All HTTP requests, responses, and Server-Sent Events (SSE) are validated at the boundary:

- **REST Endpoints (`/api/v1/*`):**
  - `GET /api/v1/health` — Server readiness, active `AgentProvider` health/capabilities, active schema version.
  - `POST /api/v1/onboarding/provider` — Verify selected harness auth (Claude CLI / `ANTHROPIC_API_KEY`, OpenCode server/model, or Codex CLI / `OPENAI_API_KEY`).
  - `POST /api/v1/conversations/:id/turns` — Submit user prompt, returns `turnId` and opens/feeds SSE stream.
  - `POST /api/v1/approvals/:approvalId` — Explicit user `approve` / `deny` decision for `supervised` tools or MCP elicitations.
  - `GET /api/v1/connectors` / `POST /api/v1/connectors/:id/connect` / `POST /api/v1/connectors/custom` — Connector lifecycle.
  - `POST /api/v1/secrets/submit` — Out-of-band secret intake (writes directly to `TokenStore`, returns opaque `secret_ref`).
- **Typed SSE Event Stream (`GET /api/v1/conversations/:id/events`):**
  ```ts
  // Discriminated union validated by Zod on both server emit & client parse
  type SseEvent =
    | { type: "turn.started"; turnId: string; providerId: string; timestamp: string }
    | { type: "text.delta"; turnId: string; delta: string }
    | { type: "tool.proposed"; turnId: string; toolCallId: string; server: string; tool: string; tier: "read-only" | "supervised" | "full" }
    | { type: "tool.blocked"; turnId: string; toolCallId: string; reason: string; rule: "PathGuard" | "PermissionTier" | "UnauthenticatedMcp" }
    | { type: "approval.required"; approvalId: string; turnId: string; summary: string; payloadPreview: Record<string, unknown> }
    | { type: "tool.completed"; turnId: string; toolCallId: string; durationMs: number; status: "ok" | "error" }
    | { type: "turn.finished"; turnId: string; usage: { inputTokens: number; outputTokens: number } };
  ```

### 1.4 Multi-Harness Pluggable `AgentProvider` Layer

Replica is **not locked to a single agent SDK**. `AgentCore` talks exclusively to a canonical **`AgentProvider`** interface so users can run or switch between agent harnesses at any time without changing UI, memory, storage, or connectors:

| Harness Adapter | SDK / Runtime | Auth Options | MCP & Session Support | Local Sandbox / Guardrail Mapping |
|---|---|---|---|---|
| **Claude Agent SDK** | `@anthropic-ai/claude-agent-sdk` | Claude Code CLI login or `ANTHROPIC_API_KEY` | In-process SDK MCP + Remote/stdio MCP + session resume | In-process JS `PreToolUse` hook (`PathGuard`) |
| **OpenCode** | `@opencode-ai/sdk` (local HTTP/SSE server) | 200+ models / provider keys | Native MCP + session resume | Maps `PathGuard` deny-list onto OpenCode permission rules |
| **OpenAI Codex SDK** | `@openai/codex-sdk` (local Codex CLI over JSONL) | ChatGPT login or `OPENAI_API_KEY` | Native MCP + `resumeThread` | Maps `PathGuard` onto Codex `sandboxMode` + `approvalMode` |

#### Canonical `AgentProvider` Contract & Normalized `ProviderEvent` Stream
```ts
export interface AgentProviderCapabilities {
  supportsPreToolUseHook: boolean;
  supportsInProcessMcp: boolean;
  supportsSessionResume: boolean;
  supportsInterrupt: boolean;
}

export type ProviderEvent =
  | { type: "session.ready"; externalSessionId: string }
  | { type: "text.delta"; delta: string }
  | { type: "tool.call"; toolCallId: string; name: string; input: Record<string, unknown> }
  | { type: "tool.result"; toolCallId: string; output: unknown; isError?: boolean }
  | { type: "approval.request"; approvalId: string; summary: string; payload: Record<string, unknown> }
  | { type: "turn.completed"; usage?: { inputTokens: number; outputTokens: number } }
  | { type: "error"; message: string; recoverable: boolean };

export interface AgentProvider {
  readonly id: "claude" | "opencode" | "codex" | string;
  readonly label: string;
  readonly capabilities: AgentProviderCapabilities;
  healthCheck(): Promise<{ ok: boolean; detail?: string }>;
  run(input: ProviderRunInput): AsyncIterable<ProviderEvent>;
  interrupt?(turnId: string): Promise<void>;
  dispose?(): Promise<void>;
}
```

> **Cross-Harness Security Invariant:** Because only Claude Agent SDK supports an in-process JavaScript `PreToolUse` hook, Replica enforces all **connector and MCP tool guardrails centrally inside the Hub-and-Spoke MCP Gateway** (identical enforcement for Claude, OpenCode, and Codex). For local filesystem/shell tools, each provider adapter translates `PathGuard` constraints into its harness's native safety primitives (`PreToolUse` in Claude, permission rules in OpenCode, `sandboxMode` + `approvalMode` in Codex).

---

## 2. Scalable, Evolvable, Portable 4-Tier Data Architecture

Replica separates data by **ownership, mutability, rebuildability, and sensitivity** into four explicit tiers under `agent-home/`:

```text
agent-home/
├── memory/                  # TIER 1: Human-Owned Markdown (portable, git-friendly)
│   ├── MEMORY.md
│   ├── decisions.md
│   └── journal/
│       └── 2026-04-12.md
├── data/                    # TIER 2: Structured Source of Truth (SQLite WAL -> Postgres)
│   └── replica.db
├── cache/                   # TIER 3: Disposable Derived Indexes (100% rebuildable)
│   └── index.db
├── secrets/                 # TIER 4: Encrypted Secrets (PathGuard hard-blocked)
│   └── vault.enc            # AES-256-GCM encrypted; Master Key in Windows Credential Manager
└── backups/                 # Automatic pre-migration VACUUM INTO snapshots
    └── replica-v003-20260412T080000Z.db
```

### 2.1 Tier 1 — Human-Owned Memory (Plain Markdown)
- Files: `MEMORY.md`, `decisions.md`, `journal/YYYY-MM-DD.md`.
- **Why Markdown:** Users can inspect, edit, version, or back up their personal memory in any editor without proprietary tools.
- **Boundary:** The UI's Memory view reads/writes through `MemoryFileStore` with atomic temp-file rename writes. The agent reads/updates memory only through validated memory tools, never bypassing `PathGuard`.

### 2.2 Tier 2 — Structured Source of Truth (SQLite WAL → Postgres)
- **Local Engine:** SQLite in WAL mode (`PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;`).
- **ORM & Repository Boundary:** Drizzle ORM is used strictly **inside** repository implementations (`SqliteConversationRepo`, `PostgresConversationRepo`). Business logic consumes pure **Repository Interfaces** (`ConversationRepo`, `ConnectorRepo`, `DomainStateRepo`, `AuditRepo`) and **never unions SQLite and Postgres DB types**.
- **Portable Day-1 Schema Rules (Every Table):**
  1. **`UUIDv7` Primary Keys:** Time-sortable, globally unique TEXT IDs (`01962a7c-...`) so local records can merge into a hosted Postgres tenant with zero ID collisions.
  2. **`workspace_id TEXT NOT NULL DEFAULT 'local'`:** Present on every table from Day 1; indexed as the leading key on tenant queries.
  3. **ISO-8601 UTC Timestamps:** Stored consistently as UTC strings (`2026-04-12T08:30:00.000Z`).
  4. **Explicit `schema_meta` Table:** Tracks `schema_version`, `app_version`, `applied_at`, and `migration_checksum` for deterministic startup verification.

### 2.3 Tier 3 — Disposable Derived State & Indexes
- Stored in a **completely separate database**: `agent-home/cache/index.db`.
- Holds SQLite FTS5 full-text search tables, vector embeddings, and short-lived connector metadata caches (e.g., recent Gmail thread subjects).
- **Zero Risk to User Data:** Deleting `agent-home/cache/index.db` never loses a conversation, decision, or connector configuration—Replica rebuilds it cleanly from Tier 1 + Tier 2.
- **Compliance Alignment:** Enforces the Google Workspace AI Tools Addendum rule—derived Gmail indexes/embeddings carry a `source_provider` + `expires_at` TTL (<= 30 days) and are purged immediately when a user disconnects Gmail.

### 2.4 Tier 4 — Isolated Secrets (`TokenStore`)
- **Local PC Implementation (`LocalVaultTokenStore`):**
  - Generates a 256-bit cryptographically random **Master Key** on first run and stores it in **Windows Credential Manager** via `@napi-rs/keyring` (service: `replica.vault.master-key`).
  - Encrypts all OAuth tokens (`access_token`, `refresh_token`, `expires_at`) and custom MCP API keys into `agent-home/secrets/vault.enc` using **AES-256-GCM** (unique 96-bit IV + 128-bit authentication tag per write, atomic rename).
  - **Why not store tokens directly in Windows Credential Manager?** Windows Credential Manager enforces a **2,560-byte blob limit** per credential (`CRED_MAX_CREDENTIAL_BLOB_SIZE`), which large OAuth JWTs, Google/Microsoft token bundles, and multiple MCP secrets easily exceed. Keeping only the 32-byte Master Key in Credential Manager bypasses that limit while preserving OS-level key protection.
- **Hosted SaaS Implementation (`KmsPostgresTokenStore`):**
  - Envelope encryption: per-record Data Encryption Key (DEK) wrapped by Cloud KMS, stored in Postgres `encrypted_tokens` keyed by `(workspace_id, connection_id)`.
- **Hard Security Invariant:** `agent-home/secrets/` is permanently hard-blocked in `PathGuard`. Raw tokens are never sent to the browser, never written to logs, and never injected into LLM prompts.

### 2.5 Zero-Breakage Feature Evolution
Adding new features or connectors must never corrupt existing user databases:
1. **Automatic Pre-Migration Snapshots:** Before applying any pending migration, the startup runner executes `VACUUM INTO 'agent-home/backups/replica-v<current>-<timestamp>.db'` (an atomic, consistent snapshot even in WAL mode). If a migration fails, Replica rolls back the transaction and offers/performs immediate restore from the snapshot.
2. **Forward-Only Additive Migrations + Expand & Contract:** Migrations only add tables, nullable/defaulted columns, or indexes. Destructive drops happen only in a later release after all readers have moved on.
3. **Feature-Owned Prefixed Tables & `domain_state`:** Core tables use clean prefixes (`chat_*`, `conn_*`, `mcp_*`, `audit_*`). Experimental or plugin-like features store versioned JSON payloads in a namespaced `domain_state(workspace_id, namespace, key, schema_version, payload_json, updated_at)` table without requiring immediate DDL churn.
4. **Lazy Zod Upcaster Chains (`v1 → v2 → v3`):** Versioned JSON columns and `domain_state` rows pass through pure, deterministic Zod upcasters on read:
   ```ts
   // Example: ConnectorConfigV1 -> V2 (adds permissionTier) -> V3 (adds toolAllowlist)
   const upcastConnectorConfig = createUpcasterChain([v1ToV2, v2ToV3], ConnectorConfigV3Schema);
   ```
   Old records load seamlessly without blocking startup migrations and upgrade cleanly on next write.

### 2.6 Canonical Portable Export / Import (`replica export` / `replica import`)
User data must outlive any schema version, ORM, or app rewrite. Replica provides a versioned, zero-secret canonical archive:

```text
replica-export-2026-04-12/
├── manifest.json          # { exportVersion: 1, schemaVersion: 4, exportedAt, sha256Checksums }
├── conversations.jsonl    # One UUIDv7 conversation record per line
├── messages.jsonl         # Ordered messages & sanitized tool-call summaries
├── connectors.json        # Connector definitions & permission tiers (ZERO tokens/secrets)
├── domain-state.jsonl     # Namespaced feature state with schema_version tags
└── memory/
    ├── MEMORY.md
    ├── decisions.md
    └── journal/
        └── 2026-04-12.md
```

- **Zero Secrets Guarantee:** `replica export` never touches `Tier 4` (`vault.enc`). After `replica import` on a new PC or Hosted SaaS workspace, connectors appear in `Needs re-auth` state until the user clicks **Connect**.

---

## 3. Core Workflows & Runtime Lifecycles

### 3.1 Startup, Always-On Tray & First-Run Onboarding (Claude SDK Gate)

1. **Silent Launch:** `ReplicaTray.exe` acquires a named Windows `Mutex` (`Global\ReplicaTraySingleInstance`). If already running, it focuses the existing PWA window and exits.
2. **Hidden Server Spawn:** `ReplicaTray.exe` starts `node.exe dist/server.js` with `CreateNoWindow = true`, `UseShellExecute = false`, bound strictly to `127.0.0.1:7777`.
3. **Storage Preflight:** Server opens `replica.db` (WAL mode), checks `schema_meta`, runs `VACUUM INTO` backup + additive migrations if needed, and initializes `LocalVaultTokenStore` via Windows Credential Manager.
4. **Health Ready:** Tray polls `GET /api/v1/health` until `200 OK` and updates tray tooltip (`Replica — Running`).
5. **First-Run Onboarding Gate:**
   - UI detects `providerAuth.status !== "connected"` and locks the Chat view behind a 3-step guided setup:
     1. **Agent Harness Gate (Required):** Choose **Claude Agent SDK** (auto-detects Claude CLI or `ANTHROPIC_API_KEY`), **OpenCode** (local HTTP/SSE server + 200+ models), or **OpenAI Codex SDK** (ChatGPT login or `OPENAI_API_KEY`), then run `provider.healthCheck()` to verify connectivity.
     2. **Workspace & Safety Defaults:** Sets agent name, working folder (`C:\Users\alex\Documents\ReplicaWorkspace`), and reviews pre-selected `PathGuard` blocked directories (`.ssh`, `.aws`, browser profiles, `agent-home/secrets/`).
     3. **Optional First Connectors:** One-click cards to connect Gmail (read-only), Outlook (read-only), or add a Custom MCP server.

### 3.2 Chat Turn Execution, `PathGuard` & Hub-and-Spoke MCP Gateway

```text
User Prompt ─► Zod Validate ─► AgentCore ─► AgentProvider (Claude|OpenCode|Codex)
                                                              │
                       ┌──────────────────────────────────────┴──────────────────────────────────┐
                       ▼                                                                         ▼
         [Local Tool: Read/Write/Shell]                                              [MCP Tool: Gmail/Outlook/Custom]
                       │                                                                         │
                       ▼                                                                         ▼
          PathGuard / Native Harness Map                                          Hub-and-Spoke MCP Gateway (Central)
          • Claude: PreToolUse JS hook                                            • Identical across ALL harnesses
          • OpenCode: permission rules                                            • Gate unauthenticated servers
          • Codex: sandboxMode + approvalMode                                     • Check static permission tier:
          • Hard-blocks agent-home/secrets/                                         - read-only  -> allow
                       │                                                            - supervised -> UI Approval Card
            ┌──────────┴──────────┐                                                 - full       -> allow (audited)
            ▼                     ▼                                                              │
        [BLOCKED]             [ALLOWED]                                                          ▼
   SSE tool.blocked      Execute tool in                                           TokenStore.getTokens(connId)
   (never leaks secret)  working directory                                         (withRefreshLock if expiring)
            │                     │                                                              │
            └──────────┬──────────┘                                                              ▼
                       │                                                           Call Provider API / MCP Server
                       ▼                                                                         │
                Sanitized Result ◄───────────────────────────────────────────────────────────────┘
                       │
                       ▼
    Normalized ProviderEvent ─► SSE text.delta ─► Persist Turn (Tier 2 SQLite/Postgres)
```

**T3 Code Pitfalls Prevented From Day 1:**
- **Gate Unauthenticated OAuth MCP Servers:** If a configured remote MCP server has no valid token in `TokenStore`, the gateway excludes it from the active agent session toolset instead of forwarding failing unauthenticated definitions.
- **Normalize OAuth Issuer URLs:** Strip trailing slashes before constructing `/.well-known/oauth-authorization-server` and `/.well-known/oauth-protected-resource` discovery URLs.
- **Explicit UI Approval & Elicitation Cards:** `supervised` tools and MCP `elicitation/create` requests pause the tool promise and emit `approval.required` over SSE, rendering an interactive **Approve / Deny** card in the UI (never silently auto-declined).
- **Static Per-Tool Permission Tiers:** Every tool declares `read-only` (default for Gmail/Outlook Phase 1), `supervised` (draft/send/write actions), or `full`, with one-click revocation in Connectors Hub.
- **Context-Window Hygiene:** Only enabled and authenticated connectors expose their tool schemas to the active turn.

### 3.3 OAuth 2.0 PKCE Connect & Per-Connection Refresh Mutex

1. User clicks **Connect Gmail** (or **Outlook**) in Connectors Hub.
2. Backend generates a 64-byte PKCE `code_verifier`, computes `code_challenge = BASE64URL(SHA256(code_verifier))`, and stores `{ state, codeVerifier, provider, expiresAt }` in a short-lived in-memory map (5-minute TTL).
3. Browser opens the provider authorization URL with:
   - `redirect_uri`: `http://127.0.0.1:7777/api/auth/<provider>/callback` (Local) or `https://api.replica.app/oauth/<provider>/callback` (Hosted).
   - Strict read-only scopes: `https://www.googleapis.com/auth/gmail.readonly` (Gmail) or `User.Read Mail.Read offline_access` (Outlook `/common`).
4. Provider redirects back with `?code=...&state=...`. Backend verifies CSRF `state`, exchanges `code + code_verifier` server-side for tokens, encrypts them into `TokenStore` (`vault.enc`), and persists non-secret connection metadata (`accountEmail: "alex@example.com"`, `scopes`, `status: "connected"`) to Tier 2 `conn_connections`.
5. **Per-Connection Refresh Mutex (`withRefreshLock`):**
   - If two concurrent tool calls (e.g., `gmail_search` and `gmail_read_thread`) detect an expiring access token (`expiresAt < now + 60s`), both call `tokenStore.withRefreshLock(connectionId, refreshFn)`.
   - Call A acquires the lock, performs the refresh, writes the rotated token to `vault.enc`, and releases the lock.
   - Call B waits on the lock, re-reads the freshly saved token from `TokenStore`, sees it is now valid, and skips redundant refresh—preventing race conditions that revoke rotating refresh tokens.

### 3.4 Custom MCP Server Lifecycle (Remote HTTP/SSE & Local `stdio`)

1. **Registration:** User opens **+ Add Custom Connector** in Connectors Hub and chooses:
   - **Remote HTTP/SSE MCP:** URL + OAuth 2.1 discovery (with issuer URL normalization) or Bearer API key.
   - **Local `stdio` MCP:** Command, args, and environment variable mappings (e.g., `npx -y @modelcontextprotocol/server-github`).
2. **Out-of-Band Secret Refs:** Sensitive headers or env vars are entered in a dedicated secret input field that submits to `/api/v1/secrets/submit`, storing the raw value in `vault.enc` and saving only an opaque reference (`vault://mcp/<serverId>/GITHUB_TOKEN`) in Tier 2 `mcp_servers`.
3. **Handshake & Discovery:** Gateway connects, runs `initialize` + `tools/list`, classifies each discovered tool's default permission tier (`read-only` vs `supervised`), and caches the tool list in Tier 2.
4. **Runtime Injection:** When spawning a `stdio` process or calling a Remote HTTP/SSE server, the gateway resolves `vault://...` refs in memory immediately before execution—never writing plaintext secrets to disk or exposing them to the LLM.

---

## 4. Architecture Decision Records (ADRs 001–010)

| ID | Decision | Status | Rationale & Key Tradeoffs |
|---|---|---|---|
| **ADR-001** | **Silent C# WinForms Tray (`ReplicaTray.exe`) + Localhost Node + PWA** over Electron | Accepted | ~15 KB native launcher using Windows' built-in `csc.exe`, zero bundled Chromium RAM overhead (~300 MB saved), clean taskbar window via PWA. Tradeoff: Windows-specific tray host (macOS/Linux would use a tiny native equivalent later). |
| **ADR-002** | **Direct Local OAuth + In-Process SDK MCPs + Custom MCP Gateway** over Composio | Accepted | Keeps personal email tokens 100% on the user's PC with zero third-party cloud proxy or vendor lock-in. Tradeoff: 5-minute one-time OAuth client setup in Local Mode; CASA Tier 2 (~$500–$900/yr) only if/when hosting Gmail for >100 public SaaS users. |
| **ADR-003** | **Single Typed Client-Server Contract Boundary (Zod + REST/SSE)** | Accepted | Mirrors T3 Code's single transport boundary: prevents frontend/backend drift, simplifies Playwright/mock testing (`REPLICA_MOCK_MODE=1`), and lets the same UI talk to `127.0.0.1:7777`, `replica.family.example`, or `api.replica.app`. |
| **ADR-004** | **4-Tier Storage + Drizzle Repository Interfaces** (SQLite WAL → Postgres) | Accepted | Separates human-owned Markdown (Tier 1), structured source of truth (Tier 2), rebuildable indexes (Tier 3), and encrypted secrets (Tier 4). Repository interfaces + UUIDv7 + `workspace_id` allow swapping SQLite for Postgres without touching domain code. |
| **ADR-005** | **Master Key in Windows Credential Manager + AES-256-GCM `vault.enc`** | Accepted | Bypasses Windows Credential Manager's 2,560-byte blob limit while keeping the 256-bit Master Key protected by the OS keychain. Hard-blocked by `PathGuard` and cleanly swappable to `KmsPostgresTokenStore`. |
| **ADR-006** | **Forward-Only Additive Migrations + `VACUUM INTO` Snapshots + Lazy Zod Upcasters** | Accepted | Guarantees zero-data-loss upgrades for local users who cannot rely on a DBA. Pre-migration snapshots provide instant rollback; lazy Zod upcasters decouple JSON payload evolution from blocking DB migrations. |
| **ADR-007** | **Hub-and-Spoke MCP Gateway with Static Permission Tiers & Auth Gating** | Accepted | Incorporates hard-won T3 Code lessons: gates unauthenticated OAuth MCPs, normalizes issuer URLs, enforces explicit UI approval cards for `supervised` tools, and defaults all built-in connectors to `read-only`. |
| **ADR-008** | **Canonical Portable Export/Import (Versioned JSONL + Markdown, Zero Secrets)** | Accepted | Ensures user conversations, decisions, and memory outlive any database schema or app rewrite, and enables frictionless migration across Local PC, Family Server, and Hosted SaaS without ever exporting raw credentials. |
| **ADR-009** | **Multi-Harness `AgentProvider` Adapter (`Claude` \| `OpenCode` \| `Codex`)** | Accepted | Prevents vendor lock-in to any single agent SDK by normalizing execution into `AgentProvider.run(): AsyncIterable<ProviderEvent>`. Connector guardrails stay centralized in the MCP Gateway while each adapter maps `PathGuard` to its harness's native sandbox (`PreToolUse`, OpenCode permission rules, Codex `sandboxMode` + `approvalMode`). Tradeoff: small per-harness adapter layer to maintain. |
| **ADR-010** | **Three-Topology Deployment (Local PC / 24/7 Family Server / Hosted SaaS)** | Accepted | Solves 24/7 availability for non-technical family members whose laptops are not always on without requiring repo forks or premature public SaaS infrastructure—powered by the exact same `workspace_id`, `TokenStore`, `StorageAdapter`, and `AgentProvider` core. Tradeoff: requires `workspace_id` scoping and adapter interfaces from Day 1. |
