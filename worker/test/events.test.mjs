import { test } from "node:test";
import assert from "node:assert/strict";
import { eventText, streamEvent } from "../chat.mjs";
import { EVENT_MIN, EVENT_REACTION_MS, eventTrigger, pickJob } from "../triggers.mjs";
import { buildPrompt, buildRatePrompt } from "../writer.mjs";

const notice = (tags, text = "") => "@" + tags + " :tmi.twitch.tv USERNOTICE #chan" + (text ? " :" + text : "");

test("Twitch stream events are read from chat: gifts, bits, raids and subs", () => {
  assert.deepEqual(streamEvent(notice("display-name=Big\\sSpender;msg-id=submysterygift;msg-param-mass-gift-count=10")), { kind: "gift", amount: 10, by: "Big Spender" });
  // The single gifts that make up a community gift carry its id and aren't counted again.
  assert.equal(streamEvent(notice("display-name=Big;msg-id=subgift;msg-param-community-gift-id=123")), null);
  assert.deepEqual(streamEvent(notice("display-name=Kind;msg-id=subgift")), { kind: "gift", amount: 1, by: "Kind" });
  assert.deepEqual(streamEvent(notice("display-name=Host;msg-id=raid;msg-param-displayName=Host;msg-param-viewerCount=250")), { kind: "raid", amount: 250, by: "Host" });
  assert.deepEqual(streamEvent(notice("display-name=Fan;msg-id=resub", "3 months!")), { kind: "sub", amount: 1, by: "Fan" });
  assert.deepEqual(streamEvent("@bits=1500;display-name=Cheer :cheer!cheer@cheer.tmi.twitch.tv PRIVMSG #chan :Cheer1500 GG"), { kind: "bits", amount: 1500, by: "Cheer" });
  assert.equal(streamEvent("@display-name=Plain :plain!plain@plain.tmi.twitch.tv PRIVMSG #chan :hi"), null, "an ordinary message");
  assert.equal(streamEvent(notice("msg-id=announcement")), null);
  assert.equal(eventText({ kind: "gift", amount: 10, by: "Kai" }), "10 gifted subs from Kai");
  assert.equal(eventText({ kind: "bits", amount: 5000, by: "" }), "5,000 bits");
  assert.equal(eventText({ kind: "raid", amount: 80, by: "Host" }), "a raid of 80 viewers from Host");
});

test("a big enough gift, bits or raid becomes a moment, timed for the reaction", () => {
  const t0 = 1_000_000;
  assert.equal(eventTrigger([{ t: t0, kind: "gift", amount: 2, by: "a" }]), null, "2 gifted subs isn't enough");
  assert.equal(eventTrigger([{ t: t0, kind: "sub", amount: 1, by: "a" }, { t: t0 + 1, kind: "sub", amount: 1, by: "b" }]), null, "subs never are");
  // A gift train adds up: three gifters inside 30 seconds.
  const train = [{ t: t0, kind: "gift", amount: 2, by: "a" }, { t: t0 + 5_000, kind: "gift", amount: 3, by: "b" }, { t: t0 + 9_000, kind: "gift", amount: 1, by: "b" }];
  assert.deepEqual(eventTrigger(train), { atMs: t0 + 9_000 + EVENT_REACTION_MS, lastMs: t0 + 9_000, kind: "gift", amount: 6, by: "b" });
  assert.equal(eventTrigger(train, { sinceMs: t0 + 9_000 }), null, "the same events don't trigger twice");
  // The biggest moment for its size wins: a 300-viewer raid beats 1,200 bits.
  const both = [{ t: t0, kind: "bits", amount: 1200, by: "c" }, { t: t0 + 1000, kind: "raid", amount: 300, by: "Host" }];
  assert.equal(eventTrigger(both).kind, "raid");
  assert.equal(eventTrigger([{ t: t0, kind: "bits", amount: 999, by: "c" }]), null);
  assert.equal(eventTrigger([{ t: t0, kind: "bits", amount: 100, by: "c" }], { min: { ...EVENT_MIN, bits: 100 } }).amount, 100, "thresholds can be changed");
  // Clips from them come before chat spikes in a backlog, like "!clip".
  assert.equal(pickJob([{ reason: "chat", strength: 9 }, { reason: "event" }]).reason, "event");
});

test("the AI is told what happened on stream", () => {
  const rate = buildRatePrompt(["wow thank you", "ok"], { streamer: "Kai", events: ["10 gifted subs from Big"] });
  assert.match(rate, /On stream at that moment \(from Twitch\): 10 gifted subs from Big/);
  assert.match(rate, /big gift, bits or a raid .* score it high/);
  assert.doesNotMatch(buildRatePrompt(["a", "b"], {}), /On stream at that moment/, "nothing when nothing happened");
  assert.match(buildPrompt({ transcript: "no way", events: ["a raid of 80 viewers from Host"] }), /a raid of 80 viewers from Host/);
});
