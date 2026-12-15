import { execFileSync } from "node:child_process";

const FORBIDDEN_PATHS = [
  /(^|\/)\.env($|\.(?!example$))/i,
  /(^|\/)agent-home(\/|$)/i,
  /(^|\/)secrets(\/|$)/i,
  /(^|\/)\.agentTempWork(\/|$)/i,
  /(^|\/)\.claude(\/|$)/i,
  /\.(pem|key|p12|pfx|sqlite|sqlite3|db|log)$/i,
  /(^|\/).*client_secret.*\.json$/i,
  /(^|\/).*credentials.*\.json$/i,
  /(^|\/).*oauth.*token.*\.json$/i,
  /(^|\/)(tokens|cookies)\.json$/i,
];

const SECRET_PATTERNS = [
  { name: "Anthropic API key", regex: /sk-ant-[A-Za-z0-9_-]{20,}/ },
  { name: "OpenAI API key", regex: /sk-(proj-)?[A-Za-z0-9_-]{32,}/ },
  { name: "Google OAuth client secret", regex: /GOCSPX-[A-Za-z0-9_-]{16,}/ },
  { name: "Google API key", regex: /AIza[0-9A-Za-z_-]{35}/ },
  { name: "GitHub token", regex: /(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}/ },
  { name: "Slack token", regex: /xox[baprs]-[A-Za-z0-9-]{16,}/ },
  { name: "Private key block", regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
  { name: "Hardcoded OAuth refresh token", regex: /"refresh_token"\s*:\s*"[A-Za-z0-9._/~+-]{25,}"/ },
];

function git(args) {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 });
}

const stagedFiles = git(["diff", "--cached", "--name-only", "--diff-filter=ACM"])
  .split(/\r?\n/)
  .map((s) => s.trim())
  .filter(Boolean);

const errors = [];

for (const file of stagedFiles) {
  const normalized = file.replace(/\\/g, "/");
  for (const re of FORBIDDEN_PATHS) {
    if (re.test(normalized)) {
      errors.push(`Forbidden personal/secret path staged: ${file}`);
      break;
    }
  }
}

for (const file of stagedFiles) {
  const normalized = file.replace(/\\/g, "/");
  if (normalized === ".githooks/check-staged.mjs") continue;

  let diff = "";
  try {
    diff = git(["diff", "--cached", "-U0", "--", file]);
  } catch {
    continue;
  }

  for (const line of diff.split(/\r?\n/)) {
    if (!line.startsWith("+") || line.startsWith("+++")) continue;
    const added = line.slice(1);
    for (const { name, regex } of SECRET_PATTERNS) {
      if (regex.test(added)) {
        errors.push(`Potential ${name} detected in staged file: ${file}`);
      }
    }
  }
}

if (errors.length > 0) {
  console.error("\n[replica pre-commit] Commit blocked to protect personal data / secrets:\n");
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  console.error("\nRemove the sensitive file/value (or add it to .gitignore) and try again.\n");
  process.exit(1);
}
