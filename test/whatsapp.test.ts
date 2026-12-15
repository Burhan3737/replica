import { test } from "node:test";
import assert from "node:assert/strict";
import { areJidsSameUser } from "@whiskeysockets/baileys";
import { routeMessage, type IncomingKey, type RouteContext } from "../src/channels/whatsapp.ts";
import { PairingWindow } from "../src/channels/text.ts";

const ME = { id: "15550001111:3@s.whatsapp.net", lid: "99887766554433:3@lid" };
const OWNER = "15552223333@s.whatsapp.net";
const OWNER_LID = "11122233344455@lid";
const now = Date.now();

function ctx(mode: "self" | "bot", allowed: string[] = []): RouteContext {
  return {
    mode,
    isMe: (j) => !!j && (areJidsSameUser(j, ME.id) || areJidsSameUser(j, ME.lid)),
    isAllowed: (jids) => jids.some((j) => j && allowed.some((a) => areJidsSameUser(a, j))),
    connectedAt: now,
    prefix: "*Replica:* ",
    sentIds: new Set(["SENT1"]),
    seenIds: new Set(["SEEN1"]),
  };
}
const msg = (over: Partial<IncomingKey>): IncomingKey => ({
  id: "M" + Math.random(),
  remoteJid: "15550001111@s.whatsapp.net",
  fromMe: true,
  text: "list my downloads",
  timestampMs: now,
  ...over,
});

test("self mode: my own message in my self-chat is handled (phone-number or LID form)", () => {
  assert.equal(routeMessage(msg({}), "notify", ctx("self")), "handle");
  assert.equal(routeMessage(msg({ remoteJid: "99887766554433@lid" }), "append", ctx("self")), "handle");
  assert.equal(routeMessage(msg({ remoteJid: "99887766554433@lid", remoteJidAlt: "15550001111@s.whatsapp.net" }), "notify", ctx("self")), "handle");
});

test("self mode: ignores my messages to other people and everything others send", () => {
  assert.equal(routeMessage(msg({ remoteJid: OWNER }), "notify", ctx("self")), "skip", "me writing to a friend");
  assert.equal(routeMessage(msg({ remoteJid: OWNER, fromMe: false }), "notify", ctx("self")), "skip", "a friend writing to me");
  assert.equal(routeMessage(msg({ fromMe: false }), "notify", ctx("self")), "skip", "not fromMe in self chat");
});

test("self mode: ignores its own replies, duplicates and history", () => {
  assert.equal(routeMessage(msg({ text: "*Replica:* done" }), "notify", ctx("self")), "skip");
  assert.equal(routeMessage(msg({ id: "SENT1" }), "notify", ctx("self")), "skip");
  assert.equal(routeMessage(msg({ id: "SEEN1" }), "notify", ctx("self")), "skip");
  assert.equal(routeMessage(msg({ timestampMs: now - 3_600_000 }), "append", ctx("self")), "skip");
});

test("bot mode: only paired senders are handled; strangers are 'unpaired'", () => {
  const c = ctx("bot", [OWNER, OWNER_LID]);
  assert.equal(routeMessage(msg({ remoteJid: OWNER, fromMe: false }), "notify", c), "handle");
  assert.equal(routeMessage(msg({ remoteJid: OWNER_LID, fromMe: false }), "notify", c), "handle", "LID form");
  assert.equal(routeMessage(msg({ remoteJid: "13:2@lid", remoteJidAlt: OWNER, fromMe: false }), "notify", c), "handle", "unknown LID, known alt PN");
  assert.equal(routeMessage(msg({ remoteJid: "15559990000@s.whatsapp.net", fromMe: false }), "notify", c), "unpaired");
  assert.equal(routeMessage(msg({ remoteJid: OWNER, fromMe: true }), "notify", c), "skip", "bot's own outgoing");
  assert.equal(routeMessage(msg({ remoteJid: OWNER, fromMe: false }), "append", c), "skip", "history sync");
});

test("pairing window: single use, closes after 5 wrong codes", () => {
  const p = new PairingWindow();
  assert.equal(p.attempt("12345678"), "closed", "nothing open");
  const code = p.open();
  assert.match(code, /^\d{8}$/);
  assert.equal(p.attempt(code), "ok");
  assert.equal(p.attempt(code), "closed", "single use");
  p.open();
  for (let i = 0; i < 4; i++) assert.equal(p.attempt("00000000"), "wrong");
  assert.equal(p.attempt("00000000"), "closed");
  assert.equal(p.active, false);
});

test("pairing window expires", () => {
  const p = new PairingWindow(-1);
  const code = p.open();
  assert.equal(p.attempt(code), "closed");
});
