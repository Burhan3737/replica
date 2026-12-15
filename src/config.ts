import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";

/** Folder containing package.json (the Replica install). */
export const PROJECT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * The agent's own home: config, memory, decisions, logs.
 * Override with REPLICA_HOME to keep it somewhere else.
 */
export const HOME_DIR = path.resolve(process.env.REPLICA_HOME ?? path.join(PROJECT_DIR, "agent-home"));

export const PATHS = {
  config: path.join(HOME_DIR, "config.json"),
  env: path.join(HOME_DIR, ".env"),
  state: path.join(HOME_DIR, "state.json"),
  sessions: path.join(HOME_DIR, "web-sessions.json"),
  whatsappAuth: path.join(HOME_DIR, "whatsapp-auth"),
  memoryDir: path.join(HOME_DIR, "memory"),
  memoryFile: path.join(HOME_DIR, "memory", "MEMORY.md"),
  decisionsFile: path.join(HOME_DIR, "memory", "decisions.md"),
  journalDir: path.join(HOME_DIR, "memory", "journal"),
  logsDir: path.join(HOME_DIR, "logs"),
  workspaceDir: path.join(HOME_DIR, "workspace"),
};

export interface ReplicaConfig {
  version: 1;
  /** What the agent calls itself. */
  agentName: string;
  /** Working directory the agent starts in (its "root" on this PC). */
  rootDir: string;
  /** Folders the agent must never read, write, list or search. */
  blockedPaths: string[];
  /** Claude model id or alias; empty = SDK default. */
  model?: string;
  /** Safety cap on agent turns per message. */
  maxTurns: number;
  telegram: {
    enabled: boolean;
    token?: string;
    /** Telegram numeric user ids allowed to talk to the agent. Filled by /pair. */
    allowedUserIds: number[];
  };
  whatsapp: {
    enabled: boolean;
    /**
     * "self": Replica is linked to your own WhatsApp; talk to it in "Message yourself".
     * "bot":  Replica is linked to a separate (spare) number; message that number. Needs /pair.
     */
    mode: "self" | "bot";
    /** In "bot" mode: WhatsApp ids (phone-number and LID forms) allowed to talk to the agent. */
    allowedJids: string[];
  };
  web: {
    enabled: boolean;
    host: string;
    port: number;
    /** Secret used to log in from the phone. */
    token: string;
  };
}

export interface ReplicaState {
  /** Claude Agent SDK session id, so the conversation continues across restarts. */
  sessionId?: string;
}

export function newToken(bytes = 24): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function defaultConfig(): ReplicaConfig {
  return {
    version: 1,
    agentName: "Replica",
    rootDir: path.parse(process.cwd()).root, // e.g. C:\
    blockedPaths: [],
    model: "",
    maxTurns: 60,
    telegram: { enabled: false, allowedUserIds: [] },
    whatsapp: { enabled: false, mode: "self", allowedJids: [] },
    web: { enabled: true, host: "0.0.0.0", port: 7777, token: newToken() },
  };
}

export function configExists(): boolean {
  return fs.existsSync(PATHS.config);
}

export function loadConfig(): ReplicaConfig {
  const raw = JSON.parse(fs.readFileSync(PATHS.config, "utf8"));
  const base = defaultConfig();
  return {
    ...base,
    ...raw,
    telegram: { ...base.telegram, ...raw.telegram },
    whatsapp: { ...base.whatsapp, ...raw.whatsapp },
    web: { ...base.web, ...raw.web },
  };
}

export function saveConfig(cfg: ReplicaConfig): void {
  fs.mkdirSync(HOME_DIR, { recursive: true });
  fs.writeFileSync(PATHS.config, JSON.stringify(cfg, null, 2) + "\n");
}

export function loadState(): ReplicaState {
  try {
    return JSON.parse(fs.readFileSync(PATHS.state, "utf8"));
  } catch {
    return {};
  }
}

export function saveState(state: ReplicaState): void {
  fs.mkdirSync(HOME_DIR, { recursive: true });
  fs.writeFileSync(PATHS.state, JSON.stringify(state, null, 2) + "\n");
}

/** Load agent-home/.env (e.g. ANTHROPIC_API_KEY) into process.env if present. */
export function loadEnvFile(): void {
  if (!fs.existsSync(PATHS.env)) return;
  for (const line of fs.readFileSync(PATHS.env, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const value = m[2].replace(/^(['"])(.*)\1$/, "$2");
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}
