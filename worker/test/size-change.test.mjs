// A source whose resolution drops part-way (TikTok does: 960x1920 to 360x654) still renders with a facecam layout:
// clip 7422a388 failed every re-render on 28 Nov because the webcam crop was measured at the first size.
// Needs ffmpeg on the PATH (the worker needs it anyway); skipped without it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderClip, videoInfo } from "../render.mjs";
import { defaultEdit, normalizeStyle } from "../edit.mjs";

const hasFfmpeg = (() => { try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); return true; } catch { return false; } })();

test("a stream that changes size mid-way renders with a facecam corner and a facecam split", { skip: !hasFfmpeg && "ffmpeg not installed" }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "clipflow-size-"));
  try {
    const part = (name, size) => { const f = join(dir, name); execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", `testsrc2=s=${size}:d=3:r=30`, "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-f", "mpegts", f]); return f; };
    const big = part("a.ts", "640x1280"), small = part("b.ts", "240x436"), stream = join(dir, "stream.ts");
    execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", `concat:${big}|${small}`, "-c", "copy", stream]);
    const info = await videoInfo(stream, AbortSignal.timeout(30_000));
    assert.deepEqual([info.width, info.height], [640, 1280], "probed at the size it starts with");
    // A webcam box low in the picture: in source pixels it reaches far past the small size's 240x436.
    const box = { x: 0.05, y: 0.55, w: 0.6, h: 0.3 };
    for (const mode of ["pip", "cam"]) {
      const edit = defaultEdit(normalizeStyle({ frame: { mode, facecam: { box } }, captions: { on: false } }), { trimStart: 0.5, trimEnd: 5.5 });
      const out = join(dir, mode + ".mp4");
      await renderClip(stream, { edit, words: [], width: info.width, height: info.height }, out, AbortSignal.timeout(180_000));
      const made = await videoInfo(out, AbortSignal.timeout(30_000));
      assert.deepEqual([made.width, made.height], [720, 1280], mode + " clip size");
      assert.ok(made.duration > 4.5, mode + " runs past the size change: " + made.duration);
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});
