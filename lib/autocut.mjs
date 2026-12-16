// AutoCut: one short vertical montage from several clips' best seconds (docs/superpowers/specs/2026-11-28-autocut-design.md).
// The planner runs on the site from what D1 already has for each clip: its trim, transcript words and per-second
// loudness and chat heat. The PC worker only cuts and joins the shots it returns. Times are seconds into each clip's
// unframed source, the same as its edit's trim and transcript.

export const AUTOCUT = {
  modes: ["montage", "story", "cinematic", "hype"],
  lengths: [15, 20, 30, 45],
  paces: ["relaxed", "balanced", "fast"],
  transitions: ["cut", "fade"],
  // One clip works too: its best moments, cut tighter, in the order they happened.
  minClips: 1,
  maxClips: 20,
  maxShots: 46,
};
// How far a plan's total may be from the chosen length: cuts between words can't always add up to the exact second.
const NEAR = 0.25, LOOSE = 0.5, STEP = 0.05;
const r2 = x => Math.round(x * 100) / 100;

/**
 * Seconds per shot: the pace sets it, the mode stretches or tightens it.
 * @param {string} mode @param {string} pace
 */
export function shotLength(mode, pace) {
  let s = { relaxed: 6, balanced: 4, fast: 2.5 }[pace] ?? 4;
  if (mode === "cinematic") s += 2;
  else if (mode === "story") s += 1;
  else if (mode === "hype") s *= 0.7;
  return r2(s);
}

/** @param {number} t @param {[number, number, string][]} words */
const inWord = (t, words) => words.some(([s, e]) => t > s + 1e-6 && t < e - 1e-6);

/**
 * A cut at `t`, moved to the nearer edge of the word it falls in (if any), so no word is cut in half.
 * @param {number} t @param {[number, number, string][]} words
 */
export function snapToGap(t, words) {
  const w = words.find(([s, e]) => t > s + 1e-6 && t < e - 1e-6);
  return w ? (t - w[0] <= w[1] - t ? w[0] : w[1]) : t;
}

/**
 * @typedef {{ id: string, createdAt: string, trim: { start: number, end: number }, words?: [number, number, string][], energy?: number[], chat?: number[], views?: number | null }} PlanClip
 * @typedef {{ clip: string, start: number, end: number }} Shot
 */

// A span of about `len` seconds near `centre`, inside the trim, whose two cuts both fall between words. Searches
// outward from the ideal start, then lets the length stretch or shrink by up to `tol`.
function place(/** @type {PlanClip} */ c, centre, len, tol) {
  const lo = c.trim.start, hi = c.trim.end, words = c.words ?? [];
  len = Math.min(len, hi - lo);
  const ideal = Math.min(Math.max(centre - len / 2, lo), hi - len);
  const span = hi - lo, ends = [0];
  for (let d = STEP; d <= tol + 1e-9; d += STEP) ends.push(d, -d);
  for (let k = 0; k * STEP <= span + 1e-9; k++) {
    for (const start of k ? [ideal - k * STEP, ideal + k * STEP] : [ideal]) {
      if (start < lo - 1e-9 || inWord(start, words)) continue;
      for (const d of ends) {
        const end = start + len + d;
        if (end > hi + 1e-9 || end - start < 0.5 || inWord(end, words)) continue;
        return { start: r2(Math.max(lo, start)), end: r2(Math.min(hi, end)) };
      }
    }
  }
  return { start: r2(ideal), end: r2(ideal + len) };
}

// Each whole second inside the trim, best first: loudness plus chat heat (chat scaled to the clip's busiest second).
function peaks(/** @type {PlanClip} */ c) {
  const energy = c.energy ?? [], chat = c.chat ?? [], most = Math.max(1, ...chat.map(x => x || 0));
  const out = [];
  for (let s = Math.ceil(c.trim.start); s < Math.floor(c.trim.end); s++) out.push({ at: s, score: (energy[s] || 0) + (chat[s] || 0) / most });
  if (!out.length) out.push({ at: c.trim.start, score: 0 });
  return out.sort((a, b) => b.score - a.score || a.at - b.at);
}

// A cut near `t` (within `tol`) that falls between words, nearest first; null when there is none.
function gapNear(t, words, tol, lo, hi) {
  for (let d = 0; d <= tol + 1e-9; d += STEP) for (const x of d ? [t - d, t + d] : [t]) if (x >= lo - 1e-9 && x <= hi + 1e-9 && !inWord(x, words)) return r2(x);
  return null;
}

/**
 * One clip: a tighter version of itself, in its own order. The trim is cut into shot-sized blocks (each edge moved
 * between words), the dullest blocks are dropped until the rest fits the length, the dullest kept block is shortened by
 * whatever is still over, and kept neighbours join into one shot (no cut between them). `variant` 1 starts the blocks
 * half a block later, so the second plan drops different seconds.
 * @param {PlanClip} c @param {number} length @param {number} target @param {number} variant
 * @returns {{ shots: Shot[], duration: number }}
 */
function planSingle(c, length, target, variant) {
  const lo = c.trim.start, hi = c.trim.end, words = c.words ?? [];
  const score = new Map(peaks(c).map(p => [p.at, p.score]));
  const edges = [lo];
  for (let t = lo + (variant % 2 ? target / 2 : target); t < hi - 0.5; t += target) {
    const e = snapToGap(t, words);
    if (e - edges[edges.length - 1] >= 0.5 && hi - e >= 0.5) edges.push(e);
  }
  edges.push(hi);
  const blocks = edges.slice(1).map((end, i) => {
    const start = edges[i], secs = [];
    for (let s = Math.ceil(start); s < end; s++) secs.push(score.get(s) ?? 0);
    return { start, end, keep: true, score: secs.length ? secs.reduce((a, b) => a + b, 0) / secs.length : 0 };
  });
  let total = hi - lo;
  for (const b of [...blocks].sort((x, y) => x.score - y.score)) if (total - (b.end - b.start) >= length - NEAR) { b.keep = false; total -= b.end - b.start; }
  const over = total - length;
  if (over > NEAR) for (const b of blocks.filter(x => x.keep).sort((x, y) => x.score - y.score)) {
    const e = b.end - b.start - over >= 0.5 ? gapNear(b.end - over, words, NEAR, b.start + 0.5, b.end) : null;
    if (e !== null) { b.end = e; break; }
  }
  const shots = /** @type {Shot[]} */ ([]);
  for (const b of blocks.filter(x => x.keep)) {
    const last = shots[shots.length - 1];
    if (last && Math.abs(last.end - r2(b.start)) < 1e-6) last.end = r2(b.end);
    else shots.push({ clip: c.id, start: r2(b.start), end: r2(b.end) });
  }
  return { shots, duration: r2(shots.reduce((t, s) => t + s.end - s.start, 0)) };
}

/**
 * The montage's shots. `variant` gives a different plan from the same clips (each clip's nth-best moment, another
 * clip order), so the dialog can offer two to choose from.
 * @param {PlanClip[]} clips @param {{ mode: string, length: number, pace: string }} options @param {number} [variant]
 * @returns {{ shots: Shot[], duration: number }}
 */
export function planAutocut(clips, { mode, length, pace }, variant = 0) {
  const usable = clips.filter(c => c?.trim && c.trim.end - c.trim.start >= 0.5);
  if (!usable.length) return { shots: [], duration: 0 };
  if (usable.length === 1) return planSingle(usable[0], length, shotLength(mode, pace), variant);
  const states = usable.map((c, i) => { const p = peaks(c); return { c, i, peaks: p, next: variant % p.length, used: /** @type {Shot[]} */ ([]), best: p[0].score }; });
  let order;
  if (mode === "story") order = [...states].sort((a, b) => a.c.createdAt.localeCompare(b.c.createdAt) || a.i - b.i);
  else {
    order = [...states].sort((a, b) => b.best - a.best || (b.c.views ?? -1) - (a.c.views ?? -1) || a.i - b.i);
    const turn = variant % order.length;
    order = [...order.slice(turn), ...order.slice(0, turn)];
  }
  const target = shotLength(mode, pace), shots = /** @type {(Shot & { rank: number })[]} */ ([]);
  let left = length;
  for (let n = 0; left > NEAR && n < AUTOCUT.maxShots; n++) {
    const st = order[n % order.length], room = st.c.trim.end - st.c.trim.start;
    let len = left <= target * 1.5 ? left : target;
    if (left - len > 0 && left - len < 1) len = left - 1;
    len = Math.min(len, room);
    const last = len >= left - 1e-9;
    // The best moment not yet used in this clip; when all are used (a short clip in a long montage), start again.
    let shot = null;
    for (let k = 0; k < st.peaks.length && !shot; k++) {
      const p = st.peaks[(st.next + k) % st.peaks.length], s = place(st.c, p.at + 0.5, len, last ? NEAR : LOOSE);
      if (!st.used.some(u => s.start < u.end && s.end > u.start)) { shot = s; st.next = (st.next + k + 1) % st.peaks.length; }
    }
    if (!shot) { st.used = []; const p = st.peaks[st.next]; shot = place(st.c, p.at + 0.5, len, last ? NEAR : LOOSE); st.next = (st.next + 1) % st.peaks.length; }
    const prev = shots.at(-1);
    if (prev && prev.clip === st.c.id && prev.start === shot.start && prev.end === shot.end) break;
    st.used.push({ clip: st.c.id, ...shot });
    shots.push({ clip: st.c.id, ...shot, rank: order.indexOf(st) });
    left = r2(left - (shot.end - shot.start));
  }
  // A story is told in the order things happened: clip by clip, each clip's shots in its own time order.
  if (mode === "story") shots.sort((a, b) => a.rank - b.rank || a.start - b.start);
  const out = shots.map(({ clip, start, end }) => ({ clip, start, end }));
  return { shots: out, duration: r2(out.reduce((t, s) => t + s.end - s.start, 0)) };
}

/**
 * Why a plan from the dialog can't be made, or null when it can: shots of the user's own clips, each at least half a
 * second, adding up to within half a second of the length.
 * @param {unknown} plan @param {number} length @param {string[]} ownedIds
 */
export function validPlan(plan, length, ownedIds) {
  const shots = /** @type {{ shots?: unknown }} */ (plan)?.shots;
  if (!plan || !Array.isArray(shots) || !shots.length) return "The plan has no shots.";
  if (shots.length > AUTOCUT.maxShots) return "Too many shots (at most " + AUTOCUT.maxShots + ").";
  const owned = new Set(ownedIds);
  let total = 0;
  for (const s of /** @type {Shot[]} */ (shots)) {
    if (!s || typeof s.clip !== "string" || !owned.has(s.clip)) return "A shot's clip isn't in your library.";
    if (!Number.isFinite(s.start) || !Number.isFinite(s.end) || s.start < 0 || s.end - s.start < 0.5) return "A shot is too short.";
    total += s.end - s.start;
  }
  return Math.abs(total - length) > LOOSE ? "The shots add up to " + r2(total) + "s, not the " + length + "s length." : null;
}
