import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { query, type HookCallback, type Options, type Query } from "@anthropic-ai/claude-agent-sdk";
import { HOME_DIR, PATHS, PROJECT_DIR, loadState, saveConfig, saveState, type ReplicaConfig } from "./config.ts";
import { PathGuard, expand } from "./guard.ts";
import { buildSystemPromptAppend, logMessage } from "./memory.ts";

export type Source = "terminal" | "telegram" | "whatsapp" | "web";

/** Channel-specific routing info (e.g. which Telegram chat to answer). */
export interface JobMeta {
  chatId?: number;
  /** WhatsApp chat to answer. */
  jid?: string;
}

interface Job {
  id: number;
  source: Source;
  meta: JobMeta;
  text: string;
}

export type AgentEvent =
  | { kind: "user"; jobId: number; source: Source; meta: JobMeta; text: string }
  | { kind: "start"; jobId: number; source: Source; meta: JobMeta }
  | { kind: "text"; jobId: number; source: Source; meta: JobMeta; text: string }
  | { kind: "tool"; jobId: number; source: Source; meta: JobMeta; name: string; summary: string }
  | { kind: "denied"; jobId: number; source: Source; meta: JobMeta; reason: string }
  | { kind: "done"; jobId: number; source: Source; meta: JobMeta; text: string; costUsd?: number; error?: string }
  | { kind: "notice"; text: string };

export type Reply = (text: string) => void | Promise<void>;

const HELP = `Commands:
/help            this list
/status          what the agent is doing
/stop            stop the current task (and clear the queue)
/new             start a fresh conversation (memory files are kept)
/memory          show the agent's MEMORY.md
/blocked         list blocked folders
/block <path>    block another folder
/unblock <path>  unblock a folder           (PC terminal only)
/pair            pair a Telegram/WhatsApp account  (PC terminal only)
/unpair          remove all paired accounts        (PC terminal only)
/wa-link         show a WhatsApp QR code to link   (PC terminal only)
/wa-unlink       unlink WhatsApp from this PC      (PC terminal only)
/link            new one-time phone login link + QR  (PC terminal only)
/logout-all      log out every web session  (PC terminal only)
Anything else is sent to the agent.`;

function summarizeTool(name: string, input: Record<string, unknown>): string {
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  const short = (t: string, n = 90) => (t.length > n ? t.slice(0, n - 1) + "…" : t);
  switch (name) {
    case "Bash":
    case "PowerShell":
      return short(s(input.command).replace(/\s+/g, " "));
    case "Read":
    case "Write":
    case "Edit":
    case "NotebookEdit":
      return s(input.file_path) || s(input.notebook_path);
    case "Glob":
    case "Grep":
      return short(`${s(input.pattern)}${input.path ? `  in ${s(input.path)}` : ""}`);
    case "WebFetch":
      return s(input.url);
    case "WebSearch":
      return s(input.query);
    case "Agent":
    case "Task":
      return short(s(input.description));
    default:
      return "";
  }
}

export class AgentCore extends EventEmitter {
  readonly guard: PathGuard;
  private queue: Job[] = [];
  private current: { job: Job; abort: AbortController; startedAt: number; query?: Query; stopping?: boolean } | null = null;
  private nextId = 1;

  constructor(public cfg: ReplicaConfig) {
    super();
    this.guard = new PathGuard(this.guardOptions());
  }

  /**
   * The owner's block list, plus: the whole Replica install is protected (so the agent can't
   * edit its own guard, launcher or UI), except the agent's home; inside the home, its secrets
   * stay protected.
   */
  private guardOptions() {
    return {
      blocked: this.cfg.blockedPaths,
      protectedPaths: [PROJECT_DIR, PATHS.config, PATHS.env, PATHS.sessions, PATHS.whatsappAuth],
      exempt: [HOME_DIR],
    };
  }

  private emitEvent(e: AgentEvent): void {
    this.emit("event", e);
  }

  notice(text: string): void {
    this.emitEvent({ kind: "notice", text });
  }

  persistConfig(): void {
    saveConfig(this.cfg);
    this.guard.configure(this.guardOptions());
  }

  /** Entry point for every channel. Commands are answered via `reply`; prompts are queued. */
  async handleInput(text: string, source: Source, meta: JobMeta, reply: Reply): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (trimmed.startsWith("/")) {
      const handled = await this.runCommand(trimmed, source, reply);
      if (handled) return;
    }
    const job: Job = { id: this.nextId++, source, meta, text: trimmed };
    logMessage({ source, role: "user", text: trimmed });
    this.emitEvent({ kind: "user", jobId: job.id, source, meta, text: trimmed });
    this.queue.push(job);
    if (this.current) await reply(`Queued (#${this.queue.length}). I'll get to it after the current task.`);
    void this.pump();
  }

  private async runCommand(line: string, source: Source, reply: Reply): Promise<boolean> {
    const [cmdRaw, ...rest] = line.split(/\s+/);
    const cmd = cmdRaw.toLowerCase().replace(/@.*$/, ""); // telegram adds @botname
    const arg = rest.join(" ").trim().replace(/^"(.*)"$/, "$1");
    switch (cmd) {
      case "/help":
      case "/start":
        await reply(HELP);
        return true;
      case "/status": {
        if (!this.current) {
          await reply(`Idle. Session: ${loadState().sessionId ? "continuing" : "new"}.`);
        } else {
          const secs = Math.round((Date.now() - this.current.startedAt) / 1000);
          await reply(`Working for ${secs}s on: "${this.current.job.text.slice(0, 120)}" (${this.queue.length} queued).`);
        }
        return true;
      }
      case "/stop": {
        const dropped = this.queue.length;
        this.queue = [];
        if (this.current) {
          this.stopCurrent();
          await reply(`Stopping current task${dropped ? ` and dropped ${dropped} queued` : ""}.`);
        } else {
          await reply("Nothing running.");
        }
        return true;
      }
      case "/new":
        saveState({});
        logMessage({ source, role: "system", text: "new conversation" });
        await reply("Started a fresh conversation. Long-term memory files are kept.");
        return true;
      case "/memory":
        await reply(fs.existsSync(PATHS.memoryFile) ? fs.readFileSync(PATHS.memoryFile, "utf8") : "(no memory yet)");
        return true;
      case "/blocked":
        await reply(this.cfg.blockedPaths.length ? "Blocked folders:\n" + this.cfg.blockedPaths.join("\n") : "No folders are blocked.");
        return true;
      case "/block": {
        if (!arg) {
          await reply("Usage: /block <absolute folder path>");
          return true;
        }
        const abs = path.resolve(expand(arg));
        if (!path.isAbsolute(expand(arg))) {
          await reply("Give a full path, e.g. /block C:\Users\me\Private or /block ~/Private");
          return true;
        }
        if (!this.cfg.blockedPaths.some((p) => path.resolve(p).toLowerCase() === abs.toLowerCase())) {
          this.cfg.blockedPaths.push(abs);
          this.persistConfig();
        }
        await reply(`Blocked: ${abs}\nApplies immediately.`);
        this.notice(`Folder blocked via ${source}: ${abs}`);
        return true;
      }
      case "/unblock": {
        if (source !== "terminal") {
          await reply("For safety, folders can only be unblocked from the PC terminal.");
          return true;
        }
        if (!arg) {
          await reply("Usage: /unblock <folder path>");
          return true;
        }
        const abs = path.resolve(expand(arg)).toLowerCase();
        const before = this.cfg.blockedPaths.length;
        this.cfg.blockedPaths = this.cfg.blockedPaths.filter((p) => path.resolve(p).toLowerCase() !== abs);
        this.persistConfig();
        await reply(before === this.cfg.blockedPaths.length ? `Not in the block list: ${arg}` : `Unblocked: ${arg}`);
        return true;
      }
      case "/pair":
      case "/unpair":
      case "/wa-link":
      case "/wa-unlink":
      case "/link":
      case "/logout-all": {
        if (source !== "terminal") {
          await reply("For safety, that command only works from the PC terminal.");
          return true;
        }
        if (this.listenerCount("control:" + cmd.slice(1)) === 0) {
          await reply(
            cmd === "/link"
              ? "The web app is disabled (npm run setup)."
              : cmd.startsWith("/wa-")
                ? "WhatsApp is not enabled (npm run setup)."
                : "No channel needs pairing: Telegram is off and WhatsApp isn't in bot mode (npm run setup).",
          );
          return true;
        }
        this.emit("control:" + cmd.slice(1), reply);
        return true;
      }
      default:
        return false; // unknown slash text goes to the agent as a normal message
    }
  }

  /** Graceful interrupt first; hard abort if the agent hasn't stopped within 3s. */
  private stopCurrent(): void {
    const cur = this.current;
    if (!cur || cur.stopping) return;
    cur.stopping = true;
    cur.query?.interrupt().catch(() => cur.abort.abort());
    setTimeout(() => {
      if (this.current === cur) cur.abort.abort();
    }, 3000);
  }

  private async pump(): Promise<void> {
    if (this.current) return;
    const job = this.queue.shift();
    if (!job) return;
    const abort = new AbortController();
    this.current = { job, abort, startedAt: Date.now() };
    let done: AgentEvent | undefined;
    try {
      done = await this.runJob(job, abort);
    } finally {
      // Clear "busy" before announcing completion, so replies to it don't see a stale busy state.
      this.current = null;
      if (done) this.emitEvent(done);
      void this.pump();
    }
  }

  private buildOptions(abort: AbortController, resume: string | undefined): Options {
    const guardHook: HookCallback = async (input) => {
      if (input.hook_event_name !== "PreToolUse") return {};
      const reason = this.guard.check(input.tool_name, input.tool_input, input.cwd || this.cfg.rootDir);
      if (!reason) return {};
      if (this.current) {
        const { job } = this.current;
        this.emitEvent({ kind: "denied", jobId: job.id, source: job.source, meta: job.meta, reason });
      }
      return {
        hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason },
      };
    };

    return {
      cwd: this.cfg.rootDir,
      additionalDirectories: [HOME_DIR],
      model: this.cfg.model || undefined,
      resume,
      maxTurns: this.cfg.maxTurns,
      abortController: abort,
      // The owner is on a phone and can't answer permission prompts; the folder guard
      // (a PreToolUse hook, which wins over every permission mode) is the safety boundary.
      permissionMode: "bypassPermissions",
      allowDangerouslySkipPermissions: true,
      // Isolated from this PC's Claude Code settings/CLAUDE.md: Replica has its own identity and memory.
      settingSources: [],
      systemPrompt: { type: "preset", preset: "claude_code", append: buildSystemPromptAppend(this.cfg) },
      hooks: { PreToolUse: [{ hooks: [guardHook] }] },
      stderr: (data: string) => {
        try {
          fs.appendFileSync(path.join(PATHS.logsDir, "sdk-stderr.log"), data);
        } catch {
          /* ignore */
        }
      },
    };
  }

  private async runJob(job: Job, abort: AbortController): Promise<AgentEvent> {
    const { id: jobId, source, meta } = job;
    this.emitEvent({ kind: "start", jobId, source, meta });
    const prompt = `[via ${source}] ${job.text}`;

    // Set once the SDK session has started; after that a failure must not be retried,
    // because tools may already have run.
    let gotInit = false;
    const attempt = async (resume: string | undefined) => {
      let finalText = "";
      let cost: number | undefined;
      let error: string | undefined;
      const texts: string[] = [];

      const q = query({ prompt, options: this.buildOptions(abort, resume) });
      if (this.current) this.current.query = q;
      for await (const msg of q) {
        if (msg.type === "system" && msg.subtype === "init") {
          gotInit = true;
          saveState({ sessionId: msg.session_id });
        } else if (msg.type === "assistant" && msg.parent_tool_use_id === null) {
          for (const block of msg.message.content) {
            if (block.type === "text" && block.text.trim()) {
              texts.push(block.text);
              this.emitEvent({ kind: "text", jobId, source, meta, text: block.text });
            } else if (block.type === "tool_use") {
              const input = (block.input ?? {}) as Record<string, unknown>;
              this.emitEvent({ kind: "tool", jobId, source, meta, name: block.name, summary: summarizeTool(block.name, input) });
            }
          }
        } else if (msg.type === "result") {
          saveState({ sessionId: msg.session_id });
          cost = msg.total_cost_usd;
          if (msg.subtype === "success") finalText = msg.result;
          else error = `${msg.subtype}${"errors" in msg && msg.errors?.length ? ": " + msg.errors.join("; ") : ""}`;
        }
      }
      return { finalText: finalText || texts.at(-1) || "", cost, error };
    };

    const resume = loadState().sessionId;
    const canRetryFresh = () => !!resume && !gotInit && !abort.signal.aborted && !this.current?.stopping;
    const retryFresh = () => {
      this.notice("Could not resume the previous conversation; starting a fresh one.");
      saveState({});
      return attempt(undefined);
    };
    try {
      let r;
      try {
        r = await attempt(resume);
        if (r.error && canRetryFresh()) r = await retryFresh();
      } catch (e) {
        // Only a failure before the session started (e.g. a stale session id) is retried.
        if (canRetryFresh()) r = await retryFresh();
        else throw e;
      }
      const text = this.current?.stopping
        ? "Stopped."
        : r.finalText || (r.error ? `Stopped: ${r.error}` : "(done, no text reply)");
      logMessage({ source, role: "agent", text, costUsd: r.cost });
      return { kind: "done", jobId, source, meta, text, costUsd: r.cost, error: r.error };
    } catch (e) {
      const aborted = abort.signal.aborted || !!this.current?.stopping;
      const text = aborted ? "Stopped." : `Error: ${(e as Error).message ?? e}`;
      logMessage({ source, role: "system", text });
      return { kind: "done", jobId, source, meta, text, error: aborted ? "aborted" : String(e) };
    }
  }

  get busy(): boolean {
    return this.current !== null;
  }
}
