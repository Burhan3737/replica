import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execSync } from "node:child_process";
import { PathGuard } from "../src/guard.ts";

// These tests use Windows-style paths; the guard is written for this Windows PC.
const isWin = process.platform === "win32";
const skip = !isWin;
const home = os.homedir();

const guard = new PathGuard({
  blocked: ["C:\\Secret", "D:/Private/Stuff", `${home}\\.ssh`],
  protectedPaths: ["C:\\replica", "C:\\replica\\agent-home\\config.json"],
  exempt: ["C:\\replica\\agent-home"],
});
const cwd = "C:\\";

test("allows ordinary paths", { skip }, () => {
  assert.equal(guard.check("Read", { file_path: "C:\\Projects\\a.txt" }, cwd), null);
  assert.equal(guard.check("Bash", { command: "dir C:\\Projects" }, cwd), null);
  assert.equal(guard.check("Read", { file_path: "C:\\Secretariat\\a.txt" }, cwd), null, "prefix of a name is not inside");
  assert.equal(guard.check("Bash", { command: "type C:\\Secret.txt" }, cwd), null, "sibling file named like the folder");
});

test("blocks file tools inside blocked folders, any casing/slash style", { skip }, () => {
  assert.ok(guard.check("Read", { file_path: "C:\\Secret\\a.txt" }, cwd));
  assert.ok(guard.check("Read", { file_path: "c:/secret/a.txt" }, cwd));
  assert.ok(guard.check("Write", { file_path: "d:\\private\\stuff\\x.md", content: "hi" }, cwd));
  assert.ok(guard.check("Edit", { file_path: "C:\\Secret", old_string: "a", new_string: "b" }, cwd));
  assert.ok(guard.check("Read", { file_path: "Secret\\a.txt" }, cwd), "relative to cwd");
  assert.ok(guard.check("Read", { file_path: "~/.ssh/id_rsa" }, cwd), "~ expansion");
});

test("blocks Windows path aliases", { skip }, () => {
  assert.ok(guard.check("Read", { file_path: "C:\\Secret::$INDEX_ALLOCATION\\a.txt" }, cwd), "NTFS stream");
  assert.ok(guard.check("Read", { file_path: "C:\\Secret.\\a.txt" }, cwd), "trailing dot");
  assert.ok(guard.check("Read", { file_path: "C:\\Secret \\a.txt" }, cwd), "trailing space");
  assert.ok(guard.check("Read", { file_path: "\\\\localhost\\C$\\Secret\\a.txt" }, cwd), "admin share");
  assert.ok(guard.check("Read", { file_path: "\\\\?\\C:\\Secret\\a.txt" }, cwd), "\\\\?\\ prefix");
  assert.ok(guard.check("Bash", { command: "type \\\\127.0.0.1\\c$\\Secret\\a.txt" }, cwd), "admin share in shell");
  assert.ok(guard.check("PowerShell", { command: "Get-Content C:\\Secret::$DATA" }, cwd), "stream in shell");
});

test("blocks 8.3 short names and junctions (real files)", { skip }, () => {
  const tmpRoot = path.join(import.meta.dirname, ".tmp");
  fs.mkdirSync(tmpRoot, { recursive: true });
  const base = fs.mkdtempSync(path.join(tmpRoot, "replica guard long name "));
  const secret = path.join(base, "Secret Folder");
  fs.mkdirSync(secret);
  fs.writeFileSync(path.join(secret, "a.txt"), "x");
  const g = new PathGuard({ blocked: [secret] });
  try {
    const short = execSync(`cmd /c for %I in ("${secret}") do @echo %~sI`).toString().trim();
    if (short && short.toLowerCase() !== secret.toLowerCase()) {
      assert.ok(g.check("Read", { file_path: path.join(short, "a.txt") }, cwd), `8.3 name ${short}`);
    }
    const link = path.join(base, "link");
    execSync(`cmd /c mklink /J "${link}" "${secret}"`);
    assert.ok(g.check("Read", { file_path: path.join(link, "a.txt") }, cwd), "junction into blocked folder");
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("blocks searches inside or covering a blocked folder", { skip }, () => {
  assert.ok(guard.check("Grep", { pattern: "password", path: "C:\\Secret\\sub" }, cwd));
  assert.ok(guard.check("Grep", { pattern: "password", path: "C:\\" }, cwd), "search root contains a blocked folder");
  assert.ok(guard.check("Glob", { pattern: "**/*.txt" }, cwd), "no path = cwd, which contains C:\\Secret");
  assert.ok(guard.check("Glob", { pattern: "C:/Secret/**" }, "C:\\Projects"));
  assert.equal(guard.check("Glob", { pattern: "**/*.ts", path: "C:\\Projects" }, cwd), null);
});

test("blocks shell commands mentioning blocked folders", { skip }, () => {
  const g = new PathGuard({ blocked: ["C:\\Secret", "D:/Private/Stuff", `${home}\\.ssh`, `${home}\\Secret`] });
  assert.ok(g.check("Bash", { command: "cat /c/Secret/notes.txt" }, cwd), "git-bash drive style");
  assert.ok(g.check("Bash", { command: 'type "C:\\Secret\\a b.txt"' }, cwd));
  assert.ok(g.check("PowerShell", { command: "Get-Content $env:USERPROFILE\\.ssh\\id_rsa" }, cwd));
  assert.ok(g.check("PowerShell", { command: "Get-Content ${env:USERPROFILE}\\Secret\\a.txt" }, cwd), "${env:X}");
  assert.ok(g.check("PowerShell", { command: "Get-Content $home\\Secret\\a.txt" }, cwd), "$home lowercase");
  assert.ok(g.check("Bash", { command: "ls Secret" }, cwd), "relative token resolved against cwd");
  assert.ok(g.check("Bash", { command: "cd .. && ls Stuff" }, "D:\\Private\\Other"), "relative ..");
  assert.ok(g.check("Bash", { command: "ls" }, "C:\\Secret"), "cwd itself inside blocked");
  const userCwd = home;
  const rel = path.relative("C:\\", home); // e.g. Users\Lenovo
  assert.ok(g.check("Bash", { command: `cd /d C:\\ & type ${rel}\\Secret\\a.txt` }, userCwd), "cd /d");
  assert.ok(g.check("PowerShell", { command: `Set-Location -Path C:\\; Get-Content ${rel}\\Secret\\a.txt` }, userCwd), "Set-Location -Path");
  assert.ok(g.check("PowerShell", { command: "Get-Content -Path:Secret\\a.txt" }, userCwd), "-Path:value");
  assert.ok(g.check("Bash", { command: "dd if=Secret/a.txt" }, userCwd), "key=value");
});

test("remembers shell cd across calls", { skip }, () => {
  const g = new PathGuard({ blocked: [`${home}\\Secret`] });
  assert.equal(g.check("Bash", { command: `cd ${home}` }, "C:\\"), null);
  assert.ok(g.check("Bash", { command: "cat Secret/a.txt" }, "C:\\"), "relative path after an earlier cd");
});

test("does not block content that merely mentions a blocked folder", { skip }, () => {
  assert.equal(
    guard.check("Write", { file_path: "C:\\replica\\agent-home\\memory\\MEMORY.md", content: "User blocked C:\\Secret" }, cwd),
    null,
  );
});

test("protects Replica's install and secrets but not the agent's home", { skip }, () => {
  assert.ok(guard.check("Read", { file_path: "C:\\replica\\agent-home\\config.json" }, cwd));
  assert.ok(guard.check("Bash", { command: "type C:\\replica\\agent-home\\config.json" }, cwd));
  assert.ok(guard.check("Write", { file_path: "C:\\replica\\Replica.cmd", content: "x" }, cwd), "launcher");
  assert.ok(guard.check("Edit", { file_path: "C:\\replica\\package.json", old_string: "a", new_string: "b" }, cwd));
  assert.ok(guard.check("Bash", { command: "echo x > C:\\replica\\public\\index.html" }, cwd));
  assert.equal(guard.check("Read", { file_path: "C:\\replica\\agent-home\\memory\\MEMORY.md" }, cwd), null);
  assert.equal(guard.check("Bash", { command: "type C:\\replica\\agent-home\\memory\\MEMORY.md" }, cwd), null);
  assert.equal(guard.check("Grep", { pattern: "x", path: "C:\\replica\\agent-home\\memory" }, cwd), null);
  assert.ok(guard.check("Grep", { pattern: "x", path: "C:\\replica\\agent-home" }, cwd), "would cover config.json");
});

test("scans unknown (MCP) tools' string inputs", { skip }, () => {
  assert.ok(guard.check("mcp__fs__read", { target: { p: "C:\\Secret\\x" } }, cwd));
});
