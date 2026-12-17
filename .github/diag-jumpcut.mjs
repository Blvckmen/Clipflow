// TEMPORARY CI diagnostic: why a jump-cut render keeps 19s of sound on Linux. Delete once fixed.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultEdit, filterGraph, normalizeEdit, normalizeStyle, timeline } from "../worker/edit.mjs";

const dir = mkdtempSync(join(tmpdir(), "diag-")), stream = join(dir, "stream.mp4");
// Returns ffmpeg's stderr (where its logging goes), prefixed when it failed.
const ff = args => { const r = spawnSync("ffmpeg", ["-hide_banner", "-y", ...args], { cwd: dir, encoding: "utf8", maxBuffer: 64 << 20 }); return r.status === 0 ? r.stderr : "FFMPEG FAILED: " + String(r.stderr).slice(-600); };
const dur = (file, sel) => { try { return execFileSync("ffprobe", ["-v", "error", ...(sel ? ["-select_streams", sel, "-show_entries", "stream=duration"] : ["-show_entries", "format=duration"]), "-of", "csv=p=0", join(dir, file)]).toString().trim(); } catch (e) { return "probe failed"; } };

ff(["-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=1280x720:d=25:r=30", "-f", "lavfi", "-i", "sine=frequency=440:duration=25",
  "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", stream]);
console.log("ffmpeg:", execFileSync("ffmpeg", ["-version"]).toString().split("\n")[0]);
console.log("source audio:", execFileSync("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_name,sample_rate,start_time,duration", "-of", "csv=p=0", stream]).toString().trim());

const words = [[2, 3, "one"], [3.1, 4, "two"], [7, 8, "three"], [8.1, 9, "four"], [9.6, 10.5, "five"], [10.6, 12, "six."]];
const energy = Array(25).fill(0.1); energy[15] = 1;
const e = normalizeEdit({ ...defaultEdit(normalizeStyle({ pace: { cuts: "gentle", zooms: true } }), { trimStart: 1, trimEnd: 20 }), progress: { on: true, color: "#ffffff" } }, { duration: 25 });
const tl = timeline(e, words, energy);
const graph = filterGraph(e, { width: 1280, height: 720 }, null, { audio: { source: true, background: false }, tl });
console.log("cuts:", JSON.stringify(tl.cuts), "length:", tl.length);
console.log("audio part of graph:", graph.split(";").filter(p => p.includes(":a]") || p.includes("aout")).join(" ; "));
const input = ["-ss", "1", "-t", "19", "-i", "stream.mp4"];
const audioOnly = (name, chain) => { const r = ff(["-loglevel", "error", ...input, "-filter_complex", "[0:a]" + chain + "[aout]", "-map", "[aout]", "-c:a", "aac", name + ".m4a"]); console.log(name.padEnd(22), dur(name + ".m4a", "a:0"), r.startsWith("FFMPEG FAILED") ? r : ""); };
const gone = "between(t,3.25,5.75)";
audioOnly("A-current", `asetpts=N/SR/TB,aselect='not(${gone})',asetpts=N/SR/TB,aresample=48000`);
audioOnly("B-old", `aselect='not(${gone})',asetpts=N/SR/TB,aresample=48000`);
audioOnly("C-no-resample", `aselect='not(${gone})',asetpts=N/SR/TB`);
audioOnly("D-atrim-concat", `asplit=2[a0][a1];[a0]atrim=end=3.25,asetpts=PTS-STARTPTS[s0];[a1]atrim=start=5.75,asetpts=PTS-STARTPTS[s1];[s0][s1]concat=n=2:v=0:a=1`);
audioOnly("E-aselect-only", `aselect='not(${gone})'`);
console.log("frames seen by aselect (first 4, and around 3.25s):");
const info = ff(["-loglevel", "info", ...input, "-filter_complex", "[0:a]ashowinfo[aout]", "-map", "[aout]", "-t", "6", "-f", "null", "-"]);
const lines = info.split("\n").filter(l => l.includes("pts_time"));
console.log([...lines.slice(0, 4), ...lines.filter(l => / pts_time:(3\.[0-9]|5\.[6-9])/.test(l)).slice(0, 4)].map(l => l.replace(/^.*\] /, "").slice(0, 160)).join("\n") || ("no ashowinfo lines; stderr tail: " + info.slice(-400)));
// The full graph as render.mjs runs it (no subtitles), picture and sound.
const r = ff(["-loglevel", "error", ...input, "-filter_complex", graph, "-map", "[vout]", ...(graph.includes("[aout]") ? ["-map", "[aout]"] : ["-map", "0:a?"]),
  "-c:v", "libx264", "-preset", "veryfast", "-r", "30", "-c:a", "aac", "-movflags", "+faststart", "full.mp4"]);
console.log("full render: video", dur("full.mp4", "v:0"), "audio", dur("full.mp4", "a:0"), "file", dur("full.mp4"), r.startsWith("FFMPEG FAILED") ? r : "");
