import { test } from "node:test";
import assert from "node:assert/strict";
import { PICKUP_MS, SETUP_STEPS, STALE_MS, initialSteps, readReport, setupTestKey, viewOf } from "../lib/setup-test.mjs";
import { STEP_KEYS } from "../worker/setup-test.mjs";

const steps = (state = "ok") => SETUP_STEPS.map(([key]) => ({ key, state }));
const row = (over = {}) => ({ id: "t1", url: "https://twitch.tv/a", state: "running", steps: JSON.stringify(initialSteps()), error: null, clip_seconds: null, created_at: "2026-12-07T10:00:00.000Z", updated_at: "2026-12-07T10:00:00.000Z", ...over });
const at = iso => Date.parse(iso);

test("the worker reports the same steps, in the same order, as the dashboard shows", () => {
  assert.deepEqual(STEP_KEYS, SETUP_STEPS.map(([key]) => key));
});

test("a worker report is checked step by step and trimmed", () => {
  const ok = readReport({ id: "t1", state: "done", steps: steps().map(s => ({ ...s, detail: "x".repeat(400), seconds: 12.345 })), error: null, clipSeconds: 31.27 });
  assert.equal(ok.state, "done");
  assert.equal(ok.steps[0].detail.length, 300);
  assert.equal(ok.steps[0].seconds, 12.3);
  assert.equal(ok.clipSeconds, 31.3);
  assert.equal(readReport({ id: "t1", state: "queued", steps: steps() }), null, "only the dashboard queues a test");
  assert.equal(readReport({ id: "t1", state: "done", steps: steps().slice(1) }), null, "every step");
  assert.equal(readReport({ id: "t1", state: "done", steps: steps().reverse() }), null, "in order");
  assert.equal(readReport({ id: "t1", state: "done", steps: steps("great") }), null, "known states only");
  assert.equal(readReport({ state: "done", steps: steps() }), null, "needs its id");
  assert.equal(readReport(null), null);
});

test("a test the PC never picked up, or one that went quiet, reads as failed with the reason", () => {
  const queued = row({ state: "queued" });
  assert.equal(viewOf(queued, at(queued.updated_at) + 60_000).state, "queued");
  const lost = viewOf(queued, at(queued.updated_at) + PICKUP_MS + 1);
  assert.equal(lost.state, "failed");
  assert.match(lost.error, /didn't pick up/);
  assert.ok(lost.steps.every(s => s.state === "skipped"));
  const running = row({ steps: JSON.stringify(initialSteps().map((s, i) => ({ ...s, state: i === 0 ? "ok" : i === 1 ? "running" : "waiting" }))) });
  assert.equal(viewOf(running, at(running.updated_at) + 60_000).state, "running");
  const quiet = viewOf(running, at(running.updated_at) + STALE_MS + 1);
  assert.equal(quiet.state, "failed");
  assert.deepEqual(quiet.steps.map(s => s.state), ["ok", "failed", "skipped", "skipped", "skipped"]);
  assert.equal(viewOf(null), null);
});

test("finished tests are shown as they are, and the clip key is under the owner's prefix", () => {
  const done = row({ state: "done", steps: JSON.stringify(steps()), clip_seconds: 30 });
  assert.equal(viewOf(done, at(done.updated_at) + 3_600_000).state, "done");
  assert.equal(setupTestKey("access:abc"), "setup-tests/access:abc/clip.mp4");
});
