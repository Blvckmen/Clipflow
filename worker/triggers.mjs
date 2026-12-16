// When a live stream gets clipped. Triggers (chat spikes, "!clip") wait in a small queue instead of being dropped
// during a cool-down: ones close together become one clip, and ones inside a stretch already clipped are skipped.
// Between them the whole stream is covered: back-to-back windows that start where the last clip or check ended, so
// nothing is looked at twice or never (the AI rating then drops the dull ones; see processWindow's minRating).
// Pure; main.mjs keeps the state per session ({ queue, coveredUntil }) and acts on the answers.

export const MERGE_MS = 20_000;

// Which trigger names a merged clip: "!clip", then a gift, sub or raid, then a viewer's live Twitch clip, then a chat spike.
const NAMES = { command: 3, event: 2, crowd: 1 };

// ---- Gifts, bits and raids (Twitch chat's stream events, chat.mjs streamEvent), TikTok gifts and battles ----
// What's big enough to clip on its own: subs gifted, bits cheered and raiders, added up over EVENT_SUM_MS (a gift
// train or a run of cheers is one moment). Single subs never are. The moment is EVENT_REACTION_MS after the event, so
// the clip holds the alert and the streamer's reaction rather than the seconds before.
// TikTok (tiktok-live.mjs): coins viewers spent on gifts (1,000 coins is about what 1,000 bits cost), and every
// battle's end, where the result and the streamer's reaction are.
export const EVENT_MIN = { gift: 5, bits: 1000, raid: 20, coins: 1000, battle: 1 }, EVENT_SUM_MS = 30_000, EVENT_REACTION_MS = 8_000;
/**
 * The biggest gift, bits or raid moment among `events` ({ t, kind, amount, by }) after `sinceMs` that reaches `min`,
 * as { atMs, lastMs, kind, amount, by } (by: who gave the most of it), or null. lastMs: the newest event counted, to
 * pass as the next sinceMs so the same events don't trigger twice (an earlier, smaller one found again later merges
 * into or falls inside the clip already queued: enqueueTrigger).
 */
export function eventTrigger(events, { sinceMs = 0, min = EVENT_MIN } = {}) {
  let best = null;
  const fresh = (events ?? []).filter(e => e.t > sinceMs && min[e.kind] > 0);
  for (const kind of Object.keys(min)) {
    const list = fresh.filter(e => e.kind === kind);
    for (let i = 0; i < list.length; i++) {
      const group = list.filter(e => e.t >= list[i].t && e.t < list[i].t + EVENT_SUM_MS), amount = group.reduce((n, e) => n + e.amount, 0);
      if (amount < min[kind]) continue;
      const share = amount / min[kind];
      if (best && share <= best.share) continue;
      const givers = new Map();
      for (const e of group) givers.set(e.by, (givers.get(e.by) ?? 0) + e.amount);
      const by = [...givers].sort((a, b) => b[1] - a[1])[0][0];
      best = { atMs: group.at(-1).t + EVENT_REACTION_MS, lastMs: group.at(-1).t, kind, amount, by, share };
    }
  }
  if (!best) return null;
  const { share: _share, ...out } = best;
  return out;
}

/**
 * Adds a trigger ({ atMs, reason }) to `queue` unless it falls in what's already been clipped (before `coveredUntil`,
 * wall-clock ms) or within MERGE_MS of a queued one (merged into it, named by the stronger reason: see NAMES).
 * @returns {"queued" | "merged" | "covered"}
 */
export function enqueueTrigger(queue, coveredUntil, trigger) {
  if (trigger.atMs <= coveredUntil) return "covered";
  const near = queue.find(q => Math.abs(q.atMs - trigger.atMs) < MERGE_MS);
  if (near) { if ((NAMES[trigger.reason] ?? 0) > (NAMES[near.reason] ?? 0)) near.reason = trigger.reason; return "merged"; }
  queue.push({ atMs: trigger.atMs, reason: trigger.reason });
  queue.sort((a, b) => a.atMs - b.atMs);
  return "queued";
}

/**
 * The next stretch of the stream to check when nothing triggered: from where the last clip or check ended (or as far
 * back as the buffer goes) to `latest`, once it's at least `readyShare` of `lookbackMs` long. Null while it's too short,
 * or while `waiting` coverage checks are already queued (at most `maxWaiting`), so a slow PC isn't buried.
 * @returns {{ fromMs: number, toMs: number } | null}
 */
export function coverageWindow({ coveredUntil, latest, lookbackMs, readyShare = 0.8, waiting = 0, maxWaiting = 2 }) {
  if (waiting >= maxWaiting) return null;
  const fromMs = Math.max(coveredUntil, latest - lookbackMs);
  return latest - fromMs >= lookbackMs * readyShare ? { fromMs, toMs: latest } : null;
}

// Coverage checks stop once a streamer's clips today reach this share of the daily limit (COVERAGE_SHARE, 0.7), so
// the rest is kept for chat spikes, "!clip" and viewers' clips. Every check passed the AI rating (it rates nearly
// everything 7-8 of 10), so coverage alone used up the limit and stopped the recording mid-stream.
export const COVERAGE_SHARE = 0.7;
export function coverageRoom(countToday, dailyLimit, share = COVERAGE_SHARE) {
  const s = Number.isFinite(share) && share > 0 && share <= 1 ? share : COVERAGE_SHARE;
  return countToday < Math.max(1, Math.floor(dailyLimit * s));
}

/**
 * Which job the worker takes next (lowest first): moments people reacted to (chat spikes, "!clip", viewers' clips,
 * clips asked for by hand) and the owner's re-renders and translations, then coverage checks; a clip resumed after a
 * stop just after its fresh kind; highlight videos (long and never urgent) last. Coverage checks used to go first in
 * turn with everything else and kept the resumed chat-spike clips waiting until the next restart.
 */
export function jobRank(job) {
  // An AutoCut montage's building step (cutting and joining its shots) is long and never urgent too.
  if (job.kind === "highlight" || job.kind === "autocut") return 4;
  const coverage = !job.kind && (job.reason === "audio" || job.reason === "interval");
  return (coverage ? 2 : 0) + (job.resumed ? 1 : 0);
}

/**
 * Moments viewers are clipping right now (a "crowd" trigger): the Twitch clips in `list` not in `seen` (their ids are
 * added to it) whose moment ended at or after `earliestMs` (still in the recording buffer), as { atMs, id }, oldest
 * first. A clip's moment ends at its broadcast's start (`starts`: video id -> ms) plus vod_offset plus its length;
 * until Twitch knows its place in the broadcast, at when it was made (a live clip ends where the viewer pressed clip).
 * Chat spikes missed most of what viewers clipped (25 Nov comparison: 218 of 571 moments, 94% of their views, never
 * triggered); a viewer making a clip while it's live caught 170 of those 218.
 */
export function crowdMoments(list, { seen, starts, earliestMs, nowMs }) {
  const out = [];
  for (const c of list ?? []) {
    if (!c || typeof c.id !== "string" || seen.has(c.id)) continue;
    seen.add(c.id);
    const start = c.video_id ? starts?.get(c.video_id) : undefined, len = Math.max(0, Number(c.duration) || 0) * 1000;
    const atMs = Number.isFinite(start) && Number.isFinite(c.vod_offset) ? start + c.vod_offset * 1000 + len : Date.parse(c.created_at);
    if (Number.isFinite(atMs) && atMs >= earliestMs && atMs <= nowMs + 5_000) out.push({ atMs, id: c.id });
  }
  return out.sort((a, b) => a.atMs - b.atMs);
}

// The next clip to make from those ready: the best jobRank, and within it the moments people chose (!clip, a viewer's
// clip) first, then chat spikes by how far chat jumped (strength, media.mjs lift), so in a backlog (a big channel
// spiking faster than the PC can make clips) the biggest moments come out first rather than in arrival order. Ties
// keep arrival order.
// manual: a moment picked by hand in a recording (often "Clip this and edit", with someone waiting for it).
// event: a big gift, bits or raid (eventTrigger), a moment viewers paid for.
// autocut: the clip an AutoCut montage becomes, once its shots are joined (someone pressed Make montage).
const chosen = job => job.reason === "command" || job.reason === "viewer" || job.reason === "crowd" || job.reason === "manual" || job.reason === "event" || job.reason === "autocut";
const pull = job => chosen(job) ? 100 : (Number.isFinite(job.strength) ? job.strength : 0);
export function pickJob(ready) {
  let best = null;
  for (const job of ready) {
    if (!best) { best = job; continue; }
    const a = jobRank(job), b = jobRank(best);
    if (a < b || (a === b && pull(job) > pull(best))) best = job;
  }
  return best;
}
