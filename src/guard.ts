import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * PathGuard decides whether a tool call touches a blocked folder.
 *
 * It runs as a PreToolUse hook, which the Agent SDK evaluates before every tool call
 * (including subagents' calls) and whose "deny" wins over every permission mode.
 *
 * Coverage:
 *  - File tools (Read/Write/Edit/NotebookEdit): the target path is resolved and checked, in
 *    both its literal form and its real form (8.3 short names, junctions and symlinks expanded),
 *    after removing Windows aliases (\\localhost\C$, \\?\, NTFS ::$streams, trailing dots).
 *  - Search tools (Glob/Grep): denied if the search root is inside a blocked folder OR
 *    would recurse into one (so "search all of C:\" is refused; search narrower).
 *  - Shell tools and unknown/MCP tools: every string argument is scanned for blocked paths in
 *    any common spelling (C:\x, c:/x, /c/x, ~, %VAR%, $env:VAR, ${env:VAR}, $HOME), and relative
 *    tokens are resolved against every directory the shell has been seen to `cd` into.
 *
 * Exempt folders (the agent's own home) carve an allowed hole inside a blocked one (the Replica
 * install). The most specific matching entry wins, so secrets inside the home stay blocked.
 *
 * Limits (best-effort for shells): wildcards (C:\Sec*), paths built at runtime, or scripts that
 * compute paths can slip past string checks. For hard isolation run the agent as a separate
 * Windows user with NTFS deny ACLs.
 */

const IS_WIN = process.platform === "win32";
const P = IS_WIN ? path.win32 : path.posix;

const FILE_PATH_KEYS = new Set(["file_path", "path", "notebook_path", "filePath", "directory", "dir", "cwd"]);
const SEARCH_TOOLS = new Set(["Glob", "Grep", "LS"]);
const SHELL_TOOLS = new Set(["Bash", "PowerShell", "BashOutput"]);
/** Keys whose values are prose/content, not paths — don't scan them (avoids false positives). */
const CONTENT_KEYS = new Set(["content", "new_string", "old_string", "new_source", "description", "prompt", "todos", "plan"]);
const CD_WORDS = new Set(["cd", "chdir", "pushd", "set-location", "sl", "push-location"]);
const MAX_SHELL_CWDS = 30;

function envVar(name: string): string | undefined {
  if (process.env[name] !== undefined) return process.env[name];
  const key = Object.keys(process.env).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? process.env[key] : undefined;
}

/** Expand ~, %VAR%, $env:VAR, ${env:VAR}, $HOME/$home and git-bash /c/ drive prefixes. */
export function expand(s: string): string {
  const home = os.homedir();
  let out = s.replace(/^~(?=$|[\\/])/, home);
  out = out.replace(/(^|[\s"'=(`:])~(?=[\\/])/g, `$1${home}`);
  out = out.replace(/%([A-Za-z_][A-Za-z0-9_()]*)%/g, (m, v) => envVar(v) ?? m);
  out = out.replace(/\$\{?env:([A-Za-z_][A-Za-z0-9_]*)\}?/gi, (m, v) => envVar(v) ?? m);
  out = out.replace(/\$\{?(home|userprofile)\}?(?![A-Za-z0-9_])/gi, home);
  if (IS_WIN) {
    // git-bash / msys / wsl drive styles: /c/Users -> C:/Users, /mnt/c/Users -> C:/Users
    out = out.replace(/(^|[\s"'=(`:])\/(?:mnt\/)?([a-zA-Z])(?=\/|$|[\s"'`;|&)])/g, "$1$2:");
  }
  return out;
}

function stripQuotes(s: string): string {
  return s.trim().replace(/^(['"`])(.*)\1$/, "$2");
}

/** Remove Windows spellings that name the same file differently. */
function unalias(s: string): string {
  if (!IS_WIN) return s;
  let r = s.replace(/\//g, "\\");
  r = r.replace(/^\\\\[?.]\\UNC\\/i, "\\\\"); //       \\?\UNC\host\share -> \\host\share
  r = r.replace(/^\\\\[?.]\\(?=[a-z]:)/i, ""); //       \\?\C:\  and  \\.\C:\  -> C:\
  r = r.replace(/^\\\\[^\\]+\\([a-z])\$(?=\\|$)/i, "$1:"); // \\host\C$\x -> C:\x (any host, conservatively)
  const segs = r.split("\\");
  return segs
    .map((seg, i) => {
      if (seg === "." || seg === ".." || seg === "") return seg;
      if (i === 0 && /^[a-z]:$/i.test(seg)) return seg;
      // NTFS alternate streams ("x::$INDEX_ALLOCATION", "x:$DATA"), then trailing dots/spaces.
      return seg.replace(/:.*$/, "").replace(/[. ]+$/, "") || seg;
    })
    .join("\\");
}

function canon(p: string): string {
  let r = p;
  if (IS_WIN) r = r.replace(/\//g, "\\");
  if (r.length > 1 && /[\\/]$/.test(r) && !/^[a-zA-Z]:[\\/]$/.test(r)) r = r.slice(0, -1);
  return IS_WIN ? r.toLowerCase() : r;
}

/** Resolve a user/agent supplied path to a canonical absolute form (literal, not following links). */
export function normalizePath(p: string, cwd: string): string {
  return canon(P.resolve(cwd, unalias(expand(stripQuotes(p)))));
}

/** Real path of the longest existing prefix (expands 8.3 names, junctions, symlinks) + the rest. */
function realForm(abs: string): string {
  let cur = abs;
  const rest: string[] = [];
  for (let i = 0; i < 64; i++) {
    try {
      const real = fs.realpathSync.native(cur);
      return canon(rest.length ? P.join(real, ...rest.reverse()) : real);
    } catch {
      const parent = P.dirname(cur);
      if (parent === cur) break;
      rest.push(P.basename(cur));
      cur = parent;
    }
  }
  return abs;
}

function forms(p: string, cwd: string): string[] {
  const lit = normalizePath(p, cwd);
  const real = realForm(lit);
  return real === lit ? [lit] : [lit, real];
}

function isInside(target: string, dir: string): boolean {
  if (target === dir) return true;
  const withSep = dir.endsWith(P.sep) ? dir : dir + P.sep;
  return target.startsWith(withSep);
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Path portion of a glob pattern before the first wildcard. */
function globBase(pattern: string): string | null {
  const idx = pattern.search(/[*?[{]/);
  const fixed = idx === -1 ? pattern : pattern.slice(0, idx);
  const lastSep = Math.max(fixed.lastIndexOf("/"), fixed.lastIndexOf("\\"));
  if (lastSep < 0) return null;
  return fixed.slice(0, lastSep + 1) || null;
}

/** Split a command line into candidate path tokens. */
function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[\s;|&<>(),=]+/)) {
    const t = stripQuotes(raw);
    if (!t) continue;
    // PowerShell "-Path:Secret\a.txt" -> also check "Secret\a.txt"
    const m = t.match(/^-[A-Za-z]+:(.+)$/);
    if (m) out.push(stripQuotes(m[1]));
    out.push(t);
  }
  return out;
}

const isFlag = (t: string) => t.startsWith("-") || (IS_WIN && /^\/[a-z?]$/i.test(t));

interface Entry {
  label: string;
  kind: "block" | "exempt";
  forms: string[];
  res: RegExp[];
}

export interface GuardOptions {
  blocked: string[];
  /** Files/folders that must never be touched (the agent's own secrets, Replica's code). */
  protectedPaths?: string[];
  /** Folders inside a protected path that are allowed anyway (the agent's own home). */
  exempt?: string[];
}

export class PathGuard {
  private entries: Entry[] = [];
  /** Directories the shell has `cd`-ed into during this process (relative paths resolve against them). */
  private shellCwds: string[] = [];

  constructor(opts: GuardOptions) {
    this.configure(opts);
  }

  configure(opts: GuardOptions): void {
    const root = P.parse(process.cwd()).root;
    const make = (raw: string, kind: Entry["kind"], label: string): Entry => {
      const f = forms(raw, root);
      // Match a path when followed by a separator, quote, shell punctuation, wildcard, dot, space or end;
      // the full path at a match is then re-checked precisely (so "Secret.txt" isn't "Secret").
      const res = f.map((x) => new RegExp(escapeRe(x) + `(?=$|[\\\\/\\s"'\`;|&)<>*?,\\].:])`, IS_WIN ? "gi" : "g"));
      return { label, kind, forms: f, res };
    };
    this.entries = [
      ...opts.blocked.map((p) => make(p, "block", p)),
      ...(opts.protectedPaths ?? []).map((p) => make(p, "block", `${p} (protected Replica file)`)),
      ...(opts.exempt ?? []).map((p) => make(p, "exempt", p)),
    ];
  }

  private get hasBlocks(): boolean {
    return this.entries.some((e) => e.kind === "block");
  }

  /** Most specific entry containing any form of the path decides. */
  private decide(pathForms: string[]): string | null {
    let best: { len: number; e: Entry } | null = null;
    for (const f of pathForms) {
      for (const e of this.entries) {
        for (const ef of e.forms) {
          if (isInside(f, ef) && (!best || ef.length > best.len || (ef.length === best.len && e.kind === "block"))) {
            best = { len: ef.length, e };
          }
        }
      }
    }
    return best && best.e.kind === "block" ? best.e.label : null;
  }

  /** Returns the blocked entry containing p, if any. */
  blockedBy(p: string, cwd: string): string | null {
    return this.decide(forms(p, cwd));
  }

  /** Returns a blocked entry that lies inside directory p (searching p would recurse into it). */
  private coversBlocked(p: string, cwd: string): string | null {
    const pf = forms(p, cwd);
    for (const e of this.entries) {
      if (e.kind !== "block") continue;
      if (e.forms.some((ef) => pf.some((f) => isInside(ef, f)))) return e.label;
    }
    return null;
  }

  /** Scan free text (a shell command, an MCP argument) for blocked paths. */
  private scanText(text: string, cwd: string, isShell: boolean): string | null {
    let hay = expand(text);
    if (IS_WIN) {
      hay = hay
        .replace(/\\\\[^\\\s"']+\\([a-z])\$(?=\\|\/|$)/gi, "$1:") // \\host\C$ -> C:
        .replace(/::?\$[A-Za-z_]+/g, "") //                         ::$INDEX_ALLOCATION, :$DATA
        .replace(/\//g, "\\")
        .replace(/\\{2,}/g, "\\");
    }
    for (const e of this.entries) {
      if (e.kind !== "block") continue;
      for (const re of e.res) {
        re.lastIndex = 0;
        for (const m of hay.matchAll(re)) {
          const full = hay.slice(m.index).match(/^[^\s"'`;|&<>,]+/)?.[0] ?? m[0];
          const hit = this.blockedBy(full, cwd);
          if (hit) return hit;
        }
      }
    }

    // Resolve relative tokens against every known cwd, following `cd X` / `Set-Location -Path X`.
    const tokens = tokenize(text);
    const cwds = [cwd, ...this.shellCwds.filter((c) => c !== cwd)];
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (CD_WORDS.has(t.toLowerCase())) {
        let j = i + 1;
        while (j < tokens.length - 1 && isFlag(tokens[j])) j++;
        if (tokens[j] && !isFlag(tokens[j])) {
          for (const base of [...cwds]) {
            const target = P.resolve(base, unalias(expand(tokens[j])));
            if (!cwds.includes(target)) cwds.push(target);
          }
        }
        continue;
      }
      if (isFlag(t) || /^[a-z][a-z0-9+.-]*:\/\//i.test(t)) continue;
      for (const base of cwds) {
        const hit = this.blockedBy(t, base);
        if (hit) return hit;
      }
    }
    if (isShell) {
      for (const c of cwds.slice(1)) if (!this.shellCwds.includes(c)) this.shellCwds.push(c);
      if (this.shellCwds.length > MAX_SHELL_CWDS) this.shellCwds.splice(0, this.shellCwds.length - MAX_SHELL_CWDS);
    }
    return null;
  }

  /**
   * Check one tool call. Returns null if allowed, or a human-readable reason if denied.
   */
  check(toolName: string, input: unknown, cwd: string): string | null {
    if (!this.hasBlocks) return null;
    const deny = (what: string) =>
      `Blocked by Replica folder guard: ${what}. The owner has made this location off-limits. Do not try to access it another way.`;

    const shell = SHELL_TOOLS.has(toolName);
    if (shell) {
      const hit = this.blockedBy(cwd, cwd);
      if (hit) return deny(`current directory is inside ${hit}`);
    }

    // 1) Explicit path arguments.
    const obj = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v !== "string" || !FILE_PATH_KEYS.has(k)) continue;
      const hit = this.blockedBy(v, cwd);
      if (hit) return deny(`${toolName} targets ${hit}`);
    }

    // 2) Search tools must not run inside, or recurse into, a blocked folder.
    if (SEARCH_TOOLS.has(toolName)) {
      const root = typeof obj.path === "string" && obj.path ? obj.path : cwd;
      const covered = this.coversBlocked(root, cwd);
      if (covered) {
        return deny(
          `${toolName} on ${root} would search inside the blocked folder ${covered}. Search a narrower folder that does not contain it`,
        );
      }
      if (typeof obj.pattern === "string") {
        const base = globBase(obj.pattern);
        if (base) {
          const hit = this.blockedBy(base, cwd) ?? this.coversBlocked(base, cwd);
          if (hit) return deny(`${toolName} pattern reaches ${hit}`);
        }
      }
    }

    // 3) Scan every remaining string argument (shell commands, MCP tool args, nested values).
    const strings: string[] = [];
    const walk = (v: unknown, key: string, depth: number) => {
      if (depth > 6) return;
      if (typeof v === "string") {
        if (!CONTENT_KEYS.has(key)) strings.push(v);
      } else if (Array.isArray(v)) {
        v.forEach((x) => walk(x, key, depth + 1));
      } else if (v && typeof v === "object") {
        for (const [k, x] of Object.entries(v)) walk(x, k, depth + 1);
      }
    };
    walk(obj, "", 0);
    for (const s of strings) {
      const hit = this.scanText(s, cwd, shell);
      if (hit) return deny(`${toolName} references ${hit}`);
    }
    return null;
  }
}
