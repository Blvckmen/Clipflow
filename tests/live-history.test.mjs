import { test } from "node:test";
import assert from "node:assert/strict";
import { liveCoverage, sessionEnd, STALE_MS } from "../lib/live-history.mjs";

const t0 = Date.parse("2026-12-01T10:00:00Z"), min = 60_000, iso = ms => new Date(ms).toISOString();
const stretch = (state, start, end, seen = end) => ({ state, started_at: iso(t0 + start * min), seen_at: iso(t0 + seen * min), ended_at: end === null ? null : iso(t0 + end * min) });

test("a running stretch ends now while it's heard of, and when it was last seen once it isn't", () => {
  const now = t0 + 60 * min;
  assert.equal(sessionEnd(stretch("recording", 0, null, 55), now), now);
  assert.equal(sessionEnd(stretch("recording", 0, null, 30), now), t0 + 30 * min, "not heard of for 30 min: ended at 30");
  assert.ok(STALE_MS < 30 * min);
});

test("captured time is the recording stretches' share of all live time", () => {
  const now = t0 + 120 * min;
  // Live 0–60 captured, 60–90 live at the clip limit (not captured), then offline.
  const c = liveCoverage([stretch("recording", 0, 60), stretch("limit", 60, 90)], t0, now);
  assert.equal(c.live, 90 * min);
  assert.equal(c.captured, 60 * min);
  assert.equal(Math.round(c.share * 100), 67);
});

test("only the part inside the range counts, and overlapping stretches aren't counted twice", () => {
  const c = liveCoverage([stretch("recording", -30, 30), stretch("live", 20, 40)], t0, t0 + 60 * min);
  assert.equal(c.live, 40 * min, "0–40 inside the range");
  assert.equal(c.captured, 30 * min);
});

test("no live time in the range gives no share", () => {
  assert.deepEqual(liveCoverage([], t0, t0 + min), { live: 0, captured: 0, share: null });
});
