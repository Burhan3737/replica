import crypto from "node:crypto";

/** Split a long reply into chunks that fit a chat message, preferring line breaks, then spaces. */
export function splitMessage(text: string, limit = 4000): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > limit) {
    let cut = rest.lastIndexOf("\n", limit);
    if (cut < limit * 0.5) cut = rest.lastIndexOf(" ", limit);
    if (cut < limit * 0.5) cut = limit;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n/, "");
  }
  if (rest) out.push(rest);
  return out;
}

/**
 * Short pairing window shared by chat channels: an 8-digit single-use code, valid for 10 minutes,
 * closed after 5 wrong attempts. Opened only from the PC terminal (or on first start).
 */
export class PairingWindow {
  private state: { code: string; expires: number; failures: number } | null = null;

  constructor(
    private windowMs = 10 * 60_000,
    private maxFailures = 5,
  ) {}

  open(): string {
    const code = String(crypto.randomInt(10_000_000, 100_000_000));
    this.state = { code, expires: Date.now() + this.windowMs, failures: 0 };
    return code;
  }

  get active(): boolean {
    if (this.state && Date.now() > this.state.expires) this.state = null;
    return this.state !== null;
  }

  /** "ok" pairs; "wrong" counts a failure; "closed" = no window, or it just closed after too many failures. */
  attempt(code: string): "ok" | "wrong" | "closed" {
    if (!this.active || !this.state) return "closed";
    if (code === this.state.code) {
      this.state = null;
      return "ok";
    }
    if (++this.state.failures >= this.maxFailures) {
      this.state = null;
      return "closed";
    }
    return "wrong";
  }
}
