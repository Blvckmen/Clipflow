// Reaction takes laid over a finished clip (team review): edit.reaction checks, the corner box, and real ffmpeg runs of
// every layout with a browser-style WebM take (VP8 + Opus) that starts late and ends early. The ffmpeg runs are skipped
// without ffmpeg on the PATH.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, copyFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REACTION_DEFAULT, cornerBox, normalizeReaction, reactionGraph } from "../reaction-edit.mjs";
import { applyReaction } from "../reaction.mjs";
import { hasAudio, videoInfo } from "../render.mjs";
import { defaultEdit, defaultStyle, normalizeEdit } from "../edit.mjs";

const TAKE = "0b7c8a3e-1f2d-4c5b-9a8e-7d6c5b4a3f21";
const hasFfmpeg = (() => { try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); return true; } catch { return false; } })();

test("normalizeReaction fills defaults and refuses bad values", () => {
  assert.equal(normalizeReaction(null), null);
  assert.deepEqual(normalizeReaction({ take: TAKE }), { take: TAKE, ...REACTION_DEFAULT });
  assert.equal(normalizeReaction({ take: TAKE, layout: "split", mirror: false }).layout, "split");
  assert.throws(() => normalizeReaction({ take: "../etc" }), /take/);
  assert.throws(() => normalizeReaction({ take: TAKE, layout: "pip" }), /invalid/);
  assert.throws(() => normalizeReaction({ take: TAKE, size: 0.9 }), /size/);
  assert.throws(() => normalizeReaction({ take: TAKE, volume: -1 }), /volume/);
});

test("normalizeEdit keeps a reaction and reports a bad one as an edit error", () => {
  const base = defaultEdit(defaultStyle(), { trimStart: 0, trimEnd: 10 });
  assert.equal(normalizeEdit({ ...base, reaction: { take: TAKE, corner: "tl" } }, { duration: 20 }).reaction.corner, "tl");
  assert.equal(normalizeEdit(base, { duration: 20 }).reaction, undefined);
  assert.throws(() => normalizeEdit({ ...base, reaction: { take: "nope" } }, { duration: 20 }), e => e.name === "EditError" || /take/.test(e.message));
});

test("the corner camera stays inside the frame and above the bottom bar", () => {
  for (const corner of ["tl", "tr", "bl", "br"]) {
    const r = { ...REACTION_DEFAULT, corner, size: 0.5 }, b = cornerBox(r, 720, 1280);
    assert.ok(b.x >= 0 && b.x + b.side <= 720 && b.y >= 0 && b.y + b.side <= 1280 * 0.82, corner);
    assert.equal(b.side % 2, 0);
  }
});

test("voice only keeps the picture, and no sound means nothing to mix", () => {
  const r = { ...REACTION_DEFAULT, take: TAKE, layout: "voice" };
  const g = reactionGraph(r, { W: 720, H: 1280, length: 10, clipAudio: true, takeAudio: true, takeVideo: true });
  assert.equal(g.video, null);
  assert.equal(g.audio, "[aout]");
  const silent = reactionGraph(r, { W: 720, H: 1280, length: 10, clipAudio: true, takeAudio: false, takeVideo: true });
  assert.equal(silent.audio, "0:a");
});

test("every layout renders with a late, short WebM take", { skip: !hasFfmpeg && "ffmpeg not installed" }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "clipflow-reaction-"));
  const ff = args => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args]);
  try {
    const clip = join(dir, "clip.mp4"), take = join(dir, "take.webm"), voice = join(dir, "voice.webm");
    ff(["-f", "lavfi", "-i", "testsrc2=s=720x1280:d=6:r=30", "-f", "lavfi", "-i", "sine=f=440:d=6", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", clip]);
    ff(["-f", "lavfi", "-i", "testsrc=s=640x480:d=3:r=24", "-f", "lavfi", "-i", "sine=f=880:d=3", "-c:v", "libvpx", "-b:v", "500k", "-c:a", "libopus", take]);
    ff(["-f", "lavfi", "-i", "sine=f=660:d=3", "-c:a", "libopus", voice]);
    const cases = [
      ["corner circle", take, { layout: "corner", shape: "circle" }],
      ["corner box", take, { layout: "corner", shape: "box", corner: "tl" }],
      ["split", take, { layout: "split" }],
      ["voice", take, { layout: "voice" }],
      ["corner with a voice-only take", voice, { layout: "corner" }],
    ];
    for (const [name, file, opts] of cases) {
      const out = join(dir, name.replace(/\W+/g, "-") + ".mp4");
      await copyFile(clip, out);
      const reaction = normalizeReaction({ take: TAKE, offset: 1.5, ...opts });
      const made = await applyReaction(out, file, reaction, { length: 6 }, AbortSignal.timeout(120_000));
      assert.ok(made && made.size > 1024, name + " wrote a file");
      const info = await videoInfo(out, AbortSignal.timeout(30_000));
      assert.deepEqual([info.width, info.height], [720, 1280], name + " keeps the clip's size");
      assert.ok(info.duration > 5.5 && info.duration < 6.6, name + " keeps the clip's length: " + info.duration);
      assert.ok(await hasAudio(out, AbortSignal.timeout(30_000)), name + " has sound");
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});
