// Lays a clipper's reaction take over a finished render (edit.reaction, worker/reaction-edit.mjs): a second ffmpeg pass
// on the rendered clip, so the clip's own render (cuts, framing, text) stays exactly as it is.
import { readFile, rename, rm, stat } from "node:fs/promises";
import { command } from "./process.mjs";
import { clipHash } from "./core.mjs";
import { encodeTimeout, hasAudio, videoInfo } from "./render.mjs";
import { reactionGraph } from "./reaction-edit.mjs";

async function hasVideo(file, signal) {
  try { const info = await videoInfo(file, signal); return info.width > 0 && info.height > 0; } catch { return false; }
}

/**
 * Rewrites `out` (the rendered clip) with `take` laid over it per `reaction`. `length`: the clip's seconds; `title` /
 * `keep`: worker/edit.mjs reactionAreas (optional). Returns { sha, size } of the new file. Throws when ffmpeg fails
 * (the caller decides whether to keep the plain render).
 */
export async function applyReaction(out, take, reaction, { length, title = null, keep = null }, signal) {
  const info = await videoInfo(out, signal);
  const [clipAudio, takeAudio, takeVideo] = await Promise.all([hasAudio(out, signal), hasAudio(take, signal), reaction.layout === "voice" ? false : hasVideo(take, signal)]);
  const { graph, video, audio } = reactionGraph(reaction, { W: info.width, H: info.height, length, clipAudio, takeAudio, takeVideo, title, keep });
  if (!video && audio !== "[aout]") return null; // nothing of the take to add (no camera for this layout, no sound)
  const mixed = out.replace(/\.mp4$/, "") + "-reaction.mp4";
  try {
    await command("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", out, "-i", take,
      ...(graph ? ["-filter_complex", graph] : []),
      "-map", video ?? "0:v", ...(audio ? ["-map", audio] : []),
      ...(video ? ["-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-maxrate", "5000k", "-bufsize", "10000k", "-r", "30"] : ["-c:v", "copy"]),
      "-c:a", "aac", "-b:a", "160k", "-t", String(length), "-movflags", "+faststart", mixed], { signal, timeout: encodeTimeout(length) }).done;
    await rename(mixed, out);
  } finally { await rm(mixed, { force: true }); }
  return { sha: clipHash(await readFile(out)), size: (await stat(out)).size };
}
