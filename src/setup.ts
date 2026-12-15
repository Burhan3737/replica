import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline/promises";
import { HOME_DIR, PATHS, PROJECT_DIR, defaultConfig, newToken, saveConfig, type ReplicaConfig } from "./config.ts";
import { lanAddresses } from "./channels/web.ts";

const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;

/** Common places holding credentials/keys/browser data. Only existing ones are offered. */
function sensitiveLocations(): string[] {
  const home = os.homedir();
  const appData = process.env.APPDATA ?? path.join(home, "AppData", "Roaming");
  const local = process.env.LOCALAPPDATA ?? path.join(home, "AppData", "Local");
  const candidates = [
    path.join(home, ".ssh"),
    path.join(home, ".aws"),
    path.join(home, ".azure"),
    path.join(home, ".gnupg"),
    path.join(home, ".docker"),
    path.join(home, ".claude"),
    path.join(home, ".git-credentials"),
    path.join(appData, "GitHub CLI"),
    path.join(appData, "Microsoft", "Credentials"),
    path.join(appData, "Microsoft", "Protect"),
    path.join(local, "Microsoft", "Credentials"),
    path.join(local, "Google", "Chrome", "User Data"),
    path.join(local, "Microsoft", "Edge", "User Data"),
    path.join(local, "BraveSoftware", "Brave-Browser", "User Data"),
    path.join(appData, "Mozilla", "Firefox", "Profiles"),
    path.join(appData, "Bitwarden"),
    path.join(local, "1Password"),
    path.join(appData, "KeePass"),
  ];
  return candidates.filter((p) => fs.existsSync(p));
}

function readEnvKey(): string | undefined {
  try {
    return fs.readFileSync(PATHS.env, "utf8").match(/^ANTHROPIC_API_KEY=(.+)$/m)?.[1]?.trim();
  } catch {
    return undefined;
  }
}

async function checkTelegramToken(token: string): Promise<string | null> {
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/getMe`);
    const j = (await r.json()) as { ok: boolean; result?: { username: string } };
    return j.ok ? j.result!.username : null;
  } catch {
    return null;
  }
}

export async function runSetup(existing?: ReplicaConfig): Promise<ReplicaConfig> {
  const cfg: ReplicaConfig = existing ? structuredClone(existing) : defaultConfig();
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = async (q: string, def = ""): Promise<string> => {
    const a = (await rl.question(`${q}${def ? dim(` [${def}]`) : ""}: `)).trim();
    return a || def;
  };
  const yes = async (q: string, def: boolean): Promise<boolean> => {
    const a = (await rl.question(`${q} ${dim(def ? "[Y/n]" : "[y/N]")}: `)).trim().toLowerCase();
    return a ? a.startsWith("y") : def;
  };

  try {
    console.log(`\n${bold("Replica setup")}  ${dim(existing ? "(editing existing settings)" : "(first run)")}`);
    console.log(dim(`Settings are saved in ${PATHS.config}\n`));

    // 1. Identity and root
    cfg.agentName = await ask("Agent name", cfg.agentName);
    for (;;) {
      const root = path.resolve(await ask("Folder the agent starts in (its root on this PC)", cfg.rootDir));
      const inInstall = (root + path.sep).toLowerCase().startsWith(PROJECT_DIR.toLowerCase() + path.sep);
      if (inInstall) {
        console.log(yellow(`  That's inside Replica's own folder, which the agent is not allowed to touch. Pick another.`));
        continue;
      }
      if (fs.existsSync(root)) {
        cfg.rootDir = root;
        break;
      }
      console.log(yellow(`  ${root} does not exist.`));
    }

    // 2. Blocked folders
    console.log(`\n${bold("Blocked folders")}`);
    console.log("The agent will never read, write, list, search or run anything inside these.");
    if (cfg.blockedPaths.length) {
      console.log("Currently blocked:\n" + cfg.blockedPaths.map((p) => `  ${p}`).join("\n"));
      if (!(await yes("Keep these?", true))) cfg.blockedPaths = [];
    }
    const suggested = sensitiveLocations().filter(
      (p) => !cfg.blockedPaths.some((b) => b.toLowerCase() === p.toLowerCase()),
    );
    if (suggested.length) {
      console.log(`\nFound ${suggested.length} locations holding keys, passwords or browser data:`);
      console.log(suggested.map((p) => `  ${p}`).join("\n"));
      if (await yes("Block these? (recommended)", true)) cfg.blockedPaths.push(...suggested);
    }
    console.log(`\nAdd your own folders to block, one per line. ${dim("Press Enter on an empty line to finish.")}`);
    for (;;) {
      const line = (await rl.question("  block: ")).trim().replace(/^"(.*)"$/, "$1");
      if (!line) break;
      const abs = path.resolve(line);
      if (!fs.existsSync(abs)) console.log(yellow(`  ${abs} doesn't exist yet; blocking it anyway.`));
      if (cfg.rootDir.toLowerCase() === abs.toLowerCase() || cfg.rootDir.toLowerCase().startsWith(abs.toLowerCase() + path.sep)) {
        console.log(yellow("  Note: that contains the agent's root folder, so the agent won't be able to work there."));
      }
      if (HOME_DIR.toLowerCase().startsWith(abs.toLowerCase() + path.sep)) {
        console.log(yellow("  Note: that contains the agent's home folder, so it won't be able to keep its memory."));
      }
      cfg.blockedPaths.push(abs);
    }
    console.log(dim(`  ${cfg.blockedPaths.length} folder(s) blocked. Change later with /block, /unblock or npm run setup.`));

    // 3. Telegram
    console.log(`\n${bold("Telegram")} ${dim("(chat from your phone, works anywhere)")}`);
    if (await yes("Connect a Telegram bot?", cfg.telegram.enabled)) {
      if (!cfg.telegram.token) {
        console.log(dim("  In Telegram, open @BotFather, send /newbot, follow the steps, and copy the token."));
      }
      for (;;) {
        const token = await ask("  Bot token", cfg.telegram.token ?? "");
        if (!token) {
          cfg.telegram.enabled = false;
          break;
        }
        const username = await checkTelegramToken(token);
        if (username) {
          console.log(`  Connected to @${username}. On first start you'll get a pairing code to send it.`);
          if (token !== cfg.telegram.token) cfg.telegram.allowedUserIds = [];
          cfg.telegram = { ...cfg.telegram, enabled: true, token };
          break;
        }
        console.log(yellow("  Telegram rejected that token (or is unreachable). Paste it again, or leave empty to skip."));
      }
    } else {
      cfg.telegram.enabled = false;
    }

    // 3b. WhatsApp
    console.log(`\n${bold("WhatsApp")} ${dim("(unofficial: Replica links as a device, like WhatsApp Web)")}`);
    console.log(yellow("  Heads-up: this is not an official WhatsApp API. It's against WhatsApp's terms and the"));
    console.log(yellow("  linked number can be banned. A spare number is safest; low, personal use is lower risk."));
    if (await yes("Connect WhatsApp?", cfg.whatsapp.enabled)) {
      console.log("  How should it work?");
      console.log("    1) Link my own WhatsApp; I talk to it in \"Message yourself\"  (simplest; risk on your main number)");
      console.log("    2) Link a separate number; I message that number from my phone  (safer; needs a spare number)");
      const mode = await ask("  Choose", cfg.whatsapp.mode === "bot" ? "2" : "1");
      const newMode = mode === "2" ? "bot" : "self";
      if (newMode !== cfg.whatsapp.mode) cfg.whatsapp.allowedJids = [];
      cfg.whatsapp = { ...cfg.whatsapp, enabled: true, mode: newMode };
      console.log(dim("  On start, a QR code appears in the terminal: scan it in WhatsApp > Linked devices."));
      if (newMode === "bot") console.log(dim("  Then send the /pair code shown in the terminal to the bot number from your phone."));
    } else {
      cfg.whatsapp.enabled = false;
    }

    // 4. Web app
    console.log(`\n${bold("Replica web app")} ${dim("(open in your phone's browser; same Wi-Fi, or anywhere via Tailscale)")}`);
    cfg.web.enabled = await yes("Enable the web app?", cfg.web.enabled);
    if (cfg.web.enabled) {
      cfg.web.port = Number(await ask("  Port", String(cfg.web.port))) || 7777;
      const tailscale = lanAddresses().find((a) => a.address.startsWith("100."));
      console.log("  Who can reach it?");
      console.log("    1) Devices on my Wi-Fi/LAN (simplest; traffic is not encrypted)");
      console.log(`    2) Only over Tailscale ${tailscale ? `(${tailscale.address}; encrypted, works anywhere)` : dim("(Tailscale not detected)")}`);
      console.log("    3) Only this PC");
      const current = cfg.web.host === "0.0.0.0" ? "1" : cfg.web.host === "127.0.0.1" ? "3" : "2";
      const choice = await ask("  Choose", current);
      if (choice === "2" && tailscale) cfg.web.host = tailscale.address;
      else if (choice === "2") console.log(yellow("  Tailscale isn't running; keeping the previous setting."));
      else cfg.web.host = choice === "3" ? "127.0.0.1" : "0.0.0.0";
      if (existing && (await yes("  Create a new access token? (phones already logged in stay logged in; /logout-all ends those)", false))) cfg.web.token = newToken();
    }

    // 5. Model and auth
    console.log(`\n${bold("Claude")}`);
    cfg.model = await ask("Model id (Enter for the SDK default)", cfg.model ?? "");
    const currentKey = readEnvKey();
    console.log(dim("  Anthropic's documented way to authenticate the Agent SDK is an API key (console.anthropic.com)."));
    const key = await ask(
      currentKey ? "Anthropic API key (Enter to keep the current one)" : "Anthropic API key (Enter to use this PC's Claude Code login)",
    );
    if (key) {
      fs.mkdirSync(HOME_DIR, { recursive: true });
      fs.writeFileSync(PATHS.env, `ANTHROPIC_API_KEY=${key}\n`);
      process.env.ANTHROPIC_API_KEY = key;
    }

    saveConfig(cfg);
    console.log(`\n${bold("Saved.")} ${dim(PATHS.config)}\n`);
    return cfg;
  } finally {
    rl.close();
  }
}
