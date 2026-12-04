// A clipper's reaction take laid over a clip (edit.reaction; the takes come from team review, lib/team.mjs). Pure and
// browser-safe: the editor and the dashboard validate with normalizeReaction, and the worker builds its ffmpeg graph
// with reactionGraph (worker/reaction.mjs runs it on the finished render, as a second pass).
//   corner: the take's camera in a corner (a circle or a rounded box) over the clip.
//   split:  the clip on top, the take's camera filling the bottom.
//   voice:  only the take's sound, over the clip's.

export const REACTION_LAYOUTS = ["corner", "split", "voice"], REACTION_CORNERS = ["tl", "tr", "bl", "br"], REACTION_SHAPES = ["circle", "box"];
export const REACTION_DEFAULT = { layout: "corner", corner: "br", shape: "circle", size: 0.34, volume: 1, clipVolume: 0.6, offset: 0, mirror: true };
export const REACTION_SIZE = [0.2, 0.5], SPLIT_TOP = 0.6, CORNER_MARGIN = 0.04;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Validates edit.reaction ({ take, layout, … }); null/undefined means none. Throws Error with a readable message. */
export function normalizeReaction(input) {
  if (input === null || input === undefined) return null;
  if (typeof input !== "object" || Array.isArray(input)) throw new Error("Reaction is invalid");
  if (typeof input.take !== "string" || !UUID.test(input.take)) throw new Error("Pick a reaction take");
  const pick = (v, list, d) => (v === undefined ? d : list.includes(v) ? v : (() => { throw new Error("Reaction setting is invalid"); })());
  const num = (v, lo, hi, d, what) => {
    if (v === undefined) return d;
    const n = Number(v);
    if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(what + " must be between " + lo + " and " + hi);
    return Math.round(n * 100) / 100;
  };
  const d = REACTION_DEFAULT;
  return {
    take: input.take,
    layout: pick(input.layout, REACTION_LAYOUTS, d.layout),
    corner: pick(input.corner, REACTION_CORNERS, d.corner),
    shape: pick(input.shape, REACTION_SHAPES, d.shape),
    size: num(input.size, ...REACTION_SIZE, d.size, "Reaction size"),
    volume: num(input.volume, 0, 2, d.volume, "Reaction volume"),
    clipVolume: num(input.clipVolume, 0, 1, d.clipVolume, "Clip volume under the reaction"),
    offset: num(input.offset, 0, 90, d.offset, "Reaction start"),
    mirror: input.mirror === undefined ? d.mirror : input.mirror === true,
  };
}

// Where the corner camera sits on a W x H frame: { x, y, side } in pixels (even sizes, for the encoder).
export function cornerBox(reaction, W, H) {
  const side = Math.round((W * reaction.size) / 2) * 2, m = Math.round(Math.min(W, H) * CORNER_MARGIN);
  // Bottom corners stay above the bottom 18%, where platforms put their own captions and buttons.
  const bottom = Math.floor(H * 0.82) - side;
  return { side, x: reaction.corner.endsWith("l") ? m : W - side - m, y: reaction.corner.startsWith("t") ? Math.round(H * 0.1) : bottom };
}

/**
 * The ffmpeg filter graph for laying `reaction` over a finished clip: input 0 is the clip (W x H, `length` seconds),
 * input 1 the take. `clipAudio` / `takeAudio` / `takeVideo`: whether each has that stream. Returns
 * { graph, video: "[vout]" | null (null: keep the clip's picture as it is), audio: "[aout]" | "0:a" | null }.
 */
export function reactionGraph(reaction, { W, H, length, clipAudio, takeAudio, takeVideo }) {
  const parts = [], at = reaction.offset, pts = "setpts=PTS-STARTPTS+" + at + "/TB", flip = reaction.mirror ? ",hflip" : "";
  let video = null;
  if (takeVideo && reaction.layout === "corner") {
    const { side, x, y } = cornerBox(reaction, W, H), r = side / 2;
    // The camera cropped square; a circle (or a box with rounded corners) cut out with an alpha mask.
    // Inside the quotes the commas are the expression's own (the quotes keep them from splitting the graph).
    const c = Math.round(side * 0.12), k = r - c;
    const mask = reaction.shape === "circle"
      ? "if(lte(hypot(X-" + r + ",Y-" + r + ")," + (r - 1) + "),255,0)"
      : "if(gt(abs(X-" + r + ")," + k + ")*gt(abs(Y-" + r + ")," + k + ")*gt(hypot(abs(X-" + r + ")-" + k + ",abs(Y-" + r + ")-" + k + ")," + c + "),0,255)";
    // The mask is drawn once (one frame, looped) rather than per frame: geq is slow.
    parts.push("color=c=black:s=" + side + "x" + side + ":r=30:d=0.04,format=gray,geq=lum='" + mask + "',loop=loop=-1:size=1[mask]");
    parts.push("[1:v]" + pts + ",scale=" + side + ":" + side + ":force_original_aspect_ratio=increase,crop=" + side + ":" + side + flip + ",fps=30,format=yuv420p[face]");
    parts.push("[face][mask]alphamerge[cam]");
    parts.push("[0:v][cam]overlay=" + x + ":" + y + ":eof_action=pass,format=yuv420p[vout]");
    video = "[vout]";
  } else if (takeVideo && reaction.layout === "split") {
    const top = Math.round((H * SPLIT_TOP) / 2) * 2, bottom = H - top;
    // The clip shrunk into the top over a blurred fill of itself; the take fills the bottom (black until it starts).
    parts.push("[0:v]split[c1][c2]");
    // Blurred small and scaled back up: the same soft fill for a fraction of the work.
    const sw = Math.round(W / 8 / 2) * 2, sh = Math.round(top / 8 / 2) * 2;
    parts.push("[c1]scale=" + sw + ":" + sh + ":force_original_aspect_ratio=increase,crop=" + sw + ":" + sh + ",boxblur=4:1,scale=" + W + ":" + top + "[fill]");
    parts.push("[c2]scale=-2:" + top + "[fg]");
    parts.push("[fill][fg]overlay=(W-w)/2:0,pad=" + W + ":" + H + ":0:0:black[base]");
    parts.push("[1:v]" + pts + ",scale=" + W + ":" + bottom + ":force_original_aspect_ratio=increase,crop=" + W + ":" + bottom + flip + ",fps=30[cam]");
    parts.push("[base][cam]overlay=0:" + top + ":eof_action=pass,format=yuv420p[vout]");
    video = "[vout]";
  }
  let audio = clipAudio ? "0:a" : null;
  if (takeAudio && reaction.volume > 0) {
    const ms = Math.round(at * 1000);
    parts.push("[1:a]aresample=48000,asetpts=PTS-STARTPTS" + (ms ? ",adelay=" + ms + "|" + ms : "") + ",volume=" + reaction.volume + "[ta]");
    if (clipAudio) {
      parts.push("[0:a]aresample=48000,volume=" + reaction.clipVolume + "[ca]");
      parts.push("[ca][ta]amix=inputs=2:duration=first:normalize=0[aout]");
    } else parts.push("[ta]apad,atrim=0:" + length + "[aout]");
    audio = "[aout]";
  }
  return { graph: parts.join(";"), video, audio };
}
