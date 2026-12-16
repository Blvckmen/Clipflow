// Live history (live_sessions, drizzle/0061_live_sessions.sql): the stretches of time each channel was on air, as the
// worker's status reports said (app/api/worker/status), so Recordings → coverage can say how much of the live time was
// captured. A stretch has one state: "recording" (captured) or live without a capture ("live", "limit", "locked").
// A row is written when a stretch starts or ends; while it runs, seen_at is refreshed at most every SEEN_EVERY_MS.

export const ON_AIR = ["live", "recording", "limit", "locked"];
// How often a running stretch's seen_at is refreshed, and how long without word before it counts as ended when it was
// last seen (the worker went offline or stopped checking that channel): its end isn't known, so it isn't guessed.
export const SEEN_EVERY_MS = 5 * 60_000;
export const STALE_MS = 15 * 60_000;
// Stretches are kept this long; the coverage panel shows up to 30 days.
export const KEEP_DAYS = 35;

/** Where a stretch ends for display: its end, else now while it is still heard of, else when it was last seen. */
export function sessionEnd(s, now) {
  if (s.ended_at) return Date.parse(s.ended_at);
  const seen = Date.parse(s.seen_at);
  return now - seen <= STALE_MS ? now : seen;
}

// Total length of the union of [start, end] intervals.
function unionLength(intervals) {
  let total = 0, cur = null;
  for (const [a, b] of [...intervals].sort((x, y) => x[0] - y[0])) {
    if (!cur || a > cur[1]) { if (cur) total += cur[1] - cur[0]; cur = [a, b]; }
    else cur[1] = Math.max(cur[1], b);
  }
  return cur ? total + cur[1] - cur[0] : total;
}

/**
 * One channel's live and captured time within [from, now], in ms, from its stretches. share is captured / live, or
 * null when it wasn't live in the range.
 * @param {{ state: string, started_at: string, seen_at: string, ended_at: string | null }[]} sessions
 */
export function liveCoverage(sessions, from, now) {
  const clipped = list => list.map(s => [Math.max(from, Date.parse(s.started_at)), Math.min(now, sessionEnd(s, now))]).filter(([a, b]) => b > a);
  const live = unionLength(clipped(sessions)), captured = unionLength(clipped(sessions.filter(s => s.state === "recording")));
  return { live, captured, share: live > 0 ? captured / live : null };
}
