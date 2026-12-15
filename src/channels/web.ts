import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import qrcode from "qrcode-terminal";
import { PATHS, PROJECT_DIR } from "../config.ts";
import type { AgentCore, AgentEvent, Reply } from "../agent.ts";
import { today } from "../memory.ts";

const COOKIE = "replica_session";
const SESSION_DAYS = 90;
const LINK_MINUTES = 15;
const PUBLIC_DIR = path.join(PROJECT_DIR, "public");
const STATIC: Record<string, string> = {
  "/": "index.html",
  "/index.html": "index.html",
  "/manifest.webmanifest": "manifest.webmanifest",
  "/icon.svg": "icon.svg",
};
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
};
const SOURCES = new Set(["terminal", "telegram", "whatsapp", "web"]);

type ClientEvent =
  | { kind: "user"; source: string; text: string; ts: number }
  | { kind: "start"; ts: number }
  | { kind: "tool"; name: string; summary: string; ts: number }
  | { kind: "denied"; reason: string; ts: number }
  | { kind: "done"; source: string; text: string; costUsd?: number; error?: string; ts: number }
  | { kind: "notice"; text: string; ts: number }
  | { kind: "reply"; text: string; ts: number };

const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

function safeEqual(a: string, b: string): boolean {
  return crypto.timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
}

function readCookie(req: http.IncomingMessage, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) {
      try {
        return decodeURIComponent(v.join("="));
      } catch {
        return undefined;
      }
    }
  }
}

export function lanAddresses(): { name: string; address: string }[] {
  const out: { name: string; address: string }[] = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs ?? []) if (a.family === "IPv4" && !a.internal) out.push({ name, address: a.address });
  }
  // Prefer typical home-LAN addresses first, then Tailscale (100.x), then the rest.
  const rank = (ip: string) => (ip.startsWith("192.168.") ? 0 : ip.startsWith("10.") ? 1 : ip.startsWith("100.") ? 2 : 3);
  return out.sort((x, y) => rank(x.address) - rank(y.address));
}

/** Today's conversation from the log, so the phone sees history after a restart. */
function loadTodayHistory(): ClientEvent[] {
  try {
    const lines = fs.readFileSync(path.join(PATHS.logsDir, `${today()}.jsonl`), "utf8").trim().split("\n");
    return lines.slice(-100).flatMap((l): ClientEvent[] => {
      try {
        const e = JSON.parse(l);
        const ts = Date.parse(e.ts);
        if (typeof e.text !== "string" || !SOURCES.has(e.source) || Number.isNaN(ts)) return [];
        const costUsd = typeof e.costUsd === "number" ? e.costUsd : undefined;
        if (e.role === "user") return [{ kind: "user", source: e.source, text: e.text, ts }];
        if (e.role === "agent") return [{ kind: "done", source: e.source, text: e.text, costUsd, ts }];
      } catch {
        /* skip bad line */
      }
      return [];
    });
  } catch {
    return [];
  }
}

/** Web sessions, persisted as hashes only (a leaked file doesn't leak usable cookies). */
class Sessions {
  private map = new Map<string, number>(); // sha256(sessionId) -> expiry ms
  constructor() {
    try {
      const saved = JSON.parse(fs.readFileSync(PATHS.sessions, "utf8")) as Record<string, number>;
      for (const [h, exp] of Object.entries(saved)) if (exp > Date.now()) this.map.set(h, exp);
    } catch {
      /* none yet */
    }
  }
  private save() {
    fs.writeFileSync(PATHS.sessions, JSON.stringify(Object.fromEntries(this.map)));
  }
  create(): string {
    const id = crypto.randomBytes(32).toString("base64url");
    this.map.set(sha256(id), Date.now() + SESSION_DAYS * 86_400_000);
    this.save();
    return id;
  }
  valid(id: string | undefined): boolean {
    if (!id) return false;
    const exp = this.map.get(sha256(id));
    return exp !== undefined && exp > Date.now();
  }
  clear(): number {
    const n = this.map.size;
    this.map.clear();
    this.save();
    return n;
  }
}

/**
 * Replica's own mobile web app. Open it on the phone (same Wi-Fi, or via Tailscale).
 * Login: a single-use link (QR code, valid 15 min) or pasting the access token; either gives the
 * phone its own revocable session cookie. The access token itself is never stored in a cookie.
 */
export function startWeb(core: AgentCore, print: (line: string) => void): http.Server | null {
  const web = core.cfg.web;
  if (!web.enabled) return null;

  const history: ClientEvent[] = loadTodayHistory();
  const clients = new Set<http.ServerResponse>();
  const failures = new Map<string, { n: number; since: number }>();
  const sessions = new Sessions();
  const loginCodes = new Map<string, number>(); // one-time code -> expiry

  const broadcast = (e: ClientEvent) => {
    if (e.kind !== "start") {
      history.push(e);
      if (history.length > 300) history.splice(0, history.length - 300);
    }
    const data = `data: ${JSON.stringify(e)}\n\n`;
    for (const res of clients) res.write(data);
  };

  core.on("event", (e: AgentEvent) => {
    const ts = Date.now();
    switch (e.kind) {
      case "user": return broadcast({ kind: "user", source: e.source, text: e.text, ts });
      case "start": return broadcast({ kind: "start", ts });
      case "tool": return broadcast({ kind: "tool", name: e.name, summary: e.summary, ts });
      case "denied": return broadcast({ kind: "denied", reason: e.reason, ts });
      case "done": return broadcast({ kind: "done", source: e.source, text: e.text, costUsd: e.costUsd, error: e.error, ts });
      case "notice": return broadcast({ kind: "notice", text: e.text, ts });
    }
  });

  const addresses = () => (web.host === "0.0.0.0" ? lanAddresses() : [{ name: "configured", address: web.host }]);

  /** Print fresh single-use login links (and a QR code) for the phone. */
  const loginInstructions = (done: (text: string) => void) => {
    const code = crypto.randomBytes(18).toString("base64url");
    loginCodes.set(code, Date.now() + LINK_MINUTES * 60_000);
    const addrs = addresses();
    const lines = [`Phone login link (single use, valid ${LINK_MINUTES} min):`];
    for (const a of addrs) {
      const tag = a.address.startsWith("100.") ? " (Tailscale)" : "";
      lines.push(`  http://${a.address}:${web.port}/login?c=${code}   ${a.name}${tag}`);
    }
    if (!addrs.length) lines.push(`  http://localhost:${web.port}/login?c=${code}`);
    lines.push(`Or open the page and paste the access token: ${web.token}`);
    const first = addrs[0] ? `http://${addrs[0].address}:${web.port}/login?c=${code}` : null;
    if (!first) return done(lines.join("\n"));
    qrcode.generate(first, { small: true }, (qr) => done(lines.join("\n") + "\nScan with your phone:\n" + qr));
  };

  core.on("control:link", (reply: Reply) => loginInstructions((t) => void reply(t)));
  core.on("control:logout-all", (reply: Reply) => {
    const n = sessions.clear();
    for (const res of clients) res.end();
    clients.clear();
    void reply(`Logged out ${n} web session(s). Use /link to log a phone in again.`);
  });

  const authed = (req: http.IncomingMessage) => sessions.valid(readCookie(req, COOKIE));

  const tooManyFailures = (ip: string) => {
    const f = failures.get(ip);
    if (!f) return false;
    if (Date.now() - f.since > 10 * 60_000) {
      failures.delete(ip);
      return false;
    }
    return f.n >= 10;
  };
  const recordFailure = (ip: string) => {
    const f = failures.get(ip) ?? { n: 0, since: Date.now() };
    f.n++;
    failures.set(ip, f);
    if (f.n === 10) core.notice(`Web app: too many failed logins from ${ip}; locked for 10 minutes.`);
  };

  const startSession = (res: http.ServerResponse) => {
    const id = sessions.create();
    res.setHeader("Set-Cookie", `${COOKIE}=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_DAYS * 86_400}`);
  };

  const json = (res: http.ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
  };

  const readBody = (req: http.IncomingMessage) =>
    new Promise<string>((resolve, reject) => {
      let size = 0;
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => {
        size += c.length;
        if (size > 64 * 1024) {
          reject(new Error("too large"));
          req.destroy();
        } else chunks.push(c);
      });
      req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      req.on("error", reject);
    });

  const server = http.createServer(async (req, res) => {
    const ip = req.socket.remoteAddress ?? "?";
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Referrer-Policy", "no-referrer");

      // Single-use login link from the PC terminal / QR code.
      if (url.pathname === "/login" && req.method === "GET") {
        if (tooManyFailures(ip)) return json(res, 429, { error: "Too many attempts" });
        const code = url.searchParams.get("c") ?? "";
        const exp = loginCodes.get(code);
        if (exp !== undefined && exp > Date.now()) {
          loginCodes.delete(code);
          startSession(res);
          core.notice(`Web app: a phone logged in from ${ip}.`);
          res.writeHead(302, { Location: "/" });
          return res.end();
        }
        recordFailure(ip);
        res.writeHead(302, { Location: "/?login=failed" });
        return res.end();
      }

      if (req.method === "GET" && STATIC[url.pathname]) {
        const file = path.join(PUBLIC_DIR, STATIC[url.pathname]);
        res.writeHead(200, { "Content-Type": MIME[path.extname(file)] ?? "text/plain", "Cache-Control": "no-cache" });
        return res.end(fs.readFileSync(file));
      }

      if (url.pathname.startsWith("/api/")) {
        // CSRF: reject cross-origin writes (cookie is also SameSite=Strict).
        if (req.method === "POST") {
          const origin = req.headers.origin;
          let sameOrigin = true;
          try {
            if (origin) sameOrigin = new URL(origin).host === req.headers.host;
          } catch {
            sameOrigin = false;
          }
          if (!sameOrigin) return json(res, 403, { error: "Bad origin" });
        }

        if (url.pathname === "/api/login" && req.method === "POST") {
          if (tooManyFailures(ip)) return json(res, 429, { error: "Too many attempts. Try again in 10 minutes." });
          const { token } = JSON.parse((await readBody(req)) || "{}");
          if (typeof token === "string" && safeEqual(token.trim(), web.token)) {
            startSession(res);
            core.notice(`Web app: a phone logged in from ${ip}.`);
            return json(res, 200, { ok: true });
          }
          recordFailure(ip);
          return json(res, 401, { error: "Wrong token" });
        }

        if (!authed(req)) return json(res, 401, { error: "Not logged in" });

        if (url.pathname === "/api/me") {
          return json(res, 200, { name: core.cfg.agentName, busy: core.busy, blocked: core.cfg.blockedPaths });
        }

        if (url.pathname === "/api/events" && req.method === "GET") {
          res.writeHead(200, {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-store",
            Connection: "keep-alive",
            "X-Accel-Buffering": "no",
          });
          res.write(`event: history\ndata: ${JSON.stringify({ events: history, busy: core.busy })}\n\n`);
          clients.add(res);
          const hb = setInterval(() => res.write(": ping\n\n"), 25_000);
          req.on("close", () => {
            clearInterval(hb);
            clients.delete(res);
          });
          return;
        }

        if (url.pathname === "/api/send" && req.method === "POST") {
          const { text } = JSON.parse((await readBody(req)) || "{}");
          if (typeof text !== "string" || !text.trim()) return json(res, 400, { error: "Empty message" });
          void core.handleInput(text, "web", {}, (reply) => broadcast({ kind: "reply", text: reply, ts: Date.now() }));
          return json(res, 200, { ok: true });
        }
      }

      json(res, 404, { error: "Not found" });
    } catch (e) {
      if (!res.headersSent) json(res, 400, { error: "Bad request" });
      else res.end();
    }
  });

  server.on("error", (e: NodeJS.ErrnoException) => {
    core.notice(
      e.code === "EADDRINUSE"
        ? `Web app: port ${web.port} is already in use. Change it with npm run setup.`
        : `Web app error: ${e.message}`,
    );
  });

  server.listen(web.port, web.host, () => {
    print(`Web app listening on ${web.host}:${web.port}.`);
    loginInstructions(print);
  });

  return server;
}
