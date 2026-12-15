import { test } from "node:test";
import assert from "node:assert/strict";
import { splitMessage } from "../src/channels/telegram.ts";

test("short messages are not split", () => {
  assert.deepEqual(splitMessage("hello"), ["hello"]);
});

test("long messages split under the limit, preferring line breaks, losing nothing", () => {
  const lines = Array.from({ length: 300 }, (_, i) => `line ${i} ` + "x".repeat(20));
  const text = lines.join("\n");
  const parts = splitMessage(text, 4000);
  assert.ok(parts.length > 1);
  for (const p of parts) assert.ok(p.length <= 4000);
  assert.equal(parts.join("\n"), text);
});

test("a single huge word is hard-split", () => {
  const parts = splitMessage("y".repeat(9000), 4000);
  assert.deepEqual(parts.map((p) => p.length), [4000, 4000, 1000]);
});
