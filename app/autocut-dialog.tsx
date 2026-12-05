"use client";
// AutoCut (lib/autocut.mjs): the dialog opened from the library's selection bar. Pick a style, compare the two plans
// the site works out from the ticked clips, reorder the shots or leave a clip out, then Make montage queues it for the
// worker PC. Little text on purpose: chips and the shot strip say most of it.
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Loader2, Scissors, X } from "lucide-react";
import { ClipThumb } from "./clip-thumb";
import { AUTOCUT } from "../lib/autocut.mjs";

// duration: the clip's finished length, to offer only montage lengths its footage can fill without repeating itself.
type Thumb = { id: string; edit_rev: number; thumb_rev?: number | null; render_state: string | null; streamer: string | null; duration?: number };
type Shot = { clip: string; start: number; end: number };
type Plan = { shots: Shot[]; duration: number };
const MODES: Record<string, string> = { montage: "Montage", hype: "Hype", story: "Story", cinematic: "Cinematic" };
const PACES: Record<string, string> = { relaxed: "Relaxed", balanced: "Balanced", fast: "Fast" };
const TRANSITIONS: Record<string, string> = { cut: "Cuts", fade: "Fades" };

function Chips({ label, options, value, onChange, off = [] }: { label: string; options: Record<string, string>; value: string; onChange: (v: string) => void; off?: string[] }) {
  return <div className="ac-row" role="group" aria-label={label}><span className="ac-label">{label}</span>
    <div className="ac-chips">{Object.entries(options).map(([k, v]) => <button key={k} type="button" aria-pressed={value === k} disabled={off.includes(k)} title={off.includes(k) ? "Longer than these clips" : undefined} onClick={() => onChange(k)}>{v}</button>)}</div>
  </div>;
}

// The lengths too long for this footage (a clip is never repeated to fill one). Unknown durations don't limit anything.
const tooLong = (clips: Thumb[]) => { const total = clips.reduce((t, c) => t + (c.duration ?? Infinity), 0); return AUTOCUT.lengths.filter(n => n > total).map(String); };

// From the editor: `trim` plans one clip from the trim on screen (saved or not) instead of its saved one, and `more`
// (that streamer's other clips from around then) can be added with one button to make a montage instead.
export function AutocutDialog({ clips: given, onMade, trim, more = [] }: { clips: Thumb[]; onMade: (title: string) => void; trim?: { clip: string; start: number; end: number }; more?: Thumb[] }) {
  const [withMore, setWithMore] = useState(false);
  const clips = withMore ? [...given, ...more].slice(0, AUTOCUT.maxClips) : given;
  const fits = AUTOCUT.lengths.map(String).filter(n => !tooLong(clips).includes(n));
  const [mode, setMode] = useState("montage"), [chosen, setLength] = useState(fits.includes("30") ? "30" : fits.at(-1) ?? "15"), [pace, setPace] = useState("balanced"), [transition, setTransition] = useState("cut");
  const [left, setLeft] = useState<string[]>([]), [pick, setPick] = useState(0);
  const [result, setResult] = useState<{ key: string; plans?: Plan[]; error?: string } | null>(null);
  const [order, setOrder] = useState<{ key: string; pick: number; shots: Shot[] } | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const ids = clips.map(c => c.id).filter(id => !left.includes(id));
  // The chosen length, or the longest that fits once clips are left out.
  const off = tooLong(clips.filter(c => ids.includes(c.id)));
  const length = off.includes(chosen) ? AUTOCUT.lengths.map(String).filter(n => !off.includes(n)).at(-1) ?? "15" : chosen;
  const trimParam = trim && ids.includes(trim.clip) ? [trim.clip, trim.start, trim.end].join(",") : "";
  const key =[mode, length, pace, ids.join(","), trimParam].join("|");
  useEffect(() => {
    let live = true;
    const q = new URLSearchParams({ clips: ids.join(","), mode, length, pace, ...(trimParam && { trim: trimParam }) });
    fetch("/api/autocuts?" + q).then(async r => { const body = await r.json().catch(() => ({})) as { plans?: Plan[]; error?: string }; if (live) setResult({ key, ...(r.ok ? { plans: body.plans } : { error: body.error ?? "Couldn't plan this montage." }) }); })
      .catch(() => { if (live) setResult({ key, error: "Couldn't reach Clipflow." }); });
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- key covers ids, mode, length and pace
  const loading = result?.key !== key, plans = loading ? null : result?.plans ?? null;
  const shots = order && order.key === key && order.pick === pick ? order.shots : plans?.[pick]?.shots ?? [];
  // Not enough footage left to fill the length (a clip is never repeated): say so rather than fail on Make.
  const short = !!plans?.[pick] && Math.abs(plans[pick].duration - Number(length)) > 0.5;
  const thumb = (id: string) => clips.find(c => c.id === id);
  const move = (i: number, d: number) => { const next = [...shots]; [next[i], next[i + d]] = [next[i + d], next[i]]; setOrder({ key, pick, shots: next }); };
  const make = async () => {
    setBusy(true); setError("");
    try {
      const r = await fetch("/api/autocuts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ options: { mode, length: Number(length), pace, transition }, plan: { shots } }) });
      const body = await r.json().catch(() => ({})) as { title?: string; error?: string };
      if (!r.ok) throw new Error(body.error ?? "Couldn't start the montage.");
      onMade(body.title ?? "AutoCut");
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't start the montage."); }
    finally { setBusy(false); }
  };
  return <div className="ac">
    <h2><Scissors size={20} aria-hidden /> AutoCut</h2>
    <p className="muted">{ids.length === 1 ? "1 clip → a tighter " + length + "s version." : ids.length + " clips → one " + length + "s vertical montage."}</p>
    <Chips label="Style" options={MODES} value={mode} onChange={setMode} />
    <Chips label="Length" options={Object.fromEntries(AUTOCUT.lengths.map(n => [String(n), n + "s"]))} value={length} onChange={setLength} off={off} />
    <Chips label="Pace" options={PACES} value={pace} onChange={setPace} />
    <Chips label="Cuts" options={TRANSITIONS} value={transition} onChange={setTransition} />
    {plans && <div className="ac-row" role="radiogroup" aria-label="Plan"><span className="ac-label">Plan</span>
      <div className="ac-chips">{plans.map((p, i) => <button key={i} type="button" role="radio" aria-checked={pick === i} onClick={() => setPick(i)}>{"Option " + (i + 1)} <small>{p.shots.length} shots</small></button>)}</div>
    </div>}
    <div className="ac-strip" aria-label="Shots, in order" aria-busy={loading}>
      {loading ? <p className="muted"><Loader2 size={15} className="spin" aria-hidden /> Planning…</p>
        : result?.error ? <p className="form-error" role="alert">{result.error}</p>
        : shots.map((s, i) => { const c = thumb(s.clip); return <figure key={i + ":" + s.clip + ":" + s.start} className="ac-shot">
          {c && <ClipThumb clip={c} />}
          <figcaption><strong>{(s.end - s.start).toFixed(1)}s</strong><small>{c?.streamer ?? "Clip"}</small></figcaption>
          <div className="ac-shot-tools">
            <button type="button" className="icon-button" aria-label={"Move shot " + (i + 1) + " earlier"} disabled={i === 0} onClick={() => move(i, -1)}><ArrowLeft size={14} /></button>
            <button type="button" className="icon-button" aria-label={"Leave out this clip (" + (c?.streamer ?? "clip") + ")"} disabled={ids.length <= AUTOCUT.minClips} onClick={() => { setLeft([...left, s.clip]); setOrder(null); }}><X size={14} /></button>
            <button type="button" className="icon-button" aria-label={"Move shot " + (i + 1) + " later"} disabled={i === shots.length - 1} onClick={() => move(i, 1)}><ArrowRight size={14} /></button>
          </div>
        </figure>; })}
    </div>
    {more.length > 0 && <button type="button" className="text-button" onClick={() => { setWithMore(!withMore); setLeft([]); setOrder(null); }}>{withMore ? "Just this clip" : "Add " + more.length + " more clip" + (more.length === 1 ? "" : "s") + " from this stream"}</button>}
    {left.length > 0 && <button type="button" className="text-button" onClick={() => { setLeft([]); setOrder(null); }}>Put back {left.length} left-out clip{left.length === 1 ? "" : "s"}</button>}
    {short && <p className="form-error" role="alert">This can&apos;t be cut to {length}s. Try another length or more clips.</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="modal-actions"><button data-enter type="button" className="primary" disabled={busy || loading || !shots.length || short}onClick={() => void make()}>{busy ? <Loader2 size={15} className="spin" /> : <Scissors size={15} />}Make montage</button></div>
  </div>;
}
