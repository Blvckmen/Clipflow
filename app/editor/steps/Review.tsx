"use client";
// Step 4, Review & post: the finished video as it will be posted, approving it, the post text (with three suggested
// drafts from the transcript, which used to be the separate post text writer page), and the saved versions of this
// clip's edit.
import { useEffect, useState } from "react";
import { Check, Copy, History, Loader2, ThumbsDown, ThumbsUp, WandSparkles } from "lucide-react";
import { readJson } from "../../../lib/read-json.mjs";
import type { Bundle, Edit } from "../types";

type Version = { rev: number; createdAt: string; label: string };
const PLATFORMS = ["TikTok", "Instagram", "YouTube", "Facebook", "X"], TONES = ["Casual", "Funny", "Bold", "Inspirational", "Professional"], LENGTHS = ["Short", "Medium", "Long"];
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function Review({ bundle, dirty, onRestore, saveStyle, setSaveStyle, onCopy, copying }: {
  bundle: Bundle; dirty: boolean; onRestore: (edit: Edit, rev: number) => void;
  saveStyle: boolean; setSaveStyle: (v: boolean) => void; onCopy?: () => void; copying: boolean;
}) {
  const rendering = bundle.render.state === "queued", failed = bundle.render.state === "failed";
  const [review, setReview] = useState(bundle.review ?? "pending"), [busy, setBusy] = useState(""), [note, setNote] = useState("");
  const [postText, setPostText] = useState(bundle.caption.text ?? ""), [captionSource, setCaptionSource] = useState(bundle.caption.source), [captionNote, setCaptionNote] = useState(bundle.caption.error ? "Last attempt failed: " + bundle.caption.error : "");
  const [versions, setVersions] = useState<Version[] | null>(null);
  // Suggested drafts (POST /api/captions, written by local code from the saved transcript and trim).
  const [ideaOpts, setIdeaOpts] = useState({ platform: "TikTok", tone: "Casual", length: "Short", emojis: true, hashtags: true });
  const [ideas, setIdeas] = useState<{ captions: string[]; limit: number } | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/clips/" + bundle.id + "/versions").then(r => readJson<{ versions?: Version[] }>(r)).then(b => { if (live) setVersions(b.versions ?? []); }).catch(() => { if (live) setVersions([]); });
    return () => { live = false; };
  }, [bundle.id]);

  const post = async (body: object) => {
    const response = await fetch("/api/dashboard", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const result = await readJson<{ error?: string; message?: string }>(response);
    if (!response.ok) throw new Error(result.error || "Please retry.");
    return result;
  };
  const decide = async (to: "approved" | "rejected" | "pending") => {
    setBusy(to); setNote("");
    try { const r = await post({ action: "reviewClip", id: bundle.id, review: to }); setReview(to); setNote(r.message ?? ""); }
    catch (e) { setNote((e as Error).message); } finally { setBusy(""); }
  };
  const saveCaption = async () => {
    setBusy("caption"); setCaptionNote("");
    try {
      const response = await fetch("/api/clips/" + bundle.id + "/caption", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "save", text: postText }) });
      const result = await readJson<{ error?: string; text: string | null; source: string | null; message: string }>(response);
      if (!response.ok) throw new Error(result.error);
      setPostText(result.text ?? ""); setCaptionSource(result.source); setCaptionNote(result.message);
    } catch (e) { setCaptionNote(e instanceof Error ? e.message : "Couldn't save the post text."); } finally { setBusy(""); }
  };
  const suggest = async () => {
    setBusy("ideas"); setCaptionNote("");
    try {
      const response = await fetch("/api/captions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clipId: bundle.id, ...ideaOpts }), signal: AbortSignal.timeout(60_000) });
      const result = await readJson<{ error?: string; captions?: string[]; limit?: number }>(response);
      if (!response.ok || !result.captions) throw new Error(result.error || "Couldn't suggest post text.");
      setIdeas({ captions: result.captions, limit: result.limit ?? 2200 });
    } catch (e) { setIdeas(null); setCaptionNote(e instanceof Error && e.name === "TimeoutError" ? "Suggesting took too long. Please try again." : e instanceof Error ? e.message : "Couldn't suggest post text."); }
    finally { setBusy(""); }
  };
  const open = async (rev: number) => {
    setBusy("v" + rev); setNote("");
    try {
      const response = await fetch("/api/clips/" + bundle.id + "/versions?rev=" + rev);
      const result = await readJson<{ error?: string; edit?: Edit }>(response);
      if (!response.ok || !result.edit) throw new Error(result.error || "Couldn't open that version.");
      onRestore(result.edit, rev);
    } catch (e) { setNote((e as Error).message); } finally { setBusy(""); }
  };
  // Approving is for the video on screen: not while there are unsaved changes or a render on the way.
  const locked = dirty || rendering, state = dirty ? "Not saved yet: Save & render to see your changes here." : rendering ? "Rendering your latest save…" : failed ? "The last render failed: " + (bundle.render.error ?? "unknown error") + ". Save again to retry." : "Up to date.";

  return <>
    <div className="review-video">
      {bundle.render.at || !rendering ? <video key={bundle.rev} src={"/api/clips/" + bundle.id + "/file?v=" + bundle.rev} controls playsInline preload="metadata" /> : <div className="review-empty"><Loader2 className="spin" size={18} /></div>}
      <p className={"review-state" + (locked || failed ? " warn" : "")} role="status">{state}</p>
    </div>
    <div className="review-actions">
      <button className={"secondary" + (review === "approved" ? " chosen" : "")} disabled={locked || !!busy} onClick={() => void decide(review === "approved" ? "pending" : "approved")}>{busy === "approved" ? <Loader2 className="spin" size={15} /> : <ThumbsUp size={15} />}{review === "approved" ? "Approved" : "Approve"}</button>
      <button className={"secondary" + (review === "rejected" ? " chosen" : "")} disabled={locked || !!busy} onClick={() => void decide(review === "rejected" ? "pending" : "rejected")}>{busy === "rejected" ? <Loader2 className="spin" size={15} /> : <ThumbsDown size={15} />}{review === "rejected" ? "Rejected" : "Reject"}</button>
      {note && <span className="hint" role="status">{note}</span>}
    </div>
    <label className="wide">Post text <small>{captionSource === "local" ? "From the transcript" : captionSource === "ai" ? "Written by the AI writer" : captionSource === "edited" ? "Your text" : bundle.caption.ai ? "Written before posting" : "The template is used"}</small>
      <textarea rows={6} maxLength={2200} value={postText} onChange={e => setPostText(e.target.value)} placeholder={bundle.caption.ai ? "Leave empty for automatic post text" : "Type the text to post with this clip"} /></label>
    <div className="caption-actions"><span className="muted">{postText.length} / 2200 · the first line is the YouTube title</span>
      <button className="primary" disabled={!!busy} onClick={() => void saveCaption()}>{busy === "caption" ? <Loader2 className="spin" size={15} /> : <Check size={15} />}Save post text</button></div>
    {captionNote && <p className="hint" role="status">{captionNote}</p>}
    <div className="post-ideas">
      <div className="post-ideas-bar">
        <select aria-label="Platform" value={ideaOpts.platform} onChange={e => setIdeaOpts({ ...ideaOpts, platform: e.target.value })}>{PLATFORMS.map(x => <option key={x}>{x}</option>)}</select>
        <select aria-label="Tone" value={ideaOpts.tone} onChange={e => setIdeaOpts({ ...ideaOpts, tone: e.target.value })}>{TONES.map(x => <option key={x}>{x}</option>)}</select>
        <select aria-label="Length" value={ideaOpts.length} onChange={e => setIdeaOpts({ ...ideaOpts, length: e.target.value })}>{LENGTHS.map(x => <option key={x}>{x}</option>)}</select>
        <label className="editor-check"><input type="checkbox" checked={ideaOpts.hashtags} onChange={e => setIdeaOpts({ ...ideaOpts, hashtags: e.target.checked })} />Hashtags</label>
        <label className="editor-check"><input type="checkbox" checked={ideaOpts.emojis} onChange={e => setIdeaOpts({ ...ideaOpts, emojis: e.target.checked })} />Emoji</label>
        <button type="button" className="secondary" disabled={!!busy} title={dirty ? "Suggestions use the last saved trim and transcript" : undefined} onClick={() => void suggest()}>{busy === "ideas" ? <Loader2 className="spin" size={15} /> : <WandSparkles size={15} />}Suggest post text</button>
      </div>
      {ideas && <ol className="post-ideas-list" aria-label="Suggested post text">{ideas.captions.map((text, i) => {
        const long = Array.from(text).length > ideas.limit;
        return <li key={i}><p>{text}</p><span className="muted">{Array.from(text).length} / {ideas.limit}{long ? " · too long for " + ideaOpts.platform : ""}</span>
          <button type="button" className="text-button" disabled={!!busy} onClick={() => { setPostText(text); setCaptionNote("Draft " + (i + 1) + " is in the box above. Edit it, then Save post text."); }}>Use this</button></li>;
      })}</ol>}
    </div>
    <div className="versions">
      <h3><History size={15} />Versions</h3>
      {versions === null ? <p className="muted">Loading…</p> : versions.length === 0 ? <p className="muted">Each save is kept here.</p>
        : <ol>{versions.map((v, i) => <li key={v.rev}><span><strong>{i === 0 ? "Latest" : when(v.createdAt)}</strong><small>{v.label}</small></span>
          {v.rev === bundle.rev ? <span className="muted">Saved now</span> : <button type="button" className="text-button" disabled={!!busy} onClick={() => void open(v.rev)}>{busy === "v" + v.rev ? "Opening…" : "Open"}</button>}</li>)}</ol>}
    </div>
    <div className="review-more">
      <label className="editor-check"><input type="checkbox" checked={saveStyle} onChange={e => setSaveStyle(e.target.checked)} />Use this look for {bundle.streamer ?? "this streamer"}&apos;s new clips</label>
      {onCopy && <button className="secondary" disabled={copying || dirty} title={dirty ? "Save or discard your changes first" : "A second clip from the same footage"} onClick={onCopy}>{copying ? <Loader2 className="spin" size={16} /> : <Copy size={16} />}Make a copy</button>}
    </div>
  </>;
}
