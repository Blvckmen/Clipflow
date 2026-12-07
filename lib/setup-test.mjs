// Setup test (Connect worker → Test my setup): the worker PC records about 30 seconds of a live channel, makes one clip
// from it with the same steps as a real clip, and uploads it, reporting each step. A new customer learns whether the
// PC works before waiting for a real stream. The run is a row in setup_tests (one per workspace, the latest); its clip
// is kept at setupTestKey(owner), outside the clip library. The worker side is worker/setup-test.mjs.

// The steps, in order, with what each proves.
export const SETUP_STEPS = [
  ["live", "Channel is live"],
  ["record", "Recording"],
  ["transcribe", "Transcribing"],
  ["render", "Making the clip"],
  ["upload", "Uploading"],
];
const KEYS = SETUP_STEPS.map(([key]) => key);
export const STEP_STATES = ["waiting", "running", "ok", "failed", "skipped"];
// queued: waiting for the worker to check in; running; done; failed.
export const TEST_STATES = ["queued", "running", "done", "failed"];
// A queued test the worker hasn't picked up in this long is reported as not reached (the PC is off or asleep).
export const PICKUP_MS = 5 * 60_000;
// A running test that hasn't reported in this long has stopped (the worker restarted mid-way).
export const STALE_MS = 10 * 60_000;
// The test clip's file, under the owner's own prefix so deleting the workspace finds it.
export const setupTestKey = owner => "setup-tests/" + owner + "/clip.mp4";
// Biggest test clip accepted (about 35 seconds at high quality is well under this).
export const MAX_TEST_CLIP_BYTES = 80 * 1024 * 1024;

export const initialSteps = () => SETUP_STEPS.map(([key]) => ({ key, state: "waiting" }));

/** A worker's progress report, checked: { state, steps, error, clipSeconds } or null when it isn't valid. */
export function readReport(body) {
  if (!body || typeof body !== "object" || typeof body.id !== "string" || !TEST_STATES.includes(body.state) || body.state === "queued") return null;
  if (!Array.isArray(body.steps) || body.steps.length !== KEYS.length) return null;
  const steps = [];
  for (const [i, step] of body.steps.entries()) {
    if (!step || step.key !== KEYS[i] || !STEP_STATES.includes(step.state)) return null;
    const detail = typeof step.detail === "string" ? step.detail.slice(0, 300) : undefined;
    const seconds = typeof step.seconds === "number" && Number.isFinite(step.seconds) && step.seconds >= 0 && step.seconds < 3600 ? Math.round(step.seconds * 10) / 10 : undefined;
    steps.push({ key: step.key, state: step.state, ...(detail && { detail }), ...(seconds !== undefined && { seconds }) });
  }
  const error = typeof body.error === "string" ? body.error.slice(0, 500) : null;
  const clipSeconds = typeof body.clipSeconds === "number" && body.clipSeconds > 0 && body.clipSeconds < 600 ? Math.round(body.clipSeconds * 10) / 10 : null;
  return { id: body.id, state: body.state, steps, error, clipSeconds };
}

/**
 * The test as the dashboard shows it, from its row: a queued test the worker never picked up, or a running one that
 * went quiet, reads as failed with the reason.
 */
export function viewOf(row, now = Date.now()) {
  if (!row) return null;
  let steps;
  try { steps = JSON.parse(row.steps ?? "null"); } catch { steps = null; }
  if (!Array.isArray(steps)) steps = initialSteps();
  let { state, error } = row;
  const age = now - Date.parse(row.updated_at);
  if (state === "queued" && age > PICKUP_MS) { state = "failed"; error = "Your PC didn't pick up the test. Check that it's on, awake and connected (Connect worker), then try again."; }
  else if (state === "running" && age > STALE_MS) { state = "failed"; error = "The test stopped reporting (the worker may have restarted). Try again."; }
  if (state === "failed") steps = steps.map(s => s.state === "running" || s.state === "waiting" ? { ...s, state: s.state === "running" ? "failed" : "skipped" } : s);
  return { id: row.id, url: row.url, state, steps, error: error ?? null, clipSeconds: row.clip_seconds ?? null, createdAt: row.created_at, updatedAt: row.updated_at };
}
