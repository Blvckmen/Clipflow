// Team review's pure parts (lib/team.mjs) and the invite sign-up rule (lib/app-auth.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { memberName, readReaction, readRules, reactionText, ruleOutcome, summarize, takeType, teamScore } from "../lib/team.mjs";
import { inviteCodeIn, ownerFor } from "../lib/app-auth.mjs";

test("readReaction checks the kind, note and moment", () => {
  assert.deepEqual(readReaction({ kind: "fire" }), { kind: "fire", note: null, at: null });
  assert.deepEqual(readReaction({ kind: "trim", note: "  cut   here ", at: 12.34 }, { duration: 30 }), { kind: "trim", note: "cut here", at: 12.3 });
  assert.ok("error" in readReaction({ kind: "love" }));
  assert.ok("error" in readReaction({ kind: "ok", at: 31 }, { duration: 30 }));
  assert.ok("error" in readReaction({ kind: "ok", note: "x".repeat(281) }));
});

test("readRules takes 1-20 or off", () => {
  assert.deepEqual(readRules({ approveAt: 2, rejectAt: null }), { approveAt: 2, rejectAt: null });
  assert.deepEqual(readRules({ approveAt: 0, rejectAt: "" }), { approveAt: null, rejectAt: null });
  assert.ok("error" in readRules({ approveAt: 21 }));
  assert.ok("error" in readRules({ approveAt: 1.5 }));
});

test("summarize counts reactions, notes and takes per clip", () => {
  const s = summarize([
    { clip_id: "a", kind: "fire", name: "Ama" }, { clip_id: "a", kind: "fire", name: "Kofi", note: "banger", at_sec: 3 },
    { clip_id: "a", kind: "skip", name: "Esi" }, { clip_id: "b", kind: "trim", name: "Ama", at_sec: 12 }, { clip_id: "b", kind: "bogus" },
  ], [{ clip_id: "b" }, { clip_id: "c" }]);
  assert.deepEqual({ ...s.a, notes: s.a.notes.length }, { fire: 2, ok: 0, skip: 1, trim: 0, notes: 1, takes: 0 });
  assert.equal(s.b.trim, 1); assert.equal(s.b.takes, 1); assert.equal(s.c.takes, 1);
  assert.deepEqual(s.b.notes[0], { name: "Ama", kind: "trim", note: "", at: 12 });
  assert.equal(teamScore(s.a), 2 * 2 - 2);
  assert.equal(teamScore(undefined), 0);
});

test("team rules only decide clips still waiting, and never on a tie", () => {
  const rules = { approveAt: 2, rejectAt: 2 };
  assert.equal(ruleOutcome({ fire: 2, skip: 0 }, rules, "pending"), "approved");
  assert.equal(ruleOutcome({ fire: 0, skip: 3 }, rules, "pending"), "rejected");
  assert.equal(ruleOutcome({ fire: 2, skip: 2 }, rules, "pending"), null);
  assert.equal(ruleOutcome({ fire: 5, skip: 0 }, rules, "rejected"), null, "the owner's decision stands");
  assert.equal(ruleOutcome({ fire: 5, skip: 0 }, { approveAt: null, rejectAt: null }, "pending"), null);
});

test("names, texts and take types", () => {
  assert.equal(memberName("someone@example.com"), "A clipper", "never shows an email");
  assert.equal(memberName("  Kofi  "), "Kofi");
  assert.equal(reactionText({ kind: "trim", at: 75, note: "end here" }), "✂️ Needs a trim at 1:15: end here");
  assert.equal(takeType("video/webm;codecs=vp8,opus"), "video/webm");
  assert.equal(takeType("text/html"), null);
});

test("a live invite lets a new account in while sign-ups are closed", () => {
  const code = "a".repeat(64);
  assert.equal(inviteCodeIn("/team/join?code=" + code), code);
  assert.equal(inviteCodeIn("/team/join?code=" + code + "&x=1"), null);
  assert.equal(inviteCodeIn("/"), null);
  assert.deepEqual(ownerFor({ linked: null, current: null, provider: "google", providerId: "9", open: false, invited: true }), { owner: "google:9", link: true });
  assert.ok("refused" in ownerFor({ linked: null, current: null, provider: "google", providerId: "9", open: false }));
  assert.deepEqual(ownerFor({ linked: "w1", current: null, provider: "google", providerId: "9", open: false, invited: true }), { owner: "w1", link: false });
});
