"use client";
// Team review for clippers (/team): the clips a workspace has waiting for review, each with a quick reaction (🔥 👍 👎
// ✂️), a note that can be pinned to a moment, the team's reactions so far, and a reaction take to record. Only the
// owner approves and posts; this page never changes a clip itself (the owner's team rules may, lib/team.mjs).
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Film, Loader2, LogOut, MapPin, Mic, Scissors, Trash2, Users, Video } from "lucide-react";
import { REACTIONS, clock } from "../../lib/team.mjs";
import { readJson } from "../../lib/read-json.mjs";
import { RecordTake } from "./record-take";

type Kind = keyof typeof REACTIONS;
type Summary = { fire: number; ok: number; skip: number; trim: number; notes: { name: string; kind: Kind; note: string; at: number | null }[]; takes: number };
type TeamClip = { id: string; streamer: string | null; createdAt: string; duration: number; review: string; rev: number; posted: boolean; mine: { kind: Kind; note: string | null; at: number | null } | null; team: Summary | null };
type Feed = { workspace: string; role: "owner" | "clipper"; label: string; workspaces: { id: string; label: string }[]; clips: TeamClip[] };
type Take = { id: string; name: string; duration: number; hasVideo: boolean; createdAt: string; mine: boolean };
const KINDS = Object.keys(REACTIONS) as Kind[];

export function TeamReview({ initialWorkspace, problem }: { initialWorkspace: string | null; problem: string | null }) {
  const [workspace, setWorkspace] = useState(initialWorkspace), [feed, setFeed] = useState<Feed | null>(null), [error, setError] = useState(problem ?? ""), [toast, setToast] = useState("");
  const [tab, setTab] = useState<"waiting" | "recent">("waiting"), [recording, setRecording] = useState<TeamClip | null>(null);
  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/team" + (workspace ? "?w=" + encodeURIComponent(workspace) : ""), { cache: "no-store" });
      const body = await readJson<Feed & { error?: string }>(response);
      if (!response.ok) throw new Error(body.error);
      setFeed(body);
    } catch (e) { setError((e as Error).message || "Couldn't load the team's clips."); }
  }, [workspace]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!toast) return; const t = window.setTimeout(() => setToast(""), 3500); return () => window.clearTimeout(t); }, [toast]);

  const post = async (payload: object) => {
    const response = await fetch("/api/team", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ w: feed?.role === "clipper" ? feed.workspace : null, ...payload }) });
    const body = await readJson<{ message?: string; error?: string }>(response).catch((e: Error) => ({ error: e.message }) as { message?: string; error?: string });
    if (!response.ok) { setError(body.error || "That didn't save. Try again."); return false; }
    setError(""); setToast(body.message ?? "Saved."); void load(); return true;
  };

  const w = feed?.role === "clipper" ? feed.workspace : null;
  const clips = feed?.clips.filter(c => tab === "waiting" ? c.review === "pending" : c.review !== "pending") ?? [];
  const waiting = feed?.clips.filter(c => c.review === "pending").length ?? 0;
  const wentOut = feed?.clips.filter(c => c.mine?.kind === "fire" && c.posted).length ?? 0;
  const noTeam = feed && feed.role === "owner" && !feed.workspaces.length;

  return <div className="team-page">
    <header className="team-top">
      <Link className="logo" href="/?own=1" aria-label="Clipflow home"><span><Scissors size={20} /></span>clipflow<span className="logo-dot">.</span></Link>
      {feed && feed.workspaces.length > 1 && <select aria-label="Team" value={feed.workspace} onChange={e => setWorkspace(e.target.value)}>{feed.workspaces.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select>}
      {feed?.role === "clipper" && <Link className="secondary" href="/?own=1">Your own workspace</Link>}
    </header>
    <div className="team-body">
      <div className="page-heading"><div><span className="eyebrow">TEAM REVIEW</span><h1>{feed ? (feed.role === "owner" ? "Your clips" : feed.label) : "Loading…"}</h1>
        {feed && <p>{feed.role === "clipper" ? "React to clips before they're posted. The owner decides what goes out." : "How your clippers see your clips. Invite them from Settings → Team."}</p>}</div>
        {feed?.role === "clipper" && <button className="secondary" onClick={() => { if (window.confirm("Leave this team? You'll need a new invite link to come back.")) void post({ action: "leave", w: feed.workspace }).then(ok => { if (ok) { setWorkspace(null); } }); }}><LogOut size={14} />Leave team</button>}
      </div>
      {error && <div className="error" role="alert">{error}<button onClick={() => setError("")}>Dismiss</button></div>}
      {noTeam && <div className="notice"><div><strong>You&apos;re not on anyone&apos;s team yet</strong><p>Ask the owner for their invite link. Below are your own workspace&apos;s clips.</p></div></div>}
      {wentOut > 0 && <p className="team-wins"><Check size={14} />{wentOut} clip{wentOut === 1 ? "" : "s"} you 🔥&apos;d went out.</p>}
      {feed && <div className="review-tabs team-tabs" role="tablist">
        <button role="tab" aria-selected={tab === "waiting"} className={tab === "waiting" ? "active" : ""} onClick={() => setTab("waiting")}>Waiting for review <span>{waiting}</span></button>
        <button role="tab" aria-selected={tab === "recent"} className={tab === "recent" ? "active" : ""} onClick={() => setTab("recent")}>Decided lately <span>{feed.clips.length - waiting}</span></button>
      </div>}
      {!feed && !error && <p className="muted"><Loader2 className="spin" size={16} /> Loading…</p>}
      {feed && !clips.length && <div className="empty"><div className="empty-icon"><Film size={24} /></div><h3>{tab === "waiting" ? "Nothing waiting" : "Nothing decided lately"}</h3><p>{tab === "waiting" ? "New clips show up here as the streams are clipped." : "Clips approved or rejected in the last two weeks show up here."}</p></div>}
      <div className="team-grid">{clips.map(c => <TeamCard key={c.id} clip={c} workspace={w} onReact={(kind, note, at) => post({ action: "react", clip: c.id, kind, note, at })} onClear={() => post({ action: "unreact", clip: c.id })} onRecord={() => setRecording(c)} onToast={setToast} />)}</div>
    </div>
    {recording && <div className="take-backdrop"><RecordTake clipSrc={"/api/team/clips/" + recording.id + "/file?v=" + recording.rev + (w ? "&w=" + encodeURIComponent(w) : "")} clipId={recording.id} workspace={w} duration={recording.duration} onClose={() => setRecording(null)} onSaved={m => { setRecording(null); setToast(m); void load(); }} /></div>}
    {toast && <div className="toast" role="status"><Check size={15} />{toast}</div>}
  </div>;
}

function TeamCard({ clip, workspace, onReact, onClear, onRecord, onToast }: { clip: TeamClip; workspace: string | null; onReact: (kind: Kind, note: string, at: number | null) => Promise<boolean>; onClear: () => Promise<boolean>; onRecord: () => void; onToast: (m: string) => void }) {
  const [note, setNote] = useState(clip.mine?.note ?? ""), [pin, setPin] = useState<number | null>(clip.mine?.at ?? null), [busy, setBusy] = useState(false), [open, setOpen] = useState(false), [takes, setTakes] = useState<Take[] | null>(null);
  const video = useRef<HTMLVideoElement>(null), q = workspace ? "&w=" + encodeURIComponent(workspace) : "";
  const kind = clip.mine?.kind ?? null, team = clip.team;
  const run = async (f: () => Promise<boolean>) => { setBusy(true); try { await f(); } finally { setBusy(false); } };
  const loadTakes = useCallback(async () => {
    const r = await fetch("/api/team?view=clip&clip=" + clip.id + q, { cache: "no-store" });
    if (r.ok) setTakes((await r.json() as { takes: Take[] }).takes);
  }, [clip.id, q]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (open) void loadTakes(); }, [open, loadTakes, clip.team?.takes]);
  const status = clip.posted ? "Posted" : clip.review === "approved" ? "Approved" : clip.review === "rejected" ? "Rejected" : null;
  return <article className="team-card panel">
    <video ref={video} src={"/api/team/clips/" + clip.id + "/file?v=" + clip.rev + q} controls playsInline preload="metadata" className="team-video" />
    <div className="team-card-body">
      <div className="team-card-head"><strong>{clip.streamer ?? "Clip"}</strong><small>{clip.duration}s · {new Date(clip.createdAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</small>{status && <span className={"tag" + (status === "Rejected" ? "" : " lime")}>{status}</span>}</div>
      <div className="reaction-row" role="group" aria-label="Your reaction">
        {KINDS.map(k => <button key={k} type="button" disabled={busy} aria-pressed={kind === k} className={"reaction-btn" + (kind === k ? " on" : "")} title={REACTIONS[k].label} onClick={() => void run(() => kind === k ? onClear() : onReact(k, note, pin))}>
          <span aria-hidden>{REACTIONS[k].emoji}</span><small>{REACTIONS[k].label}</small>{team && team[k] > 0 && <b>{team[k]}</b>}</button>)}
      </div>
      <div className="team-note">
        <input aria-label="Note for the owner" placeholder="Note for the owner (optional)" maxLength={280} value={note} onChange={e => setNote(e.target.value)} />
        <button type="button" className={"secondary" + (pin != null ? " pinned" : "")} title="Pin the note to where the clip is now" onClick={() => setPin(pin != null ? null : Math.round((video.current?.currentTime ?? 0) * 10) / 10)}><MapPin size={14} />{pin != null ? clock(pin) : "Pin"}</button>
        <button type="button" className="secondary" disabled={busy || (!note && pin == null)} onClick={() => void run(() => onReact(kind ?? "ok", note, pin))} title={kind ? "Save the note with your reaction" : "Saves with 👍 Fine; pick another reaction any time"}>Save note</button>
      </div>
      <div className="team-card-foot">
        <button type="button" className="text-button" onClick={() => setOpen(o => !o)}><Users size={13} />{team ? (team.notes.length + " note" + (team.notes.length === 1 ? "" : "s") + " · " + team.takes + " take" + (team.takes === 1 ? "" : "s")) : "No team reactions yet"}</button>
        <button type="button" className="secondary" onClick={onRecord}><Video size={14} />Record reaction</button>
      </div>
      {open && <div className="team-notes">
        {team?.notes.map((n, i) => <p key={i}><b>{n.name}</b> {REACTIONS[n.kind]?.emoji}{n.at != null && <button type="button" className="text-button inline" onClick={() => { if (video.current) { video.current.currentTime = n.at!; void video.current.play(); } }}>{clock(n.at)}</button>} {n.note}</p>)}
        {takes?.map(t => <div key={t.id} className="take-row">{t.hasVideo ? <Video size={14} /> : <Mic size={14} />}<span>{t.name} · {Math.round(t.duration)}s</span>
          {t.hasVideo ? <video src={"/api/team/takes/" + t.id} controls playsInline preload="none" className="take-thumb" /> : <audio src={"/api/team/takes/" + t.id} controls preload="none" />}
          {t.mine && <button type="button" className="icon-button" aria-label="Delete this take" onClick={async () => { if (!window.confirm("Delete this take?")) return; const r = await fetch("/api/team/takes/" + t.id, { method: "DELETE" }); onToast(r.ok ? "Take deleted." : "Couldn't delete the take."); void loadTakes(); }}><Trash2 size={14} /></button>}</div>)}
        {!team?.notes.length && !takes?.length && <p className="muted">No notes or takes yet.</p>}
      </div>}
    </div>
  </article>;
}
