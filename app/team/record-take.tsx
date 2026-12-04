"use client";
// Records a reaction take in the browser: the clip plays from the start while the camera (or just the microphone)
// records, so the take lines up with the clip from its first second. The take goes to /api/team/takes; the owner can
// lay it over the clip in the editor (Extras → Reaction).
import { useEffect, useRef, useState } from "react";
import { Camera, Circle, Loader2, Mic, RotateCcw, Square, Upload, X } from "lucide-react";
import { readJson } from "../../lib/read-json.mjs";

type Phase = "idle" | "ready" | "countdown" | "recording" | "done" | "saving";
const VIDEO_TYPES = ["video/webm;codecs=vp8,opus", "video/webm", "video/mp4"], AUDIO_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
const pickType = (list: string[]) => typeof MediaRecorder === "undefined" ? null : list.find(t => MediaRecorder.isTypeSupported(t)) ?? null;

export function RecordTake({ clipSrc, clipId, workspace, duration, onClose, onSaved }: { clipSrc: string; clipId: string; workspace: string | null; duration: number; onClose: () => void; onSaved: (message: string) => void }) {
  const [mode, setMode] = useState<"camera" | "voice">("camera"), [phase, setPhase] = useState<Phase>("idle"), [error, setError] = useState(""), [count, setCount] = useState(3);
  const [take, setTake] = useState<{ blob: Blob; url: string; seconds: number; type: string } | null>(null);
  const stream = useRef<MediaStream | null>(null), recorder = useRef<MediaRecorder | null>(null), chunks = useRef<Blob[]>([]), started = useRef(0);
  const self = useRef<HTMLVideoElement>(null), clip = useRef<HTMLVideoElement>(null);

  const stopStream = () => { stream.current?.getTracks().forEach(t => t.stop()); stream.current = null; };
  useEffect(() => () => { stopStream(); if (recorder.current?.state === "recording") recorder.current.stop(); }, []);
  useEffect(() => () => { if (take) URL.revokeObjectURL(take.url); }, [take]);

  const open = async () => {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia) { setError("This browser can't record. Try Chrome, Edge or Firefox."); return; }
    try {
      stopStream();
      // Echo cancellation keeps the clip's own sound (from the speakers) out of the take; headphones are better still.
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: mode === "camera" ? { facingMode: "user", width: { ideal: 720 }, height: { ideal: 720 } } : false });
      if (self.current && mode === "camera") { self.current.srcObject = stream.current; await self.current.play().catch(() => {}); }
      setPhase("ready");
    } catch (e) {
      const name = (e as DOMException)?.name;
      setError(name === "NotAllowedError" ? "Allow the " + (mode === "camera" ? "camera and microphone" : "microphone") + " in the browser's address bar, then try again." : name === "NotFoundError" ? "No " + (mode === "camera" ? "camera" : "microphone") + " found." : "Couldn't start the " + (mode === "camera" ? "camera" : "microphone") + ".");
    }
  };

  const record = () => {
    const s = stream.current, v = clip.current;
    if (!s || !v) return;
    const type = pickType(mode === "camera" ? VIDEO_TYPES : AUDIO_TYPES);
    if (!type) { setError("This browser can't record in a format ClipFlow uses. Try Chrome, Edge or Firefox."); return; }
    setPhase("countdown"); setCount(3);
    let n = 3;
    const tick = window.setInterval(() => {
      n -= 1; setCount(n);
      if (n > 0) return;
      window.clearInterval(tick);
      chunks.current = [];
      const r = new MediaRecorder(s, { mimeType: type, videoBitsPerSecond: 1_500_000, audioBitsPerSecond: 128_000 });
      r.ondataavailable = e => { if (e.data.size) chunks.current.push(e.data); };
      r.onstop = () => {
        const blob = new Blob(chunks.current, { type: type.split(";")[0] });
        setTake({ blob, url: URL.createObjectURL(blob), seconds: Math.min(duration + 5, (performance.now() - started.current) / 1000), type: type.split(";")[0] });
        setPhase("done");
        v.pause();
      };
      recorder.current = r;
      v.currentTime = 0; v.muted = false;
      void v.play();
      r.start(1000); started.current = performance.now();
      setPhase("recording");
    }, 1000);
  };
  const stop = () => { if (recorder.current?.state === "recording") recorder.current.stop(); };
  const retake = () => { setTake(null); setPhase(stream.current ? "ready" : "idle"); };

  const save = async () => {
    if (!take) return;
    setPhase("saving"); setError("");
    try {
      const q = new URLSearchParams({ clip: clipId, duration: String(Math.max(1, Math.round(take.seconds * 10) / 10)), video: take.type.startsWith("video/") ? "1" : "0", ...(workspace && { w: workspace }) });
      const response = await fetch("/api/team/takes?" + q, { method: "POST", headers: { "Content-Type": take.type }, body: take.blob });
      const body = await readJson<{ message?: string; error?: string }>(response).catch((e: Error) => ({ error: e.message }) as { message?: string; error?: string });
      if (!response.ok) throw new Error(body.error || "Couldn't save the take.");
      stopStream();
      onSaved(body.message ?? "Take saved.");
    } catch (e) { setError((e as Error).message); setPhase("done"); }
  };

  return <div className="take-recorder" role="dialog" aria-label="Record a reaction">
    <div className="modal-top"><span className="eyebrow">Record a reaction</span><button className="icon-button" aria-label="Close" onClick={() => { stop(); stopStream(); onClose(); }}><X size={18} /></button></div>
    <p className="muted take-hint">The clip plays from the start while you record, so your reaction lines up with it. Use headphones if you can, so the clip&apos;s sound stays out of your take.</p>
    {phase === "idle" && <div className="segmented take-mode" role="radiogroup" aria-label="What to record">
      <button type="button" role="radio" aria-checked={mode === "camera"} className={mode === "camera" ? "active" : ""} onClick={() => setMode("camera")}><Camera size={14} />Camera and voice</button>
      <button type="button" role="radio" aria-checked={mode === "voice"} className={mode === "voice" ? "active" : ""} onClick={() => setMode("voice")}><Mic size={14} />Voice only</button>
    </div>}
    <div className="take-stage">
      <video ref={clip} src={clipSrc} playsInline preload="auto" className="take-clip" onEnded={stop} controls={phase !== "recording" && phase !== "countdown"} />
      {mode === "camera" && <video ref={self} muted playsInline className={"take-self" + (phase === "idle" ? " off" : "") + (take ? " hidden" : "")} aria-label="Your camera" />}
      {take && (take.type.startsWith("video/") ? <video src={take.url} controls playsInline className="take-self review" aria-label="Your take" /> : <audio src={take.url} controls className="take-audio" aria-label="Your take" />)}
      {phase === "countdown" && <span className="take-count" aria-live="assertive">{count}</span>}
      {phase === "recording" && <span className="take-live"><Circle size={10} fill="currentColor" />Recording</span>}
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="modal-actions">
      {phase === "idle" && <button className="primary" onClick={() => void open()}>{mode === "camera" ? <Camera size={15} /> : <Mic size={15} />}Turn on {mode === "camera" ? "camera" : "microphone"}</button>}
      {phase === "ready" && <button className="primary" onClick={record}><Circle size={14} fill="currentColor" />Start recording</button>}
      {phase === "recording" && <button className="danger" onClick={stop}><Square size={14} />Stop</button>}
      {(phase === "done" || phase === "saving") && <>
        <button className="secondary" disabled={phase === "saving"} onClick={retake}><RotateCcw size={14} />Record again</button>
        <button className="primary" disabled={phase === "saving"} onClick={() => void save()}>{phase === "saving" ? <Loader2 className="spin" size={15} /> : <Upload size={15} />}Save take</button>
      </>}
    </div>
  </div>;
}
