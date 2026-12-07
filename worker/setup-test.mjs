// Setup test (Connect worker → Test my setup, lib/setup-test.mjs): records about 30 seconds of a live channel, makes one
// clip from it with the same steps a real clip takes (processWindow: loudness, transcription, render), and uploads it,
// reporting each step to the dashboard as it goes. Nothing is added to the clip library.
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { channelUrl } from "./core.mjs";
import { probeLive, processWindow, streamlink } from "./media.mjs";
import { Recorder } from "./recorder.mjs";

// The steps, in the order the dashboard shows them (lib/setup-test.mjs SETUP_STEPS; tests/setup-test.test.mjs checks
// they match). The worker ships without lib/, so they're listed here too.
export const STEP_KEYS = ["live", "record", "transcribe", "render", "upload"];
export const RECORD_SECONDS = 32;
// Streamlink can take a while to start a stream; give up if 30 seconds of footage hasn't arrived by then.
const RECORD_LIMIT_MS = 120_000;
// A clip needs at least this much footage (processWindow refuses shorter exact picks).
const MIN_SECONDS = 16;

class Replaced extends Error {}
const wait = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); reject(new Error("Cancelled")); }, { once: true });
});

/**
 * Runs one test. `api(path, init)` is the worker's authorised fetch to the dashboard; `settings` its latest config.
 * Resolves when the test is finished (passed or failed); it never throws.
 */
export async function runSetupTest(test, { api, settings, dataDir, signal = new AbortController().signal, log = console }) {
  const steps = STEP_KEYS.map(key => ({ key, state: "waiting" }));
  const dir = join(dataDir, "setup-test");
  const send = async (state, error = null, clipSeconds = null) => {
    try {
      const r = await api("/api/worker/setup-test", { method: "POST", body: JSON.stringify({ id: test.id, state, steps, error, clipSeconds }) });
      if (r.status === 410) throw new Replaced();
    } catch (e) { if (e instanceof Replaced) throw e; log.warn("Setup test report failed:", e.message); }
  };
  let current = null, startedAt = 0;
  const begin = async key => { current = steps.find(s => s.key === key); current.state = "running"; startedAt = Date.now(); await send("running"); };
  const pass = (detail, step = current) => { step.state = "ok"; step.seconds = (Date.now() - startedAt) / 1000; if (detail) step.detail = detail; };
  const fail = async message => {
    if (current && current.state === "running") { current.state = "failed"; current.detail = message; current.seconds = (Date.now() - startedAt) / 1000; }
    for (const s of steps) if (s.state === "waiting") s.state = "skipped";
    await send("failed", message).catch(() => {});
  };

  let recorder = null;
  // A step can run for minutes (transcription on a slow PC), so the dashboard hears from the test every minute; without
  // it a long step would read as a stopped test (lib/setup-test.mjs STALE_MS).
  let finished = false;
  const heartbeat = setInterval(() => { if (!finished) void send("running").catch(() => {}); }, 60_000);
  try {
    await rm(dir, { recursive: true, force: true });
    log.log("Setup test: checking", test.url);

    await begin("live");
    const probe = await probeLive(test.url, signal);
    if (probe.status === "offline") throw new Error("That channel isn't live right now. Pick one that is live and try again.");
    if (probe.status === "locked") throw new Error("That TikTok LIVE can't be watched signed out, so it can't be recorded. Try another channel.");
    if (probe.status !== "live") throw new Error("Couldn't check the channel: " + (probe.message ?? "no answer from streamlink") + ". Is streamlink installed?");
    pass(probe.title ? "Live: " + probe.title.slice(0, 120) : null);

    await begin("record");
    const until = Date.now() + RECORD_LIMIT_MS;
    // A start that fails before any footage (a timeout reaching the platform) is tried once more: one network hiccup
    // shouldn't fail the whole test. The recorder itself only resumes after a leg that recorded something.
    for (let attempt = 1; ; attempt++) {
      recorder = new Recorder(channelUrl(test.url), join(dir, "segments"), { bufferSeconds: 120, streamlink });
      await recorder.start();
      while (recorder.buffered() < RECORD_SECONDS && !recorder.ended && Date.now() < until) { await wait(1000, signal); await recorder.poll(); }
      if (!(recorder.ended && recorder.buffered() === 0 && attempt < 2 && Date.now() < until - 30_000)) break;
      log.warn("Setup test: recording didn't start (" + (recorder.error ?? "no footage") + "); trying once more.");
      current.detail = "First try failed (" + String(recorder.error ?? "no footage").slice(0, 120) + "); trying again";
      await recorder.stop(); recorder = null;
      await send("running");
    }
    await recorder.flush();
    const got = recorder.buffered();
    if (got < MIN_SECONDS) throw new Error(recorder.error ? "Recording failed: " + recorder.error : "Only " + Math.round(got) + " seconds were recorded in 2 minutes. The connection may be too slow, or ffmpeg isn't working.");
    const raw = join(dir, "window.m2t"), first = recorder.segments[0].startMs, last = recorder.latestMs();
    await recorder.extract(first, last, raw, signal);
    await recorder.stop(); recorder = null;
    pass(Math.round(got) + " seconds recorded");

    // Transcription and the render happen inside processWindow; its steps move ours on.
    await begin("transcribe");
    const transcribe = current, render = steps.find(s => s.key === "render");
    const onStep = name => {
      if (name === "transcription" && transcribe.state === "running") { pass(null, transcribe); render.state = "running"; startedAt = Date.now(); current = render; void send("running").catch(() => {}); }
    };
    const result = await processWindow(raw, {
      settings: { ...settings, duration: Math.min(30, Math.floor(got)) },
      text: { transcribe: true, subtitles: true, hook: false }, style: settings?.style ?? null,
      exact: true, focusFrom: 0, focusTo: got, autoHooks: false, onStep,
    }, join(dir, "clip"), signal);
    if (transcribe.state === "running") pass(null, transcribe);
    // Transcription failing doesn't stop the clip (it's made without subtitles), but the test says so.
    if (result.noSubtitles) { transcribe.state = "failed"; transcribe.detail = "Made without subtitles: " + result.noSubtitles; }
    else transcribe.detail = transcribe.detail ?? "Subtitles made";
    const clipSeconds = Math.round((result.end - result.start) * 10) / 10;
    current = render; pass(clipSeconds + " second clip");

    await begin("upload");
    const bytes = await readFile(join(dir, "clip", "clip.mp4"));
    const up = await api("/api/worker/setup-test/file", { method: "PUT", timeout: 120_000, headers: { "content-type": "video/mp4", "x-setup-test": test.id }, body: bytes });
    if (up.status === 410) throw new Replaced();
    if (!up.ok) throw new Error("Upload failed: " + ((await up.json().catch(() => null))?.error ?? "HTTP " + up.status));
    pass(Math.round(bytes.length / 1024 / 1024 * 10) / 10 + " MB");

    await send("done", result.noSubtitles ? "The clip was made, but without subtitles: " + result.noSubtitles : null, clipSeconds);
    log.log("Setup test passed:", clipSeconds + "s clip from", test.url);
  } catch (error) {
    if (error instanceof Replaced) log.log("Setup test replaced from the dashboard; stopped.");
    else { log.warn("Setup test failed:", error.message); await fail(signal?.aborted ? "The worker stopped during the test. Try again." : error.message).catch(() => {}); }
  } finally {
    finished = true; clearInterval(heartbeat);
    await recorder?.stop().catch(() => {});
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
