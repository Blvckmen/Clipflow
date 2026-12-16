// Transcription without reloading Whisper for every clip: one long-running `captions.py serve` process keeps each
// model it has used loaded and takes one request per line. Starting Python and loading the "small" model was a fixed
// cost on every clip. The process exits after IDLE_MS without work (freeing about 1 GB), is stopped when a request is
// cancelled or runs too long (a Whisper run can't be interrupted otherwise), and a request it can't serve (it failed
// to start, or crashed) is run the old way, in a process of its own. WHISPER_SERVER=off always uses the old way.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { command } from "./process.mjs";

const script = fileURLToPath(new URL("./captions.py", import.meta.url));
const IDLE_MS = 30 * 60_000;
let server = null;  // { child, pending: Map<id, { resolve, reject }>, buffer, idle }
let seq = 0;
// The model used when a caller doesn't name one: Settings → This PC "Transcription quality" (core.mjs workerTuning),
// set by main.mjs with every settings load, so a change applies from the next clip without a restart.
let defaultModel = process.env.WHISPER_MODEL || "small";
export function setWhisperModel(name) { if (typeof name === "string" && name) defaultModel = name; }
// Speech language (Settings → This PC): "en" tells Whisper the speech is English instead of letting it guess; null
// lets it detect. Set the same way as the model.
let defaultLanguage = process.env.WHISPER_LANGUAGE || null;
export function setWhisperLanguage(code) { defaultLanguage = typeof code === "string" && /^[a-z]{2}$/.test(code) ? code : null; }

function stopServer(reason) {
  const s = server;
  if (!s) return;
  server = null;
  clearTimeout(s.idle);
  try { s.child.kill(); } catch { /* already gone */ }
  for (const { reject } of s.pending.values()) reject(new Error(reason));
  s.pending.clear();
}

function startServer(python) {
  const child = spawn(python, [script, "serve"], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const s = { child, pending: new Map(), buffer: "", idle: null };
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", chunk => {
    s.buffer += chunk;
    let at;
    while ((at = s.buffer.indexOf("\n")) >= 0) {
      const line = s.buffer.slice(0, at).trim();
      s.buffer = s.buffer.slice(at + 1);
      if (!line) continue;
      let reply;
      try { reply = JSON.parse(line); } catch { continue; }
      const waiting = s.pending.get(reply.id);
      if (!waiting) continue;
      s.pending.delete(reply.id);
      if (reply.ok) waiting.resolve(); else waiting.reject(new Error(String(reply.error ?? "transcription failed").slice(0, 300)));
    }
  });
  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", d => { stderr = (stderr + d).slice(-2000); });
  child.on("error", error => { if (server === s) stopServer("transcriber could not start (" + error.message + ")"); });
  child.on("exit", code => { if (server === s) stopServer("transcriber stopped (exit " + code + ")" + (stderr.trim() ? ": " + stderr.trim().split("\n").pop() : "")); });
  return s;
}

// One request at a time is sent to the process, in order, each timed from when it's sent. They used to be written all at
// once while the process works through them one by one, so each one's timer also ran while it waited: behind a
// recording's transcription (up to an hour) or a few clips (about 2 minutes each), a clip "timed out", and stopping
// the process for it failed every other request with it (3 clips lost 24-25 Nov). A request cancelled while it waits
// leaves the line without holding up the ones behind it.
export function oneAtATime() {
  let line = Promise.resolve();
  return async function take(signal) {
    const before = line;
    let release;
    line = new Promise(resolve => { release = resolve; });
    try {
      await new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(new Error("Cancelled"));
        const abort = () => reject(new Error("Cancelled"));
        signal?.addEventListener("abort", abort, { once: true });
        before.then(() => { signal?.removeEventListener("abort", abort); resolve(); });
      });
    } catch (error) { before.then(release); throw error; }
    return release;
  };
}
const turn = oneAtATime();

// The hint cut to 200 characters without splitting an emoji (slice() counts UTF-16 halves, and stream titles are full
// of emoji), and with any half already on its own replaced: Whisper's tokenizer refuses a lone half.
export const hintText = hint => [...String(hint ?? "")].slice(0, 200).join("").toWellFormed();

// Keeping up when the PC is busy. Whisper runs on the CPU, which a busy stream shares with recording, rendering and the
// local AI: in late November (n3on, 2xrakai) each clip's transcription took longer than the last (2, 3, 6, 9 minutes)
// until one passed the 10-minute limit. After a transcription slower than SLOW_MS (or one that timed out), clips use the
// faster BUSY_MODEL for the next BUSY_MS; each slow one extends that. Only when the model wasn't chosen by the caller.
export const SLOW_MS = 4 * 60_000, BUSY_MS = 30 * 60_000, BUSY_MODEL = "base";
const QUICKER = ["tiny", "tiny.en", "base", "base.en"];
let busyUntil = 0;
/** The model for a clip: the setting, or BUSY_MODEL while the PC is busy (never a slower one than the setting). */
export function clipModel(now = Date.now(), setting = defaultModel) { return now < busyUntil && !QUICKER.includes(setting) ? BUSY_MODEL : setting; }
/** Records how long a transcription took (ms, or Infinity when it timed out). */
export function noteTranscription(ms, now = Date.now()) { if (ms > SLOW_MS) busyUntil = now + BUSY_MS; }
export const resetBusy = () => { busyUntil = 0; };

// Writes Whisper's words for `source` to `target` (captions.py's {"segments": [...]} JSON).
// model: a Whisper model name (clipModel() unless given); hint: names and titles to spell right.

export async function transcribe(source, target, { hint = "", model, language = defaultLanguage, python = process.env.PYTHON || "python", signal, timeout = 600_000 } = {}) {
  hint = hintText(hint);
  if (!model) {
    model = clipModel();
    if (model !== defaultModel) console.log("Transcribing with the faster " + model + " model while the PC is busy");
    const started = Date.now();
    try { const done = await pick(); noteTranscription(Date.now() - started); return done; }
    catch (error) { if (/timed out/.test(error.message)) noteTranscription(Infinity); throw error; }
  }
  return pick();
  async function pick() { return run(source, target, { hint, model, language, python, signal, timeout }); }
}

async function run(source, target, { hint, model, language, python, signal, timeout }) {
  const oneShot = () => command(python, [script, "words", source, target, hint], { signal, timeout, env: { ...process.env, WHISPER_MODEL: model, WHISPER_LANGUAGE: language ?? "" } }).done;
  if ((process.env.WHISPER_SERVER ?? "on").toLowerCase() === "off") return oneShot();
  if (signal?.aborted) throw new Error("Cancelled");
  const release = await turn(signal);
  try { return await sendOne(source, target, { hint, model, language, python, signal, timeout, oneShot }); }
  finally { release(); }
}

async function sendOne(source, target, { hint, model, language, python, signal, timeout, oneShot }) {
  if (signal?.aborted) throw new Error("Cancelled");
  server ??= startServer(python);
  const s = server, id = ++seq;
  clearTimeout(s.idle);
  const done = new Promise((resolve, reject) => s.pending.set(id, { resolve, reject }));
  // Cancelled or too slow: stop the process (the next request starts a fresh one).
  const timer = setTimeout(() => { if (s.pending.has(id)) stopServer("transcription timed out"); }, timeout);
  const abort = () => { if (s.pending.has(id)) stopServer("Cancelled"); };
  signal?.addEventListener("abort", abort, { once: true });
  try {
    s.child.stdin.write(JSON.stringify({ id, source, target, hint, model, language }) + "\n");
    await done;
  } catch (error) {
    if (signal?.aborted || /timed out/.test(error.message)) throw error;
    // The process couldn't do it (failed to start, or crashed): the old way, once.
    console.warn("Transcriber process failed (" + error.message + "); transcribing in a separate process");
    return oneShot();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
    if (server === s && !s.pending.size) s.idle = setTimeout(() => { if (server === s && !s.pending.size) stopServer("idle"); }, IDLE_MS);
  }
}

export function stopTranscriber() { stopServer("worker stopping"); }
