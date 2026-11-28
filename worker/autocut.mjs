// AutoCut montages (lib/autocut.mjs plans them on the site): each shot cut from its clip's unframed source, all at the
// first source's size, joined into one video. main.mjs then makes a clip from it like any other moment, so framing,
// subtitles, the title and the upload work as usual.
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { command } from "./process.mjs";
import { hasAudio, videoInfo } from "./render.mjs";

export const AC_FADE = 0.25;
const even = n => Math.max(2, Math.round(n / 2) * 2);

// The ffmpeg arguments for one shot: [start, end] of `source` as width x height, 30 fps H.264 + 48 kHz stereo AAC,
// a near-lossless intermediate (the clip render encodes it again). Silent audio where the source has none.
export function shotArgs(source, out, { start, end, fade = false, audio = true, width, height }) {
  const length = Math.max(0.5, end - start), w = even(width), h = even(height), tail = Math.max(0, length - AC_FADE).toFixed(3);
  const video = `[0:v]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p`
    + (fade ? `,fade=t=in:st=0:d=${AC_FADE},fade=t=out:st=${tail}:d=${AC_FADE}` : "") + "[v]";
  const sound = (audio ? "[0:a]" : "[1:a]") + "aresample=48000" + (fade ? `,afade=t=in:st=0:d=${AC_FADE},afade=t=out:st=${tail}:d=${AC_FADE}` : "") + `,apad,atrim=0:${length.toFixed(3)}[a]`;
  return ["-hide_banner", "-loglevel", "error", "-y", "-ss", start.toFixed(3), "-t", length.toFixed(3), "-i", source,
    ...(audio ? [] : ["-f", "lavfi", "-t", length.toFixed(3), "-i", "anullsrc=r=48000:cl=stereo"]),
    "-filter_complex", video + ";" + sound, "-map", "[v]", "-map", "[a]", "-t", length.toFixed(3),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-g", "30", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", out];
}

// Makes the montage: `shots` are { source, start, end } in order. Returns { duration, width, height } of `out`.
export async function makeMontage(shots, out, { dir, signal, fade = false }) {
  if (!shots.length) throw new Error("no shots to join");
  const first = await videoInfo(shots[0].source, signal), width = even(first.width), height = even(first.height);
  const files = [];
  for (const [i, s] of shots.entries()) {
    const file = join(dir, "shot-" + String(i).padStart(3, "0") + ".mp4");
    await command("ffmpeg", shotArgs(s.source, file, { start: s.start, end: s.end, fade, audio: await hasAudio(s.source, signal), width, height }), { signal, timeout: Math.max(120_000, (s.end - s.start) * 20_000) }).done;
    files.push(file);
  }
  // Same codecs and size throughout, so the shots join without another encode. An .m2t `out` (a clip's raw window,
  // which a restarted worker resumes from) is written as MPEG-TS, like the windows cut from live streams.
  const list = join(dir, "shots.txt");
  await writeFile(list, files.map(f => "file '" + f.replace(/\\/g, "/").replace(/'/g, "'\\''") + "'").join("\n"));
  const format = out.endsWith(".m2t") ? ["-f", "mpegts"] : ["-movflags", "+faststart"];
  await command("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", ...format, out], { signal, timeout: 600_000 }).done;
  const info = await videoInfo(out, signal);
  return { duration: info.duration, width, height };
}

// The streamer a montage clip belongs to: the one with the most shots; on a tie, whichever of them comes first.
// `streamers` maps clip id -> streamer id.
export function ownerStreamer(shots, streamers) {
  const count = new Map();
  for (const s of shots) { const id = streamers[s.clip]; if (id) count.set(id, (count.get(id) ?? 0) + 1); }
  const most = Math.max(0, ...count.values());
  return shots.map(s => streamers[s.clip]).find(id => id && count.get(id) === most) ?? null;
}
