import { test } from "node:test";
import assert from "node:assert/strict";
import { AUTOCUT, planAutocut, shotLength, snapToGap, validPlan } from "../lib/autocut.mjs";

// Words of 0.4 s every 0.5 s across [0, seconds]: a gap of 0.1 s between each.
const talk = seconds => Array.from({ length: Math.floor(seconds * 2) }, (_, i) => [i / 2, i / 2 + 0.4, "w" + i]);
const flat = n => Array(n).fill(0);
const clip = (id, over = {}) => ({ id, createdAt: "2026-11-28T0" + (over.hour ?? 1) + ":00:00.000Z", trim: { start: 6, end: 46 }, words: talk(52), energy: flat(52), chat: flat(52), views: null, ...over });
const sum = plan => plan.shots.reduce((t, s) => t + s.end - s.start, 0);
const inside = (t, words) => words.some(([s, e]) => t > s + 1e-6 && t < e - 1e-6);
const opts = (over = {}) => ({ mode: "montage", length: 30, pace: "balanced", ...over });

// Cuts between words can't always add up to the exact second, so a plan may be up to a quarter of a second off.
test("planAutocut fills the length, to within a quarter second", () => {
  const clips = [clip("a"), clip("b"), clip("c")];
  for (const length of AUTOCUT.lengths) for (const mode of AUTOCUT.modes) for (const pace of AUTOCUT.paces) {
    const plan = planAutocut(clips, opts({ length, mode, pace }));
    assert.ok(Math.abs(sum(plan) - length) <= 0.25 + 1e-6, `${mode} ${pace} ${length}: ${sum(plan)}`);
    assert.equal(plan.duration, Math.round(sum(plan) * 100) / 100);
  }
  const plain = planAutocut([clip("a", { words: [] }), clip("b", { words: [] })], opts({ length: 20 }));
  assert.ok(Math.abs(sum(plain) - 20) <= 0.02, "exact when there are no words to avoid");
});

test("cuts land between words", () => {
  const clips = [clip("a"), clip("b"), clip("c")];
  for (const pace of AUTOCUT.paces) for (const s of planAutocut(clips, opts({ pace })).shots) {
    const words = clips.find(c => c.id === s.clip).words;
    assert.ok(!inside(s.start, words) && !inside(s.end, words), `${pace}: ${s.start}-${s.end}`);
  }
});

test("shots stay inside each clip's trim", () => {
  const clips = [clip("a", { trim: { start: 10, end: 25 } }), clip("b", { trim: { start: 3, end: 40 } })];
  for (const s of planAutocut(clips, opts({ length: 45 })).shots) {
    const { trim } = clips.find(c => c.id === s.clip);
    assert.ok(s.start >= trim.start - 1e-6 && s.end <= trim.end + 1e-6 && s.end > s.start, JSON.stringify(s));
  }
});

test("story keeps clip time order", () => {
  const clips = [clip("late", { hour: 5 }), clip("early", { hour: 1 }), clip("mid", { hour: 3 })];
  const shots = planAutocut(clips, opts({ mode: "story" })).shots, rank = { early: 0, mid: 1, late: 2 };
  assert.equal(shots[0].clip, "early");
  for (let i = 1; i < shots.length; i++) {
    const [p, s] = [shots[i - 1], shots[i]];
    assert.ok(rank[s.clip] > rank[p.clip] || (s.clip === p.clip && s.start >= p.end), shots.map(x => x.clip + "@" + x.start).join(","));
  }
});

test("hype picks the loudest second", () => {
  const energy = flat(52); energy[30] = 1;
  const plan = planAutocut([clip("quiet"), clip("loud", { energy })], opts({ mode: "hype", length: 15 }));
  assert.equal(plan.shots[0].clip, "loud");
  assert.ok(plan.shots[0].start <= 30 && plan.shots[0].end >= 30.5, JSON.stringify(plan.shots[0]));
});

test("chat heat counts like loudness", () => {
  const chat = flat(52); chat[20] = 40;
  const plan = planAutocut([clip("calm"), clip("busy", { chat })], opts({ length: 15 }));
  assert.equal(plan.shots[0].clip, "busy");
  assert.ok(plan.shots[0].start <= 20 && plan.shots[0].end >= 20.5);
});

test("variant 1 differs from variant 0", () => {
  const clips = [clip("a"), clip("b"), clip("c")];
  assert.notDeepEqual(planAutocut(clips, opts(), 1).shots, planAutocut(clips, opts(), 0).shots);
});

test("no transcript or signals still plans", () => {
  const clips = [clip("a", { words: [], energy: [], chat: [] }), clip("b", { words: [], energy: undefined, chat: undefined })];
  const plan = planAutocut(clips, opts({ length: 20 }));
  assert.ok(plan.shots.length >= 2);
  assert.ok(Math.abs(sum(plan) - 20) <= 0.02);
});

test("short clips are reused without back-to-back repeats", () => {
  const clips = [clip("a", { trim: { start: 0, end: 8 } }), clip("b", { trim: { start: 0, end: 8 } })];
  const plan = planAutocut(clips, opts({ length: 45, pace: "relaxed" }));
  assert.ok(Math.abs(sum(plan) - 45) <= 0.25 + 1e-6);
  for (let i = 1; i < plan.shots.length; i++) {
    const [p, s] = [plan.shots[i - 1], plan.shots[i]];
    assert.ok(!(p.clip === s.clip && p.start === s.start && p.end === s.end), "same span twice in a row at " + i);
  }
});

test("one clip: its best moments, in time order, never the same seconds twice", () => {
  const energy = flat(52); energy[12] = 1; energy[40] = 0.9; energy[25] = 0.8;
  for (const mode of AUTOCUT.modes) {
    const plan = planAutocut([clip("solo", { energy })], opts({ mode, length: 20 }));
    assert.ok(Math.abs(sum(plan) - 20) <= 0.25 + 1e-6, mode + ": " + sum(plan));
    for (let i = 1; i < plan.shots.length; i++) assert.ok(plan.shots[i].start >= plan.shots[i - 1].end - 1e-6, mode + " overlaps or goes back: " + JSON.stringify(plan.shots));
    assert.ok(plan.shots.some(s => s.start <= 12 && s.end >= 12.5), mode + " misses the loudest second");
  }
  assert.equal(AUTOCUT.minClips, 1);
});

test("one clip: a version nearly as long as the clip still fills the length, dropping the dullest part", () => {
  const energy = flat(52); for (let s = 30; s < 38; s++) energy[s] = 0; for (const s of [8, 15, 22, 41]) energy[s] = 1;
  for (const pace of AUTOCUT.paces) for (const variant of [0, 1]) {
    const plan = planAutocut([clip("solo", { energy })], opts({ length: 30, pace }), variant);
    assert.ok(Math.abs(sum(plan) - 30) <= 0.25 + 1e-6, pace + "/" + variant + ": " + sum(plan));
    for (const s of plan.shots) assert.ok(!inside(s.start, talk(52)) && !inside(s.end, talk(52)), "cut in a word: " + JSON.stringify(s));
  }
  const fill = planAutocut([clip("solo", { trim: { start: 0, end: 20 } })], opts({ length: 20 }));
  assert.ok(Math.abs(sum(fill) - 20) <= 0.25 + 1e-6, "the whole clip: " + sum(fill));
});

test("shotLength by mode and pace", () => {
  assert.equal(shotLength("montage", "balanced"), 4);
  assert.equal(shotLength("montage", "fast"), 2.5);
  assert.equal(shotLength("montage", "relaxed"), 6);
  assert.equal(shotLength("cinematic", "balanced"), 6);
  assert.equal(shotLength("story", "balanced"), 5);
  assert.equal(shotLength("hype", "balanced"), 2.8);
});

test("snapToGap moves a cut out of a word to its nearer edge", () => {
  const words = [[1, 2, "a"], [3, 4, "b"]];
  assert.equal(snapToGap(1.2, words), 1);
  assert.equal(snapToGap(1.8, words), 2);
  assert.equal(snapToGap(2.5, words), 2.5);
  assert.equal(snapToGap(5, []), 5);
});

test("validPlan checks the sum, the clips and each shot", () => {
  const shots = [{ clip: "a", start: 1, end: 8 }, { clip: "b", start: 2, end: 10 }];
  assert.equal(validPlan({ shots }, 15, ["a", "b"]), null);
  assert.equal(validPlan({ shots }, 15.4, ["a", "b"]), null, "within half a second");
  assert.match(validPlan({ shots }, 20, ["a", "b"]), /length/);
  assert.match(validPlan({ shots }, 15, ["a"]), /clip/);
  assert.match(validPlan({ shots: [{ clip: "a", start: 5, end: 5 }, ...shots] }, 15, ["a", "b"]), /shot/);
  assert.match(validPlan({ shots: Array.from({ length: 47 }, () => ({ clip: "a", start: 0, end: 15 / 47 })) }, 15, ["a"]), /shots/);
  assert.match(validPlan(null, 15, ["a"]), /plan/);
});
