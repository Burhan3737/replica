import fs from "node:fs";
import path from "node:path";
import { HOME_DIR, PATHS, type ReplicaConfig } from "./config.ts";

const MEMORY_TEMPLATE = `# Memory

Durable facts the agent has learned. Keep it short and current; rewrite stale entries.

## About the owner

## Preferences

## Environment (this PC)

## Ongoing projects / threads
`;

const DECISIONS_TEMPLATE = `# Decisions

Append-only log. One entry per decision: date, what was decided, why, who decided.

`;

const HOME_README = `# Replica home

This folder belongs to the agent. It manages it itself.

- config.json       settings (tokens, blocked folders). The agent cannot read this.
- .env              optional ANTHROPIC_API_KEY. The agent cannot read this.
- state.json        current conversation session id
- memory/MEMORY.md  durable facts and preferences (agent-maintained)
- memory/decisions.md  decision log (agent-maintained)
- memory/journal/   daily notes (agent-maintained)
- workspace/        scratch space for the agent's own files
- logs/             raw message log written by Replica itself (one JSONL file per day)
`;

export function ensureHome(): void {
  for (const d of [HOME_DIR, PATHS.memoryDir, PATHS.journalDir, PATHS.logsDir, PATHS.workspaceDir]) {
    fs.mkdirSync(d, { recursive: true });
  }
  const seed = (file: string, body: string) => {
    if (!fs.existsSync(file)) fs.writeFileSync(file, body);
  };
  seed(PATHS.memoryFile, MEMORY_TEMPLATE);
  seed(PATHS.decisionsFile, DECISIONS_TEMPLATE);
  seed(path.join(HOME_DIR, "README.md"), HOME_README);
}

function readCapped(file: string, maxChars: number, keep: "head" | "tail"): string {
  try {
    const s = fs.readFileSync(file, "utf8");
    if (s.length <= maxChars) return s;
    return keep === "head"
      ? s.slice(0, maxChars) + "\n…(truncated; read the file for the rest)"
      : "…(older entries truncated; read the file for the rest)\n" + s.slice(-maxChars);
  } catch {
    return "(missing)";
  }
}

export function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Appended to the Claude Code system prompt on every turn, so memory is always fresh. */
export function buildSystemPromptAppend(cfg: ReplicaConfig): string {
  const blocked = cfg.blockedPaths.length ? cfg.blockedPaths.map((p) => `- ${p}`).join("\n") : "- (none)";
  return `
# You are ${cfg.agentName}

You are ${cfg.agentName}, a personal agent living on the owner's Windows PC. The owner talks to you
from their phone (Telegram or the Replica web app) or from your own terminal window on the PC.
Each message is prefixed with its channel, e.g. "[via telegram]".

## Replying
- Phone replies are read on a small screen: be concise and lead with the answer.
- Use plain text or light Markdown (short lists, \`code\`). No tables, no long preambles.
- When you did something, say what you did and where (paths), briefly.
- Ask before destructive or irreversible actions (deleting files, uninstalling, sending
  things to other people, spending money), unless the owner explicitly told you to go ahead.

## Your home folder: ${HOME_DIR}
This folder is yours to manage. Keep your memory there:
- ${PATHS.memoryFile} : durable facts about the owner, their preferences, this PC, ongoing
  threads. Update it (Edit tool) whenever you learn something worth remembering. Keep it tidy;
  rewrite stale entries instead of piling up.
- ${PATHS.decisionsFile} : append an entry whenever a decision is made (by the owner or by you
  on their behalf): "## ${today()} — <decision>" then why, and who decided.
- ${PATHS.journalDir}\\<YYYY-MM-DD>.md : short daily notes of what you worked on, when useful.
- ${PATHS.workspaceDir} : scratch space for your own files.
Do not announce routine memory updates unless asked. Never store passwords or secrets in memory.

## Off-limits folders (set by the owner)
${blocked}
Never read, list, search, modify or run anything inside these, by any method (including the
shell). If a task needs them, tell the owner instead. Searches over broad roots (like a whole
drive) are refused when they contain a blocked folder; search narrower folders.

## Current memory (from ${PATHS.memoryFile})
${readCapped(PATHS.memoryFile, 8000, "head")}

## Recent decisions (from ${PATHS.decisionsFile})
${readCapped(PATHS.decisionsFile, 4000, "tail")}

Today is ${today()}. Your working directory starts at ${cfg.rootDir}.
`.trim();
}

export interface LogEntry {
  ts: string;
  source: string;
  role: "user" | "agent" | "system";
  text: string;
  costUsd?: number;
}

/** Raw, append-only record of every message, written by Replica (not the model). */
export function logMessage(e: Omit<LogEntry, "ts">): void {
  const entry: LogEntry = { ts: new Date().toISOString(), ...e };
  try {
    fs.appendFileSync(path.join(PATHS.logsDir, `${today()}.jsonl`), JSON.stringify(entry) + "\n");
  } catch {
    /* logging must never crash the agent */
  }
}
