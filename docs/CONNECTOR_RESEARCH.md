# Connector Architecture Research: Hosted OAuth, Composio & T3 Code

> Research backing the Replica v2 architecture ([PLAN.md](./PLAN.md)). Covers:
> 1. Hosting your own multi-user OAuth connectors (Gmail, Outlook) without a managed platform
> 2. What Composio is and how it compares
> 3. How the open-source **T3 Code** (`pingdotgg/t3code`) implements connectors & MCP

---

## 1. Hosting Your Own OAuth Connectors (Without a Managed Platform)

When you host Replica for third-party users using **your own OAuth apps** (no Composio/Nango/Pipedream):
- You register **one** OAuth app per provider (one Google Cloud OAuth Client, one Microsoft Entra ID App Registration)—not one per user.
- Clicking **Connect** redirects the user through OAuth 2.0 + PKCE to Google/Microsoft, returns an authorization code to your HTTPS callback (`https://api.replica.app/oauth/<provider>/callback`), and your backend exchanges it server-side for `access_token` + `refresh_token`.
- Tokens are stored **encrypted at rest** (envelope encryption: AES-256-GCM per-record DEK wrapped by cloud KMS) keyed by `(user_id, provider, account_id)`. Raw tokens are **never** sent to the browser or injected into LLM prompts.
- Token refresh uses a **per-connection mutex/lock** (Redis or Postgres `SELECT ... FOR UPDATE`) to avoid race conditions when providers rotate refresh tokens.

### Gmail / Google Workspace (The Strictest Provider)
Gmail scopes (`gmail.readonly`, `gmail.modify`, `gmail.send`) are **Restricted Scopes**:

| Google OAuth State | Refresh Token Lifespan | User Cap | Consent Screen |
|---|---|---|---|
| **Testing Mode** | Expires every **7 days** | Max 100 manually allowlisted testers | Normal (for allowlisted emails) |
| **In Production (Unverified)** | **Persistent** | **Hard lifetime cap of 100 unique users** (cumulative; user #101 gets `403 access_denied`) | Scary *"Google hasn't verified this app"* screen |
| **In Production (Verified + CASA)** | **Persistent** (50 active refresh tokens/user/client cap) | **Unlimited** | Clean, trusted **Replica** consent screen |

**To host Gmail for >100 public users yourself, you need:**
1. **Google Brand & Scope Verification:** Verified domain, public Privacy Policy explicitly citing Google's Limited Use policy, and a YouTube demo video of the OAuth flow.
2. **CASA Tier 2 Annual Security Assessment:** Performed by an App Defense Alliance authorized lab (e.g., TAC Security, ValueMentor).
   - **Cost:** **~$500–$900/year** (recurring annually).
   - **Timeline:** ~2–4 weeks end-to-end (scan + ~54-question SAQ + OWASP ASVS fixes).
3. **2026/2027 AI-Specific Google Rules (Important):**
   - Strictly no generalized AI/ML training on Gmail data.
   - **Google Workspace AI Tools Addendum (enforced Feb 1, 2027):** AI agents accessing Workspace must route through **Google's official MCP servers** (or Workspace CLI) rather than raw REST APIs, and any derived data (embeddings/memory indexes built from Gmail) can be retained for **at most 30 days** (and purged immediately on revocation).

### Outlook / Microsoft 365 (Cheaper, Different Friction)
- **No paid annual audit** like CASA.
- Register a multi-tenant **Microsoft Entra ID** app targeting `/common` (personal + work/school accounts) and complete free **Microsoft Publisher Verification** (via Microsoft AI Cloud Partner Program + verified domain) for the blue verified badge.
- **Personal Outlook/Hotmail accounts:** Zero friction—users consent directly to `Mail.Read`.
- **Corporate Microsoft 365 accounts:** Most corporate IT tenants block self-consent for `Mail.Read` and require a tenant admin to approve once (provide an `/v2.0/adminconsent` link). Publisher Verification doesn't bypass admin consent, but makes IT far more likely to approve.

### Designing Cleanly for Local-Now → Hosted-Later
Keep your connector tools decoupled from token storage via two tiny interfaces:
- **`TokenStore`:** `getTokens`, `saveTokens`, `deleteTokens`, `withRefreshLock`
  - *Local PC:* OS Credential Manager / encrypted local store + in-process mutex (no CASA needed for personal use; just set your GCP app to "In Production" to avoid 7-day token expiry).
  - *Hosted SaaS:* KMS-encrypted Postgres + Redis/Postgres advisory lock.
- **`Connector` / MCP Layer:** Provider tool adapters (Gmail, Outlook) only receive a valid access token (or MCP session) and never care whether Replica is running on `127.0.0.1` or `api.replica.app`.

---

## 2. What Is Composio (and Should We Use It)?

**Composio** is a **managed OAuth + tool-execution proxy + MCP gateway** for AI agents (250–2,000+ SaaS apps).
- **How it works:** Instead of registering OAuth apps and building API wrappers yourself, Replica sends the user to a Composio Connect link. Composio stores the encrypted OAuth tokens in its cloud (SOC 2 Type II) and executes tool calls server-side (your agent calls Composio's MCP/API, Composio injects the user's token and hits Gmail/Outlook, then returns the JSON result).
- **Managed Auth vs. Bring Your Own (BYO) OAuth:**
  - **Managed Auth:** Uses Composio's pre-verified/CASA-audited OAuth apps → instant Gmail without CASA, **but** the consent screen says **"Composio"** (not Replica), and traffic shares Composio's quotas.
  - **BYO OAuth (White-label):** Consent screen says **"Replica"**, **but** because it's your Google Client ID, **you still have to pay for & pass CASA Tier 2 yourself**.
- **Pricing (2025/2026):** Hobby Free ($0/mo, 100k tool calls, 20k managed-app calls), Pro ($29/mo + usage), Enterprise (custom; required for self-hosting/BYOC or full white-labeling).
- **Verdict for Replica:** Since you want **your own** connector layer (and a private local-first PC experience), **skip Composio** for core connectors. Routing a local personal agent's emails through a third-party cloud proxy undermines local privacy and creates vendor lock-in (migrating off forces every user to re-auth).

---

## 3. How T3 Code (`pingdotgg/t3code`) Implements Connectors & Architecture

T3 Code (open-source by Theo Browne / pingdotgg & contributors) is a "bring-your-own-subscription" control plane for local AI agents (Claude Code, Codex, etc.) with Web, Electron, and Mobile surfaces.

### Key Patterns Directly Applicable to Replica
1. **Single Client-Server Boundary (`apps/server` + typed RPC):**
   - One local server owns agent processes, durable SQLite state, and files. Local browser UI, desktop shell, and any future remote/mobile client all talk to the same authenticated server boundary.
2. **Hub-and-Spoke MCP Gateway (`Settings → Tools` + `MCP gateway`):**
   - Users add any **Remote HTTP/SSE** or **Local `stdio`** MCP server once in the UI (`+ Add server`) or config JSON.
   - T3 Code's gateway **terminates OAuth (PKCE) centrally** inside the local server, caches/refreshes tokens locally, and exposes pre-authenticated proxy routes to downstream agent sessions.
3. **Out-of-Band Secret Store + Private `request_secret` UI Cards:**
   - Secrets are never written plaintext to config JSON or shown in LLM chat transcripts. When an agent needs a credential, the UI renders a private secret-input card that writes directly to the local secret store.
4. **Static Per-Tool Permission Tiers (`McpToolAccess.ts`):**
   - Every tool declares its required access tier: **Read-only** (default) vs **Supervised** vs **Full access**, with one-click revocation in Settings.
5. **Real-World Pitfalls T3 Code Hit (That We Will Avoid From Day 1):**
   - **Never forward unauthenticated OAuth MCP servers** to strict downstream agents—gate them until signed in.
   - **Normalize OAuth issuer URLs** (strip trailing slashes before `/.well-known/oauth-authorization-server` discovery).
   - **Wire MCP elicitation / approval prompts** explicitly in the UI so interactive confirmations aren't silently auto-declined.
   - **Test Windows `127.0.0.1` vs `localhost` OAuth loopback callbacks** early.
   - **Watch context-window bloat** as users add many connectors (load/expose only enabled connector tools cleanly).
