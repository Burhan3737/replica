import { AgentCore } from "./agent.ts";
import { HOME_DIR, configExists, loadConfig, loadEnvFile } from "./config.ts";
import { ensureHome } from "./memory.ts";
import { runSetup } from "./setup.ts";
import { startTerminal } from "./channels/terminal.ts";
import { startTelegram } from "./channels/telegram.ts";
import { startWeb } from "./channels/web.ts";
import { startWhatsApp } from "./channels/whatsapp.ts";

process.title = "Replica";
process.stdout.write("\x1b]0;Replica\x07"); // window title

loadEnvFile();
const wantSetup = process.argv.includes("--setup") || !configExists();
const cfg = wantSetup ? await runSetup(configExists() ? loadConfig() : undefined) : loadConfig();
ensureHome();

const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
console.log(`\n${bold(cfg.agentName)} ${dim("is on the line.")}`);
console.log(dim(`  root     ${cfg.rootDir}`));
console.log(dim(`  home     ${HOME_DIR}`));
console.log(dim(`  blocked  ${cfg.blockedPaths.length} folder(s)  (/blocked to list)`));
console.log(dim(`  auth     ${process.env.ANTHROPIC_API_KEY ? "API key" : "Claude Code login on this PC"}`));
console.log(dim(`  Type a message to chat here, /help for commands, /quit to exit.\n`));

const core = new AgentCore(cfg);
const terminal = startTerminal(core);
startWeb(core, terminal.print);
startTelegram(core);
startWhatsApp(core, terminal.print);

process.on("unhandledRejection", (e) => core.notice(`Unexpected error: ${(e as Error)?.message ?? e}`));
