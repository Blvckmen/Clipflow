import { test } from "node:test";
import assert from "node:assert/strict";
import { withRetry, passing } from "../retry.mjs";

const noWait = async () => {};
const answers = (...statuses) => { let i = 0; const send = async () => { const s = statuses[i++]; if (s instanceof Error) throw s; return { ok: s < 300, status: s }; }; send.calls = () => i; return send; };

test("a 503 then a success: retried, and the success comes back", async () => {
  const send = answers(503, 503, 200), waits = [];
  const r = await withRetry(send, { sleep: noWait, onRetry: (why, ms) => waits.push(why + "/" + ms) });
  assert.equal(r.status, 200);
  assert.equal(send.calls(), 3);
  assert.deepEqual(waits, ["HTTP 503/15000", "HTTP 503/60000"]);
});

test("answers that won't change are returned at once: 409 (edited again), 404, 200", async () => {
  for (const s of [409, 404, 400, 200]) {
    const send = answers(s, 200);
    assert.equal((await withRetry(send, { sleep: noWait })).status, s);
    assert.equal(send.calls(), 1);
  }
  assert.deepEqual([500, 502, 503, 429, 408, 404, 409].map(passing), [true, true, true, true, true, false, false]);
});

test("a dropped connection is retried; once the waits run out the last answer or error comes back", async () => {
  const send = answers(new Error("fetch failed"), 200);
  assert.equal((await withRetry(send, { sleep: noWait })).status, 200);
  assert.equal((await withRetry(answers(503, 503), { waits: [1], sleep: noWait })).status, 503);
  await assert.rejects(withRetry(answers(new Error("fetch failed"), new Error("still down")), { waits: [1], sleep: noWait }), /still down/);
});

test("stops when the job is cancelled", async () => {
  const controller = new AbortController(), send = answers(503, 200);
  await assert.rejects(withRetry(send, { signal: controller.signal, sleep: async () => controller.abort(new Error("cancelled")) }), /cancelled/);
  assert.equal(send.calls(), 1);
});
