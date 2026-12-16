// Team review: clippers invited into a workspace react to its clips before they are posted (🔥 post this, 👍 fine,
// 👎 skip, ✂️ needs a trim), with an optional note pinned to a moment, and can record a reaction take (their camera or
// voice) that the owner may lay over the clip (worker/reaction-edit.mjs). Only the owner approves and posts; the
// owner's rules can approve or reject a clip once enough of the team agrees. Pure: the routes in app/api/team use it.

export const REACTIONS = {
  fire: { emoji: "🔥", label: "Post this" },
  ok: { emoji: "👍", label: "Fine" },
  skip: { emoji: "👎", label: "Skip" },
  trim: { emoji: "✂️", label: "Needs a trim" },
};
export const REACTION_KINDS = Object.keys(REACTIONS);
export const MAX_NOTE = 280, INVITE_DAYS = 7, MAX_MEMBERS = 25, MAX_RULE = 20;
// Reaction takes: recorded in the browser (MediaRecorder: WebM, or MP4 on Safari), at most a clip's length plus a
// little, a few per clipper per clip.
export const MAX_TAKE_BYTES = 80 * 1024 * 1024, MAX_TAKE_SECONDS = 100, MAX_TAKES_PER_CLIP = 3;
export const TAKE_TYPES = ["video/webm", "video/mp4", "audio/webm", "audio/mp4", "audio/ogg"];

/** A reaction from a request body: { kind, note?, at? } → { kind, note, at } or { error }. */
export function readReaction(body, { duration = MAX_TAKE_SECONDS } = {}) {
  const b = body && typeof body === "object" ? body : {};
  if (!REACTION_KINDS.includes(b.kind)) return { error: "Pick a reaction." };
  const note = typeof b.note === "string" ? b.note.replace(/\s+/g, " ").trim() : "";
  if (note.length > MAX_NOTE) return { error: "Keep the note under " + MAX_NOTE + " characters." };
  let at = null;
  if (b.at !== undefined && b.at !== null && b.at !== "") {
    const n = Number(b.at);
    if (!Number.isFinite(n) || n < 0 || n > Math.max(1, duration)) return { error: "That moment isn't in the clip." };
    at = Math.round(n * 10) / 10;
  }
  return { kind: b.kind, note: note || null, at };
}

/** The owner's team rules: approve once `approveAt` clippers 🔥 a clip, reject once `rejectAt` 👎 it (null: off). */
export function readRules(body) {
  const b = body && typeof body === "object" ? body : {};
  const one = v => {
    if (v === null || v === undefined || v === "" || v === 0) return null;
    const n = Number(v);
    return Number.isInteger(n) && n >= 1 && n <= MAX_RULE ? n : undefined;
  };
  const approveAt = one(b.approveAt), rejectAt = one(b.rejectAt);
  if (approveAt === undefined || rejectAt === undefined) return { error: "Rules take a number from 1 to " + MAX_RULE + ", or off." };
  return { approveAt, rejectAt };
}

/**
 * Per clip, the team's reactions ({ clip_id, kind, name, note, at_sec, member }) and takes ({ clip_id }) counted:
 * { [clipId]: { fire, ok, skip, trim, notes: [{ name, kind, note, at }], takes } }. Notes keep their order.
 * @param {{ clip_id: string, kind: string, name?: string | null, note?: string | null, at_sec?: number | null }[]} [reactions]
 * @param {{ clip_id: string }[]} [takes]
 * @returns {Record<string, { fire: number, ok: number, skip: number, trim: number, notes: { name: string, kind: string, note: string, at: number | null }[], takes: number }>}
 */
export function summarize(reactions = [], takes = []) {
  /** @type {Record<string, any>} */
  const out = {};
  const of = id => (out[id] ??= { fire: 0, ok: 0, skip: 0, trim: 0, notes: [], takes: 0 });
  for (const r of reactions) {
    if (!REACTION_KINDS.includes(r.kind)) continue;
    const s = of(r.clip_id);
    s[r.kind]++;
    if (r.note || r.at_sec != null) s.notes.push({ name: r.name ?? "A clipper", kind: r.kind, note: r.note ?? "", at: r.at_sec ?? null });
  }
  for (const t of takes) of(t.clip_id).takes++;
  return out;
}

// For "Team favourites": 🔥 counts double, 👎 takes two off, ✂️ one.
export const teamScore = s => s ? s.fire * 2 + s.ok - s.skip * 2 - s.trim : 0;

/**
 * What the owner's rules do to a clip after a reaction: "approved" / "rejected" while it is still waiting for review
 * and enough of the team agrees, else null. Never touches a clip the owner already decided. A tie (both reached)
 * does nothing: the owner decides.
 */
export function ruleOutcome(summary, rules, review) {
  if (review !== "pending" || !summary || !rules) return null;
  const approve = rules.approveAt != null && summary.fire >= rules.approveAt;
  const reject = rules.rejectAt != null && summary.skip >= rules.rejectAt;
  if (approve === reject) return null;
  return approve ? "approved" : "rejected";
}

// How a reaction reads in the activity list and the clip's notes.
export function reactionText(r) {
  const k = REACTIONS[r.kind];
  if (!k) return "";
  const at = r.at != null ? " at " + clock(r.at) : "";
  return k.emoji + " " + k.label + at + (r.note ? ": " + r.note : "");
}
export function clock(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

// A member's shown name: what their sign-in called them, trimmed; never an email (members see each other's names).
export function memberName(name, fallback = "A clipper") {
  const n = String(name ?? "").replace(/\s+/g, " ").trim();
  return !n || n.includes("@") ? fallback : n.slice(0, 40);
}

// The take's recorded type from its Content-Type, or null when it isn't one we accept.
export function takeType(contentType) {
  const t = String(contentType ?? "").split(";")[0].trim().toLowerCase();
  return TAKE_TYPES.includes(t) ? t : null;
}
