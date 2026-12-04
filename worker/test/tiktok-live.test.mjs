import test from "node:test";
import assert from "node:assert/strict";
import { fields, protoFrame, jsonFrame, tiktokEvent, tiktokLogin, TikTokLive } from "../tiktok-live.mjs";
import { eventTrigger, EVENT_REACTION_MS } from "../triggers.mjs";
import { eventText } from "../chat.mjs";

// A tiny protobuf writer, to build frames with TikTok's field numbers.
const vint = n => { let v = BigInt(n); const out = []; do { let b = Number(v & 0x7fn); v >>= 7n; if (v) b |= 0x80; out.push(b); } while (v); return out; };
const enc = new TextEncoder();
const msg = (...parts) => Uint8Array.from(parts.flat());
const int = (no, n) => [...vint((no << 3) | 0), ...vint(n)];
const bytes = (no, b) => { const v = typeof b === "string" ? enc.encode(b) : b; return [...vint((no << 3) | 2), ...vint(v.length), ...v]; };

const user = (nick, id) => msg(int(1, 123456789), bytes(3, nick), bytes(38, id));
const gift = ({ diamonds, type = 1, name = "Rose" }) => msg(int(5, 5655), bytes(16, name), int(11, type), int(12, diamonds));
const giftMsg = ({ repeatCount, repeatEnd, ...g }) => msg(int(2, 5655), int(5, repeatCount), bytes(7, user("Kai", "kai_fan")), int(9, repeatEnd), bytes(15, gift(g)));
const chatMsg = (text, { mod = false } = {}) => msg(bytes(2, user("Ana", "ana.b")), bytes(3, text), bytes(18, msg(int(5, mod ? 1 : 0))));
const battleMsg = action => msg(int(2, 77), int(4, action));
// Euler's wrapper, in a layout the decoder doesn't know: a bundle (field 3) of events, each holding a proto event
// (field 2) of { type: 1, payload: 2 }, with metadata (field 1) alongside.
const wrap = (...events) => msg(...events.map(([type, payload]) => bytes(3, msg(bytes(1, msg(bytes(1, "1733300000000"))), bytes(2, msg(bytes(1, type), bytes(2, payload)))))));

test("fields reads varints and nested bytes", () => {
  const f = fields(msg(int(1, 300), bytes(2, "hi"), int(5, 2 ** 40)));
  assert.equal(f[0].v, 300n); assert.equal(new TextDecoder().decode(f[1].v), "hi"); assert.equal(f[2].v, 2n ** 40n);
  assert.throws(() => fields(Uint8Array.from([0x0a, 0x05, 0x61])), /truncated/);
});

test("protoFrame finds TikTok messages inside an unknown wrapper", () => {
  const frame = wrap(
    ["WebcastChatMessage", chatMsg("!clip that", { mod: true })],
    ["WebcastGiftMessage", giftMsg({ diamonds: 1, repeatCount: 7, repeatEnd: 0 })],
    ["WebcastGiftMessage", giftMsg({ diamonds: 1, repeatCount: 12, repeatEnd: 1 })],
    ["WebcastGiftMessage", giftMsg({ diamonds: 29999, type: 2, name: "Lion", repeatCount: 1, repeatEnd: 0 })],
    ["WebcastLinkMicBattle", battleMsg(4)], ["WebcastLinkMicBattle", battleMsg(5)],
    ["WebcastMemberMessage", msg(int(1, 1))]);
  const got = protoFrame(frame);
  assert.equal(got.length, 6, "the member message is not one we read");
  assert.deepEqual(got[0], { type: "chat", user: { name: "Ana", login: "ana.b" }, comment: "!clip that", mod: true });
  assert.deepEqual(got.map(tiktokEvent).filter(Boolean).map(x => x.event ?? x.chat.text), [
    "!clip that",
    { kind: "coins", amount: 12, by: "Kai", gift: "Rose" },          // the streak counts once, at its end
    { kind: "coins", amount: 29999, by: "Kai", gift: "Lion" },        // a non-streak gift counts straight away
    { kind: "battle", amount: 1, by: "" }]);                          // only the battle's finish
});

test("jsonFrame reads the JSON form too", () => {
  const frame = JSON.stringify({ messages: [
    { type: "WebcastChatMessage", data: { user: { nickname: "Ana", uniqueId: "ana.b" }, comment: "lol", userIdentity: { isModeratorOfAnchor: false } } },
    { type: "WebcastGiftMessage", data: { user: { nickname: "Kai", uniqueId: "kai" }, repeatCount: 3, repeatEnd: 1, giftDetails: { giftName: "Galaxy", diamondCount: 1000, giftType: 1 } } },
    { type: "WebcastLinkMicBattle", data: { action: "BATTLE_ACTION_FINISH" } },
    { type: "WebcastRoomUserSeqMessage", data: {} }] });
  assert.deepEqual(jsonFrame(frame).map(tiktokEvent).map(x => x.event ?? x.chat), [
    { text: "lol", name: "Ana", login: "ana.b", mod: false },
    { kind: "coins", amount: 3000, by: "Kai", gift: "Galaxy" },
    { kind: "battle", amount: 1, by: "" }]);
  assert.deepEqual(jsonFrame("not json"), []);
});

test("TikTokLive collects chat, !clip and events like Twitch chat", () => {
  const live = Object.assign(Object.create(TikTokLive.prototype), { times: [], lines: [], commands: [], events: [] });
  const t = 1_000_000;
  live.add(protoFrame(wrap(["WebcastChatMessage", chatMsg("!clip", { mod: true })], ["WebcastChatMessage", chatMsg("hi")])), t);
  live.add(protoFrame(wrap(["WebcastGiftMessage", giftMsg({ diamonds: 500, type: 2, name: "Car", repeatCount: 1, repeatEnd: 0 })])), t + 5_000);
  live.add(protoFrame(wrap(["WebcastGiftMessage", giftMsg({ diamonds: 600, type: 2, name: "Car", repeatCount: 1, repeatEnd: 0 })])), t + 9_000);
  assert.equal(live.times.length, 2);
  assert.deepEqual(live.commands, [{ t, by: "ana.b", mod: true }]);
  // 1,100 coins within 30 seconds: a clip, 8 seconds after the last gift.
  const trigger = eventTrigger(live.events, { sinceMs: 0 });
  assert.deepEqual({ ...trigger }, { atMs: t + 9_000 + EVENT_REACTION_MS, lastMs: t + 9_000, kind: "coins", amount: 1100, by: "Kai" });
  assert.equal(eventText(trigger), "1,100 coins of TikTok gifts from Kai");
  assert.equal(eventTrigger([{ t, kind: "coins", amount: 999, by: "x" }]), null, "under 1,000 coins is not enough");
  assert.equal(eventText({ kind: "battle", amount: 1, by: "" }), "a TikTok battle ending");
});

test("tiktokLogin reads the username from a channel URL", () => {
  assert.equal(tiktokLogin("https://www.tiktok.com/@some.user/live"), "some.user");
  assert.equal(tiktokLogin("https://twitch.tv/x"), null);
});
