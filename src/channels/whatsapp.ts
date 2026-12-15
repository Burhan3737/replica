import fs from "node:fs";
import path from "node:path";
import pino from "pino";
import qrcode from "qrcode-terminal";
import makeWASocket, {
  Browsers,
  DisconnectReason,
  areJidsSameUser,
  isJidBroadcast,
  isJidGroup,
  isJidNewsletter,
  jidNormalizedUser,
  useMultiFileAuthState,
  type WAMessage,
  type WASocket,
} from "@whiskeysockets/baileys";
import { PATHS } from "../config.ts";
import type { AgentCore, AgentEvent, Reply } from "../agent.ts";
import { PairingWindow, splitMessage } from "./text.ts";

export interface IncomingKey {
  id: string;
  remoteJid: string;
  remoteJidAlt?: string | null;
  fromMe: boolean;
  text: string;
  timestampMs: number;
}

export interface RouteContext {
  mode: "self" | "bot";
  isMe: (jid: string | null | undefined) => boolean;
  isAllowed: (jids: (string | null | undefined)[]) => boolean;
  connectedAt: number;
  prefix: string;
  sentIds: Set<string>;
  seenIds: Set<string>;
}

/**
 * Who may command the agent over WhatsApp. "handle" = pass to the agent, "unpaired" = a stranger
 * in bot mode (only a /pair attempt is considered), "skip" = ignore silently.
 */
export function routeMessage(k: IncomingKey, type: string, ctx: RouteContext): "handle" | "unpaired" | "skip" {
  if (ctx.sentIds.has(k.id) || ctx.seenIds.has(k.id)) return "skip";
  if (k.timestampMs && k.timestampMs < ctx.connectedAt - 60_000) return "skip"; // history/backfill
  if (ctx.mode === "self") {
    // Only my own messages in my own "Message yourself" chat; never other chats.
    if (!k.fromMe || !(ctx.isMe(k.remoteJid) || ctx.isMe(k.remoteJidAlt))) return "skip";
    if (k.text.startsWith(ctx.prefix.trim())) return "skip"; // our own reply echoed back
    return "handle";
  }
  if (k.fromMe || type !== "notify") return "skip";
  return ctx.isAllowed([k.remoteJid, k.remoteJidAlt]) ? "handle" : "unpaired";
}

/**
 * WhatsApp channel via Baileys (unofficial: links Replica as a "linked device", like WhatsApp Web).
 * Using it is against WhatsApp's terms and can get the number banned; prefer a spare number.
 *
 * Modes:
 *  - "self": linked to your own WhatsApp. Talk to the agent in the "Message yourself" chat. Only your
 *    own messages in that chat are read; every other chat is ignored. Replies are prefixed with the
 *    agent's name, and Replica ignores its own replies.
 *  - "bot": linked to a separate number. Message that number from your phone. Unknown senders are
 *    ignored unless they pair with a code shown in the PC terminal (/pair).
 *
 * The link (session keys) is stored in agent-home/whatsapp-auth, which the agent itself can't touch.
 * Set REPLICA_WA_DEBUG=1 to log incoming message keys (not contents) to logs/whatsapp-debug.log.
 */
export function startWhatsApp(core: AgentCore, print: (line: string) => void): { stop: () => void } | null {
  const wa = core.cfg.whatsapp;
  if (!wa.enabled) return null;

  const name = core.cfg.agentName;
  const prefix = `*${name}:* `;
  const debug = process.env.REPLICA_WA_DEBUG === "1";
  let sock: WASocket | null = null;
  let stopped = false;
  let retry = 0;
  let connectedAt = 0;
  /** Ids of messages Replica sent, so self-mode doesn't answer its own replies. */
  const sentIds = new Set<string>();
  /** Ids already handled (a message can arrive both as "notify" and "append"). */
  const seenIds = new Set<string>();
  const remember = (set: Set<string>, id: string | null | undefined) => {
    if (!id) return;
    set.add(id);
    if (set.size > 2000) set.delete(set.values().next().value as string);
  };
  const pairing = new PairingWindow();
  const ignored = new Set<string>();

  const debugLog = (obj: unknown) => {
    if (!debug) return;
    try {
      fs.appendFileSync(path.join(PATHS.logsDir, "whatsapp-debug.log"), JSON.stringify(obj) + "\n");
    } catch {
      /* ignore */
    }
  };

  const isMe = (jid: string | null | undefined) => {
    const me = sock?.user;
    if (!jid || !me) return false;
    return areJidsSameUser(jid, me.id) || (!!me.lid && areJidsSameUser(jid, me.lid));
  };
  const isAllowed = (jids: (string | null | undefined)[]) =>
    jids.some((j) => j && wa.allowedJids.some((a) => areJidsSameUser(a, j)));

  const send = async (jid: string, text: string) => {
    if (!sock) return core.notice("WhatsApp is not connected; reply not sent.");
    for (const chunk of splitMessage(text || "(empty)")) {
      try {
        const sent = await sock.sendMessage(jid, { text: wa.mode === "self" ? prefix + chunk : chunk });
        remember(sentIds, sent?.key?.id);
      } catch (e) {
        core.notice(`WhatsApp send failed: ${(e as Error).message}`);
      }
    }
  };

  const textOf = (m: WAMessage) => m.message?.conversation ?? m.message?.extendedTextMessage?.text ?? "";
  const timestampMs = (m: WAMessage) => {
    const t = m.messageTimestamp as unknown;
    const n = typeof t === "number" ? t : Number((t as { toString(): string } | undefined)?.toString() ?? 0);
    return n * 1000;
  };

  const handle = async (m: WAMessage, type: string) => {
    const key = m.key;
    const jid = key.remoteJid;
    debugLog({ type, id: key.id, remoteJid: jid, remoteJidAlt: key.remoteJidAlt, fromMe: key.fromMe, me: sock?.user });
    if (!jid || !m.message || !key.id) return;
    const text = textOf(m).trim();
    const decision = routeMessage(
      { id: key.id, remoteJid: jid, remoteJidAlt: key.remoteJidAlt, fromMe: !!key.fromMe, text, timestampMs: timestampMs(m) },
      type,
      { mode: wa.mode, isMe, isAllowed, connectedAt, prefix, sentIds, seenIds },
    );
    if (decision === "skip") return;
    if (decision === "unpaired") {
      const who = `${m.pushName ?? "unknown"} (${jidNormalizedUser(key.remoteJidAlt ?? jid)})`;
      const p = text.match(/^\/pair\s+(\d+)$/);
      if (!pairing.active || !p) {
        if (!ignored.has(jid)) core.notice(`Ignored WhatsApp message from unpaired ${who}.`);
        ignored.add(jid);
        return;
      }
      remember(seenIds, key.id);
      const result = pairing.attempt(p[1]);
      if (result === "ok") {
        for (const j of [jid, key.remoteJidAlt]) if (j) wa.allowedJids.push(jidNormalizedUser(j));
        core.persistConfig();
        core.notice(`WhatsApp paired with ${who}.`);
        await send(jid, `Paired. You can now talk to ${name}. Send /help for commands.`);
      } else if (result === "closed") {
        core.notice(`WhatsApp pairing cancelled after too many wrong codes (last from ${who}). Run /pair to try again.`);
      } else {
        await send(jid, "Wrong code.");
      }
      return;
    }

    remember(seenIds, key.id);
    if (!text) {
      await send(jid, "Only text messages are supported for now.");
      return;
    }
    void core.handleInput(text, "whatsapp", { jid }, (reply) => send(jid, reply));
  };

  const connect = async (allowQr: boolean): Promise<void> => {
    if (stopped) return;
    const { state, saveCreds } = await useMultiFileAuthState(PATHS.whatsappAuth);
    const linked = !!state.creds.me?.id;
    if (!linked && !allowQr) {
      core.notice("WhatsApp is not linked. Type /wa-link to show a QR code.");
      return;
    }
    const s = makeWASocket({
      auth: state,
      logger: pino({ level: "silent" }),
      browser: Browsers.windows(name),
      markOnlineOnConnect: false, // keep phone notifications working
      syncFullHistory: false,
      shouldIgnoreJid: (jid) => !!(isJidGroup(jid) || isJidBroadcast(jid) || isJidNewsletter(jid)),
    });
    sock = s;
    let qrShown = 0;

    s.ev.on("creds.update", saveCreds);
    s.ev.on("connection.update", (u) => {
      if (sock !== s) return;
      if (u.qr) {
        qrShown++;
        qrcode.generate(u.qr, { small: true }, (qr) =>
          print(
            (qrShown === 1
              ? "WhatsApp: on your phone open WhatsApp > Settings > Linked devices > Link a device, then scan:\n"
              : "WhatsApp: new QR code (the previous one expired):\n") + qr,
          ),
        );
      }
      if (u.connection === "open") {
        retry = 0;
        connectedAt = Date.now();
        const me = s.user ? jidNormalizedUser(s.user.id) : "?";
        core.notice(
          wa.mode === "self"
            ? `WhatsApp linked (${me}). Talk to ${name} in your "Message yourself" chat.`
            : `WhatsApp linked as bot number ${me}.`,
        );
        if (wa.mode === "bot" && wa.allowedJids.length === 0) {
          core.notice(`WhatsApp pairing: send "/pair ${pairing.open()}" to ${me} within 10 minutes.`);
        }
      }
      if (u.connection === "close") {
        sock = null;
        if (stopped) return;
        const code = (u.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
        if (code === DisconnectReason.loggedOut) {
          fs.rmSync(PATHS.whatsappAuth, { recursive: true, force: true });
          core.notice("WhatsApp was unlinked (from the phone, or the session expired). Type /wa-link to link again.");
          return;
        }
        if (code === DisconnectReason.restartRequired) {
          void connect(true); // normal right after scanning the QR
          return;
        }
        if (!linked && qrShown > 0) {
          core.notice("WhatsApp QR codes expired without a scan. Type /wa-link to try again.");
          return;
        }
        const delay = Math.min(60_000, 2_000 * 2 ** retry++);
        core.notice(`WhatsApp disconnected; reconnecting in ${Math.round(delay / 1000)}s.`);
        setTimeout(() => void connect(false), delay);
      }
    });

    s.ev.on("messages.upsert", ({ messages, type }) => {
      for (const m of messages) void handle(m, type).catch((e) => core.notice(`WhatsApp message error: ${(e as Error).message}`));
    });
  };

  // Typing indicator in bot mode (meaningless in your own self-chat).
  const typing = new Map<number, NodeJS.Timeout>();
  core.on("event", (e: AgentEvent) => {
    if (wa.mode !== "bot" || e.kind === "notice" || e.source !== "whatsapp" || !e.meta.jid) return;
    const jid = e.meta.jid;
    if (e.kind === "start") {
      const ping = () => sock?.sendPresenceUpdate("composing", jid).catch(() => {});
      ping();
      typing.set(e.jobId, setInterval(ping, 8_000));
    } else if (e.kind === "done") {
      clearInterval(typing.get(e.jobId));
      typing.delete(e.jobId);
      void sock?.sendPresenceUpdate("paused", jid).catch(() => {});
    }
  });

  // Agent replies to WhatsApp jobs.
  core.on("event", (e: AgentEvent) => {
    if (e.kind === "done" && e.source === "whatsapp" && e.meta.jid) void send(e.meta.jid, e.text);
  });

  // Terminal-only controls.
  core.on("control:wa-link", (reply: Reply) => {
    if (sock?.user) return void reply(`WhatsApp is already linked (${jidNormalizedUser(sock.user.id)}). Use /wa-unlink first to link another.`);
    void reply("Starting WhatsApp linking; a QR code will appear here.");
    void connect(true);
  });
  core.on("control:wa-unlink", async (reply: Reply) => {
    const s = sock;
    sock = null;
    try {
      await s?.logout();
    } catch {
      /* already gone */
    }
    fs.rmSync(PATHS.whatsappAuth, { recursive: true, force: true });
    void reply("WhatsApp unlinked from this PC. Type /wa-link to link again.");
  });
  if (wa.mode === "bot") {
    core.on("control:pair", (reply: Reply) => {
      const me = sock?.user ? jidNormalizedUser(sock.user.id) : "the bot number";
      void reply(`WhatsApp pairing: send "/pair ${pairing.open()}" to ${me} within 10 minutes.`);
    });
    core.on("control:unpair", (reply: Reply) => {
      wa.allowedJids = [];
      core.persistConfig();
      void reply("Removed all paired WhatsApp accounts.");
    });
  }

  void connect(true).catch((e) => core.notice(`WhatsApp failed to start: ${(e as Error).message}`));

  return {
    stop: () => {
      stopped = true;
      sock?.end(undefined);
    },
  };
}
