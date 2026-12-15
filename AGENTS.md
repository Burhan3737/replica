# Repository Rules — Replica

These rules apply to all contributors and AI coding agents working in this repository.

## 1. Strict Privacy & Zero Personal Data in Git (Hard Rule)

This project connects to personal accounts (Gmail, Outlook, Calendar, Claude, local files). **Nothing personal or secret may ever be committed or pushed to Git.**

### Never commit:
- **Credentials, secrets, or tokens:** API keys (`sk-ant-...`, `GOCSPX-...`, etc.), OAuth `client_secret`s, access/refresh tokens, `.env` files, private keys (`*.pem`, `*.key`), cookies, or session files.
- **Personal runtime state:** `agent-home/`, `secrets/`, `MEMORY.md`, `decisions.md`, journals, chat logs (`*.jsonl`), local SQLite databases (`*.sqlite`, `*.db`), or WhatsApp/Telegram auth folders.
- **Personal information in code, tests, docs, or screenshots:** Real email addresses, real inbox messages, phone numbers, personal file paths with private data, or real OAuth Client IDs belonging to personal accounts. Always use clearly fictional placeholder data (e.g., `alex@example.com`, `demo-client-id`) in tests, docs, and UI mockups.
- **Temporary work:** `.agentTempWork/` must stay ignored and never be committed.

### Mandatory pre-commit & pre-push checks:
1. Keep the repository pre-commit hook active (`git config core.hooksPath .githooks`). Never bypass it with `--no-verify` to push secrets or personal data.
2. Before pushing, inspect `git status` and `git diff --cached` (or `git ls-files`) to verify no sensitive paths or personal data are included.

## 2. Architecture & Security Invariants

- **Token Isolation:** Connector OAuth tokens must always be stored in a protected secrets location that `PathGuard` blocks the agent from reading.
- **Least Privilege:** New connectors default to **read-only** scopes until explicit user-approval flows are implemented.
- **README Audience:** Keep `README.md` clean and user-facing. Put internal planning, research, and technical deep dives under `docs/`.

## 3. Orchestrator Workflow

- **Session Bootstrap:** At the start of every session, read `docs/ORCHESTRATOR_MEMORY.md` to load the Orchestrator's identity, product vision, locked-in decisions, active phase, and strict subagent delegation rules.
- **Keep It Current:** Update `docs/ORCHESTRATOR_MEMORY.md` whenever major decisions, milestones, or backlog items change (never include personal data or secrets).
