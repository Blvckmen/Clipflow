"use client";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Check, Clock3, Loader2, Minus } from "lucide-react";
import { apiFetch, readJson } from "../lib/read-json.mjs";
import { SETUP_STEPS } from "../lib/setup-test.mjs";

// Connect worker → 3. Test your setup (lib/setup-test.mjs): the PC records about 30 seconds of a live channel and makes
// one clip, step by step, so a new customer knows it works before a real stream. Polls while the test runs.
type Step = { key: string; state: "waiting" | "running" | "ok" | "failed" | "skipped"; detail?: string; seconds?: number };
type Test = { id: string; url: string; state: "queued" | "running" | "done" | "failed"; steps: Step[]; error: string | null; clipSeconds: number | null; updatedAt: string };
const LABELS = Object.fromEntries(SETUP_STEPS) as Record<string, string>;
const ICONS = { waiting: <Clock3 size={14}/>, running: <Loader2 size={14} className="spin"/>, ok: <Check size={14}/>, failed: <AlertTriangle size={14}/>, skipped: <Minus size={14}/> };

export function SetupTestPanel({ channels, paired }: { channels: string[]; paired: boolean }) {
  const [test, setTest] = useState<Test | null>(null);
  const [url, setUrl] = useState(channels[0] ?? "");
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { const r = await readJson<{ test: Test | null; error?: string }>(await apiFetch("/api/setup-test", { cache: "no-store" })); setTest(r.test); }
    catch (e) { setError((e as Error).message); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- fetches on mount; its state changes land after the request, not synchronously in the effect
  useEffect(() => { void load(); }, [load]);
  const open = test?.state === "queued" || test?.state === "running";
  useEffect(() => { if (!open) return; const t = setInterval(() => void load(), 3000); return () => clearInterval(t); }, [open, load]);
  const start = async () => {
    setBusy(true); setError(null);
    try {
      const response = await apiFetch("/api/setup-test", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url }) });
      const r = await readJson<{ test?: Test; error?: string }>(response);
      if (!response.ok) throw new Error(r.error ?? "Couldn't start the test.");
      setTest(r.test ?? null);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return <div className="form-body pair-box setup-test">
    <strong>3. Test your setup</strong>
    <small>Pick a channel that&apos;s live right now. Your PC records about 30 seconds, makes one clip with subtitles and uploads it. It takes a few minutes and isn&apos;t added to your clips.</small>
    <input list="setup-test-channels" data-emoji="off" aria-label="Channel to test" placeholder="https://twitch.tv/somebody-live" value={url} onChange={e => setUrl(e.target.value)} disabled={open}/>
    <datalist id="setup-test-channels">{channels.map(c => <option key={c} value={c}/>)}</datalist>
    <button className="secondary" disabled={busy || open || !paired || !url.trim()} onClick={() => void start()}>{open ? "Testing…" : test ? "Test again" : "Test my setup"}</button>
    {!paired && <small>Pair this PC first.</small>}
    {error && <div className="error" role="alert">{error}</div>}
    {test && <>
      {test.state === "queued" && <small>Waiting for your PC to pick it up (it checks in about once a minute).</small>}
      <ol className="setup-steps">{test.steps.map(s => <li key={s.key} className={s.state}>
        {ICONS[s.state]}<span>{LABELS[s.key] ?? s.key}{s.detail && <small>{s.detail}</small>}</span>{s.seconds != null && <small className="setup-time">{Math.round(s.seconds)}s</small>}
      </li>)}</ol>
      {test.state === "done" && <div className="subtle-note" role="status"><strong>Your setup works.</strong> {test.error ?? "Recording, subtitles, the render and the upload all ran on your PC."}</div>}
      {test.state === "failed" && test.error && <div className="error" role="status">{test.error}</div>}
      {test.state === "done" && <video className="setup-clip" controls preload="metadata" src={"/api/setup-test/file?v=" + test.id}/>}
    </>}
  </div>;
}
