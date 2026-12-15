import readline from "node:readline";
import type { AgentCore, AgentEvent } from "../agent.ts";

const c = {
  dim: (s: string) => `\x1b[2m${s}\x1b[0m`,
  cyan: (s: string) => `\x1b[36m${s}\x1b[0m`,
  green: (s: string) => `\x1b[32m${s}\x1b[0m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[0m`,
  red: (s: string) => `\x1b[31m${s}\x1b[0m`,
  bold: (s: string) => `\x1b[1m${s}\x1b[0m`,
};

function time(): string {
  return c.dim(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
}

/**
 * Replica's own terminal window: shows everything happening on every channel,
 * and lets you chat with the agent locally.
 */
export function startTerminal(core: AgentCore): { print: (line: string) => void } {
  // Without an interactive console (e.g. started as a background task), just print events.
  const rl = process.stdin.isTTY
    ? readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    : null;
  rl?.setPrompt(c.bold(c.cyan("you › ")));

  const print = (line: string) => {
    if (!rl) {
      process.stdout.write(line + "\n");
      return;
    }
    readline.clearLine(process.stdout, 0);
    readline.cursorTo(process.stdout, 0);
    process.stdout.write(line + "\n");
    rl.prompt(true);
  };

  const name = core.cfg.agentName.toLowerCase();
  core.on("event", (e: AgentEvent) => {
    switch (e.kind) {
      case "user":
        if (e.source !== "terminal") print(`${time()} ${c.cyan(`[${e.source}] you › `)}${e.text}`);
        break;
      case "start":
        print(`${time()} ${c.dim(`… ${name} is working`)}`);
        break;
      case "tool":
        print(`${time()} ${c.dim(`  ⚙ ${e.name}${e.summary ? "  " + e.summary : ""}`)}`);
        break;
      case "denied":
        print(`${time()} ${c.red(`  ⛔ ${e.reason}`)}`);
        break;
      case "done": {
        const cost = e.costUsd !== undefined ? c.dim(`  ($${e.costUsd.toFixed(4)})`) : "";
        const label = e.source === "terminal" ? `${name} › ` : `${name} → ${e.source} › `;
        const color = e.error && e.error !== "aborted" ? c.red : c.green;
        print(`${time()} ${color(c.bold(label))}${e.text}${cost}`);
        break;
      }
      case "notice":
        print(`${time()} ${c.yellow(`• ${e.text}`)}`);
        break;
      // "text" events (intermediate narration) are skipped here; the final answer is shown on "done".
    }
  });

  if (!rl) return { print };

  rl.on("line", (line) => {
    const text = line.trim();
    if (text === "/quit" || text === "/exit") {
      rl.close();
      return;
    }
    if (text) void core.handleInput(text, "terminal", {}, (msg) => print(c.yellow(msg)));
    rl.prompt();
  });
  rl.on("close", () => {
    process.stdout.write("\nBye.\n");
    process.exit(0);
  });

  rl.prompt();
  return { print };
}
