"use client";
// Extras → Reaction: the team's reactions and notes on this clip (team review), and a reaction take laid over it
// (edit.reaction, worker/reaction-edit.mjs). The preview draws and plays the take (Stage.tsx drawReaction); the worker
// burns it in when it renders.
import { useCallback, useEffect, useState } from "react";
import { Mic, Video } from "lucide-react";
import { REACTION_DEFAULT, REACTION_SIZE } from "../../../worker/reaction-edit.mjs";
import { REACTIONS, clock } from "../../../lib/team.mjs";
import { RecordTake } from "../../team/record-take";
import { SHOWN } from "../../../lib/shown-features.mjs";
import type { Change, Edit, ReactionLook as Reaction } from "../types";

type Take = { id: string; name: string; duration: number; hasVideo: boolean; createdAt: string };
type Note = { name: string; kind: keyof typeof REACTIONS; note: string | null; at: number | null };

export function ReactionPanel({ clipId, rev, edit, change, seek }: { clipId: string; rev: number; edit: Edit; change: Change; seek?: (t: number) => void }) {
  const [takes, setTakes] = useState<Take[] | null>(null), [notes, setNotes] = useState<Note[]>([]), [recording, setRecording] = useState(false), [message, setMessage] = useState("");
  const load = useCallback(async () => {
    const r = await fetch("/api/team?view=clip&clip=" + clipId, { cache: "no-store" });
    if (!r.ok) { setTakes([]); return; }
    const body = await r.json() as { takes: Take[]; reactions: Note[] };
    setTakes(body.takes); setNotes(body.reactions);
  }, [clipId]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);
  const current = edit.reaction ?? null;
  const set = (key: string, value: Partial<Reaction> | null) => change("reaction-" + key, e => {
    const next: Edit = { ...e };
    if (value === null) delete next.reaction; else next.reaction = { ...REACTION_DEFAULT, ...next.reaction, ...value } as Reaction;
    return next;
  });
  const len = edit.trim.end - edit.trim.start, chosen = takes?.find(t => t.id === current?.take), missing = !!current && takes !== null && !chosen;
  const counts = (Object.keys(REACTIONS) as (keyof typeof REACTIONS)[]).map(k => [k, notes.filter(n => n.kind === k).length] as const).filter(([, n]) => n > 0);

  return <>
    {(SHOWN.team || notes.length > 0) && <div className="wide reaction-panel">
      <strong>Team reactions</strong>
      {counts.length ? <p className="reaction-counts">{counts.map(([k, n]) => <span key={k} title={REACTIONS[k].label}>{REACTIONS[k].emoji} {n}</span>)}</p> : <small>No reactions yet. Invite clippers in Settings → Team.</small>}
      {notes.filter(n => n.note || n.at != null).map((n, i) => <p key={i} className="reaction-note"><b>{n.name}</b> {REACTIONS[n.kind]?.emoji} {n.at != null && <button type="button" className="text-button inline" onClick={() => seek?.(edit.trim.start + n.at!)} title="Jump there (in the clip as it was when they watched)">{clock(n.at)}</button>} {n.note}</p>)}
    </div>}
    <div className="wide reaction-panel">
      <strong>Reaction on the clip</strong>
      <small>A take laid over the clip: someone&apos;s camera in a corner or under the clip, or just their voice. The preview plays it in place, with its sound.</small>
      {takes === null ? <small>Loading takes…</small> : <div className="take-list" role="radiogroup" aria-label="Reaction take">
        <label className="take-choice"><input type="radio" name="take" checked={!current} onChange={() => set("take", null)} />None</label>
        {takes.map(t => <label key={t.id} className="take-choice"><input type="radio" name="take" checked={current?.take === t.id} onChange={() => set("take", { take: t.id })} />
          {t.hasVideo ? <Video size={14} /> : <Mic size={14} />}{t.name} · {Math.round(t.duration)}s
          {t.hasVideo ? <video src={"/api/team/takes/" + t.id} controls playsInline preload="none" className="take-thumb" /> : <audio src={"/api/team/takes/" + t.id} controls preload="none" />}</label>)}
      </div>}
      {missing && <p className="error" role="alert">The take this clip used was deleted. Pick another or choose None.</p>}
      <button type="button" className="secondary" onClick={() => setRecording(true)}><Video size={14} />Record your own</button>
      {message && <small role="status">{message}</small>}
    </div>
    {current && <>
      <label className="wide">Layout
        <div className="segmented">{([["corner", "Corner"], ["split", "Under the clip"], ["voice", "Voice only"]] as const).map(([v, label]) => <button key={v} type="button" className={current.layout === v ? "active" : ""} disabled={v !== "voice" && chosen && !chosen.hasVideo} onClick={() => set("layout", { layout: v })}>{label}</button>)}</div>
        {chosen && !chosen.hasVideo && <small>This take is voice only.</small>}</label>
      {current.layout === "corner" && <>
        <label>Corner<select value={current.corner} onChange={e => set("corner", { corner: e.target.value as Reaction["corner"] })}><option value="tl">Top left</option><option value="tr">Top right</option><option value="bl">Bottom left</option><option value="br">Bottom right</option></select></label>
        <label>Shape<select value={current.shape} onChange={e => set("shape", { shape: e.target.value as Reaction["shape"] })}><option value="circle">Circle</option><option value="box">Rounded box</option></select></label>
        <label>Size <span>{Math.round(current.size * 100)}% wide</span><input type="range" min={REACTION_SIZE[0] * 100} max={REACTION_SIZE[1] * 100} value={Math.round(current.size * 100)} onChange={e => set("size", { size: Number(e.target.value) / 100 })} /></label>
      </>}
      {current.layout !== "voice" && <label className="switch-row"><input type="checkbox" checked={current.mirror} onChange={e => set("mirror", { mirror: e.target.checked })} />Mirror the camera <small>Like a selfie</small></label>}
      <label>Reaction volume <span>{Math.round(current.volume * 100)}%</span><input type="range" min={0} max={200} step={5} value={Math.round(current.volume * 100)} onChange={e => set("volume", { volume: Number(e.target.value) / 100 })} /></label>
      <label>Clip volume under it <span>{Math.round(current.clipVolume * 100)}%</span><input type="range" min={0} max={100} step={5} value={Math.round(current.clipVolume * 100)} onChange={e => set("clipVolume", { clipVolume: Number(e.target.value) / 100 })} /></label>
      <label>Starts at <span>{current.offset.toFixed(1)}s</span><input type="range" min={0} max={Math.max(1, Math.floor(len * 10) / 10)} step={0.1} value={current.offset} onChange={e => set("offset", { offset: Number(e.target.value) })} /><small>Takes are recorded from the clip&apos;s start. If you re-trimmed the clip since, move this to line them up again.</small></label>
    </>}
    {recording && <div className="take-backdrop"><RecordTake clipSrc={"/api/clips/" + clipId + "/file?v=" + rev} clipId={clipId} workspace={null} duration={len} onClose={() => setRecording(false)} onSaved={m => { setRecording(false); setMessage(m); void load(); }} /></div>}
  </>;
}
