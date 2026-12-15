import { Bot } from "grammy";
import type { AgentCore, AgentEvent, Reply } from "../agent.ts";
import { PairingWindow, splitMessage } from "./text.ts";

export { splitMessage };

/**
 * Telegram channel (long polling: no public URL, no port forwarding).
 * Only paired Telegram user ids may talk to the agent. Pairing is possible only during a
 * 10-minute window opened from the PC terminal (/pair), or automatically on start while nobody
 * is paired; the code is single-use and is cancelled after 5 wrong attempts.
 */
export function startTelegram(core: AgentCore): { stop: () => Promise<void> } | null {
  const tg = core.cfg.telegram;
  if (!tg.enabled || !tg.token) return null;

  const bot = new Bot(tg.token);
  let botName = "your bot";

  const pairing = new PairingWindow();
  const startPairing = () => `Telegram pairing: send "/pair ${pairing.open()}" to ${botName} within 10 minutes.`;
  core.on("control:pair", (reply: Reply) => void reply(startPairing()));
  core.on("control:unpair", (reply: Reply) => {
    tg.allowedUserIds = [];
    core.persistConfig();
    void reply("Removed all paired Telegram accounts.");
  });
  const ignored = new Set<number>();

  const send = async (chatId: number, text: string) => {
    for (const chunk of splitMessage(text || "(empty)")) {
      await bot.api.sendMessage(chatId, chunk).catch((e) => core.notice(`Telegram send failed: ${e.message}`));
    }
  };

  bot.on("message", async (ctx) => {
    const from = ctx.from;
    if (!from || ctx.chat.type !== "private") return;
    const text = ctx.message.text ?? ctx.message.caption ?? "";

    if (!tg.allowedUserIds.includes(from.id)) {
      const who = `${from.first_name ?? ""} (id ${from.id})`;
      const m = text.trim().match(/^\/pair\s+(\d+)$/);
      if (!pairing.active || !m) {
        // Not pairing: stay silent so strangers learn nothing; mention once in the terminal.
        if (!ignored.has(from.id)) core.notice(`Ignored Telegram message from unpaired user ${who}.`);
        ignored.add(from.id);
        return;
      }
      const result = pairing.attempt(m[1]);
      if (result === "ok") {
        tg.allowedUserIds.push(from.id);
        core.persistConfig();
        core.notice(`Telegram paired with ${who}.`);
        await ctx.reply(`Paired. You can now talk to ${core.cfg.agentName}. Send /help for commands.`);
      } else if (result === "closed") {
        core.notice(`Telegram pairing cancelled after too many wrong codes (last from ${who}). Run /pair to try again.`);
      } else {
        await ctx.reply("Wrong code.");
      }
      return;
    }

    if (!ctx.message.text) {
      await ctx.reply("Only text messages are supported for now.");
      return;
    }
    // Don't await the agent run here, so /stop and /status still get through while it works.
    void core.handleInput(ctx.message.text, "telegram", { chatId: ctx.chat.id }, (reply) => send(ctx.chat.id, reply));
  });

  const typing = new Map<number, NodeJS.Timeout>();
  core.on("event", (e: AgentEvent) => {
    if (e.kind === "notice" || e.source !== "telegram" || !e.meta.chatId) return;
    const chatId = e.meta.chatId;
    if (e.kind === "start") {
      const ping = () => bot.api.sendChatAction(chatId, "typing").catch(() => {});
      void ping();
      typing.set(e.jobId, setInterval(ping, 4500));
    } else if (e.kind === "done") {
      clearInterval(typing.get(e.jobId));
      typing.delete(e.jobId);
      void send(chatId, e.text);
    }
  });

  bot.catch((err) => core.notice(`Telegram error: ${err.message}`));

  void bot.api
    .setMyCommands([
      { command: "status", description: "What the agent is doing" },
      { command: "stop", description: "Stop the current task" },
      { command: "new", description: "Start a fresh conversation" },
      { command: "memory", description: "Show the agent's memory" },
      { command: "blocked", description: "List blocked folders" },
      { command: "help", description: "All commands" },
    ])
    .catch(() => {});

  bot
    .start({
      drop_pending_updates: true,
      onStart: (info) => {
        botName = `@${info.username}`;
        core.notice(`Telegram bot ${botName} is online.`);
        if (tg.allowedUserIds.length === 0) core.notice(startPairing());
      },
    })
    .catch((e) => core.notice(`Telegram failed to start: ${e.message}. Check the bot token (npm run setup).`));

  return { stop: () => bot.stop() };
}
