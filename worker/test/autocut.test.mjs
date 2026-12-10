import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeMontage, ownerStreamer, shotArgs } from "../autocut.mjs";
import { jobRank, pickJob } from "../triggers.mjs";
import { validateControl } from "../core.mjs";

test("shotArgs cuts the range at the montage's size, fades only when asked, and makes silence without audio", () => {
  const plain = shotArgs("in.mp4", "out.mp4", { start: 6, end: 10.5, width: 1280, height: 720 }).join(" ");
  assert.match(plain, /-ss 6\.000 -t 4\.500 -i in\.mp4/);
  assert.match(plain, /scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720/);
  assert.doesNotMatch(plain, /fade=/);
  assert.match(plain, /\[0:a\]aresample=48000,apad,atrim=0:4\.500/);
  assert.doesNotMatch(plain, /anullsrc/);
  const faded = shotArgs("in.mp4", "out.mp4", { start: 0, end: 3, fade: true, audio: false, width: 853, height: 480 }).join(" ");
  assert.match(faded, /fade=t=in:st=0:d=0\.25,fade=t=out:st=2\.750/);
  assert.match(faded, /afade=t=out:st=2\.750/);
  assert.match(faded, /anullsrc=r=48000:cl=stereo/);
  assert.match(faded, /\[1:a\]aresample/);
  assert.match(faded, /scale=854:480/, "sizes are even");
});

test("ownerStreamer: the streamer with the most shots, the first of them on a tie", () => {
  const map = { a: "s1", b: "s2", c: "s2" };
  assert.equal(ownerStreamer([{ clip: "a" }, { clip: "b" }, { clip: "c" }], map), "s2");
  assert.equal(ownerStreamer([{ clip: "a" }, { clip: "b" }], map), "s1");
  assert.equal(ownerStreamer([{ clip: "x" }, { clip: "b" }], map), "s2", "unknown clips don't count");
  assert.equal(ownerStreamer([{ clip: "x" }], map), null);
});

test("a montage's building step waits behind live clips; the clip it becomes goes before chat spikes", () => {
  assert.equal(jobRank({ kind: "autocut" }), jobRank({ kind: "highlight" }));
  assert.equal(pickJob([{ id: "m", kind: "autocut" }, { id: "spike", reason: "chat", strength: 9 }]).id, "spike");
  assert.equal(pickJob([{ id: "spike", reason: "chat", strength: 30 }, { id: "ac", reason: "autocut" }]).id, "ac");
});

test("validateControl accepts AutoCut montages and refuses malformed ones", () => {
  const base = { control: "running", duration: 45, dailyLimit: 5, captions: true, streamers: [] };
  const clip = "22222222-2222-4222-8222-222222222222";
  const a = { id: "11111111-1111-4111-8111-111111111111", options: { mode: "montage" }, shots: [{ clip, start: 6, end: 10 }], streamers: { [clip]: "33333333-3333-4333-8333-333333333333" } };
  assert.deepEqual(validateControl({ ...base }).autocuts, [], "older dashboards send none");
  assert.equal(validateControl({ ...base, autocuts: [a] }).autocuts.length, 1);
  assert.throws(() => validateControl({ ...base, autocuts: [{ ...a, shots: [{ clip, start: 10, end: 6 }] }] }));
  assert.throws(() => validateControl({ ...base, autocuts: [{ ...a, shots: [] }] }));
  assert.throws(() => validateControl({ ...base, autocuts: [{ ...a, streamers: null }] }));
});

const ffmpeg = (() => { try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); return true; } catch { return false; } })();
test("makeMontage joins shots of two sources at the first one's size", { skip: !ffmpeg && "ffmpeg not installed" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "autocut-"));
  try {
    const a = join(dir, "a.mp4"), b = join(dir, "b.mp4");
    execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=640x360:rate=30:duration=4", "-f", "lavfi", "-i", "sine=frequency=440:duration=4", "-shortest", "-pix_fmt", "yuv420p", a]);
    execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=360x640:rate=25:duration=4", "-pix_fmt", "yuv420p", b]);
    const out = join(dir, "montage.mp4");
    const r = await makeMontage([{ source: a, start: 0.5, end: 2 }, { source: b, start: 1, end: 3.5 }, { source: a, start: 2, end: 3 }], out, { dir, fade: true });
    assert.equal(r.width, 640);
    assert.equal(r.height, 360);
    assert.ok(Math.abs(r.duration - 5) < 0.2, "duration " + r.duration);
    const ts = await makeMontage([{ source: a, start: 0, end: 2 }, { source: b, start: 0, end: 2 }], join(dir, "window.m2t"), { dir });
    assert.ok(Math.abs(ts.duration - 4) < 0.2, "as a raw window too: " + ts.duration);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
