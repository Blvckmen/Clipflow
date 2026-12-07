"use client";
// The "Edit streamer" dialog's body: name, channel URL, whether it is clipped, what happens to its new clips, and
// which accounts post them, and whether its clips get transcription, subtitles and an automatic hook.
import { useState, type ReactNode } from "react";
import { Check, Loader2 } from "lucide-react";
import { captureModes, outputQualityLabels, type OutputQuality } from "../lib/clipflow";
import { DEFAULT_CREDIT, applyRules, parseBrief, readRules } from "../lib/posting-rules.mjs";
import { StreamerViewerClips, type ViewerClipsOwn, type ViewerClipsWs } from "./viewer-clips";
import { ScheduleFields, type Schedule } from "./schedule-fields";
import { describeSchedule, readSchedule } from "../lib/schedule.mjs";

type Rules = { credit: boolean; creditText: string; label: string; hashtags: string[]; mentions: string[]; minSeconds: number | null; maxSeconds: number | null; brief: string };
type Streamer = { id: string; name: string; url: string; status: string; accounts: string[]; capture_mode?: string; publish_mode?: string | null; clip_text?: string | null; posting_rules?: unknown; platform?: string; viewer_clips?: ViewerClipsOwn; daily_limit?: number | null; interval_seconds?: number | null; outputQuality?: OutputQuality | null; moment_preset?: "more"|"balanced"|"best"|null; moment_sensitivity?: number|null; clip_cooldown_seconds?: number|null; lead_in_seconds?: number|null; tail_out_seconds?: number|null; clip_duration?:number|null; schedule?: string | null };
export type StreamerChanges = { name: string; url: string; status: string; accounts: string[]; captureMode: string; publishMode: string; clipText: ClipText; postingRules: Rules; viewerClips?: ViewerClipsOwn; dailyLimit: number | null; intervalSeconds: number | null; clipDuration:number|null; outputQuality: OutputQuality | null; momentPreset:"more"|"balanced"|"best"|null; momentSensitivity:number|null; clipCooldownSeconds:number|null; leadInSeconds:number|null; tailOutSeconds:number|null; schedule: Schedule | null };
export type ClipText = { transcribe?: boolean; subtitles?: boolean; hook?: boolean };
type Choice = "workspace" | "on" | "off";
const TEXT_KEYS = ["transcribe", "subtitles", "hook"] as const;
const readText = (json?: string | null): ClipText => { try { const v = json ? JSON.parse(json) : null; return v && typeof v === "object" ? v : {}; } catch { return {}; } };
const choiceOf = (v?: boolean): Choice => v === undefined ? "workspace" : v ? "on" : "off";

// Transcription, subtitles and the automatic hook for one streamer's new clips: on, off, or the workspace's setting.
// Each is independent: subtitles and hooks transcribe the clip themselves when transcription is off (worker/core.mjs).
function ClipTextFields({ value, onChange, ws }: { value: Record<(typeof TEXT_KEYS)[number], Choice>; onChange: (v: Record<(typeof TEXT_KEYS)[number], Choice>) => void; ws: { transcribe: boolean; subtitles: boolean; hooks?: boolean } }) {
  const wsValue = { transcribe: ws.transcribe, subtitles: ws.subtitles, hook: ws.hooks !== false };
  const on = (k: (typeof TEXT_KEYS)[number]) => value[k] === "workspace" ? wsValue[k] : value[k] === "on";
  const stillTranscribed = !on("transcribe") && (on("subtitles") || on("hook"));
  const rows = [
    ["transcribe", "Transcription", "Whisper on your worker PC writes down what is said, for cuts on full sentences and automatic post text."],
    ["subtitles", "Subtitles", "Word-by-word subtitles on the video."],
    ["hook", "Automatic opening title", "A short title at the start of each clip, written from what is said. You can still type or change one in the editor."],
  ] as const;
  return <fieldset className="clip-text-fields"><legend>Text on new clips <small>Each one turns on or off by itself.</small></legend>
    {rows.map(([k, label, note]) => <label key={k}>{label}
      <select value={value[k]} onChange={e => onChange({ ...value, [k]: e.target.value as Choice })}>
        <option value="workspace">Workspace setting ({wsValue[k] ? "on" : "off"})</option><option value="on">On</option><option value="off">Off</option>
      </select><small>{k === "transcribe" && stillTranscribed ? "Off, but subtitles or the opening title still transcribe each clip because they need what is said." : note}</small></label>)}
  </fieldset>;
}

// A credit line for the streamer, and a clipping campaign's rules (paste the brief; what it asks for fills the
// fields, which can be changed), applied to every post of this streamer's clips.
const tagText = (list: string[]) => list.join(" ");
const tagList = (text: string) => text.split(/[\s,]+/).filter(Boolean);
function PostingRulesFields({ value, onChange, streamer }: { value: Rules; onChange: (v: Rules) => void; streamer: { name: string; url: string; platform?: string } }) {
  const [found, setFound] = useState<string | null>(null);
  const set = (patch: Partial<Rules>) => onChange({ ...value, ...patch });
  const seconds = (text: string) => { const n = Number(text); return text.trim() && Number.isInteger(n) && n >= 5 && n <= 600 ? n : null; };
  const channel = (() => { try { const u = new URL(streamer.url); return u.hostname.replace(/^www\./, "") + u.pathname.replace(/\/$/, ""); } catch { return ""; } })();
  const sample = applyRules("Your clip's post text…", value, { streamer: streamer.name, platform: streamer.platform ?? "Twitch", channel });
  const readBrief = () => {
    const got = parseBrief(value.brief), keys = Object.keys(got);
    onChange({ ...value, ...got, hashtags: got.hashtags ?? value.hashtags, mentions: got.mentions ?? value.mentions });
    setFound(keys.length ? "Filled in from the brief: " + keys.map(k => ({ label: "label", hashtags: "hashtags", mentions: "mentions", minSeconds: "shortest length", maxSeconds: "longest length", credit: "credit" } as Record<string, string>)[k]).join(", ") + ". Check them below." : "Nothing recognisable in it: fill in the fields yourself.");
  };
  return <fieldset className="posting-rules"><legend>Posting rules</legend>
    <label className="switch-row"><input type="checkbox" checked={value.credit} onChange={e => set({ credit: e.target.checked })} /> Credit the streamer in every post</label>
    {value.credit && <label>Credit line<input maxLength={200} value={value.creditText} onChange={e => set({ creditText: e.target.value })} placeholder={DEFAULT_CREDIT} />
      <small>{"{streamer}"}, {"{platform}"} and {"{channel}"} are filled in.</small></label>}
    <label>Clipping campaign brief<textarea rows={4} maxLength={4000} value={value.brief} onChange={e => set({ brief: e.target.value })} placeholder="Paste the campaign's requirements (Discord, Whop, email…)" /></label>
    <div className="row-actions"><button type="button" className="secondary" disabled={!value.brief.trim()} onClick={readBrief}>Read the brief</button>{found && <small className="muted" role="status">{found}</small>}</div>
    <div className="posting-rules-grid">
      <label>Ad label<input maxLength={40} value={value.label} onChange={e => set({ label: e.target.value })} placeholder="#ad" /></label>
      <label>Required hashtags<input data-emoji="off" value={tagText(value.hashtags)} onChange={e => set({ hashtags: tagList(e.target.value) })} placeholder="#kaicenat #clips" /></label>
      <label>Required mentions<input data-emoji="off" value={tagText(value.mentions)} onChange={e => set({ mentions: tagList(e.target.value) })} placeholder="@kaicenat" /></label>
      <label>Shortest clip (s)<input inputMode="numeric" value={value.minSeconds ?? ""} onChange={e => set({ minSeconds: seconds(e.target.value) })} placeholder="any" /></label>
      <label>Longest clip (s)<input inputMode="numeric" value={value.maxSeconds ?? ""} onChange={e => set({ maxSeconds: seconds(e.target.value) })} placeholder="any" /></label>
    </div>
    <small className="field-note">The label goes first and the credit, hashtags and mentions are added to whatever post text a post has. A clip outside the lengths is held for you instead of posting; queue it yourself to post it anyway.</small>
    <pre className="posting-preview" aria-label="Example post text">{sample}</pre>
  </fieldset>;
}

// What happens to one channel's new clips, in one place: review them or post automatically (or the workspace's
// setting, `ws`, from Settings → Posting), the accounts they post to (`picker`), and a sentence saying what that adds
// up to. Approving a clip queues it for every account ticked here (lib/publisher.ts).
const AUTOPILOT = [
  ["review", "I review every clip", "New clips wait in the Library until you approve them."],
  ["automatic", "Post automatically", "New clips are approved as they're made and post without asking."],
  ["workspace", "Workspace setting", ""],
] as const;
export function AutopilotField({ value, onChange, ws, channel, accounts, accountLabel, picker, rules }: {
  value: string; onChange: (v: string) => void; ws: string; channel: string; accounts: string[]; accountLabel: (id: string) => string;
  picker?: ReactNode; rules?: { extras: boolean; minSeconds: number | null; maxSeconds: number | null };
}) {
  const auto = (value === "workspace" ? ws : value) === "automatic", who = channel.trim() || "this channel";
  const list = accounts.map(accountLabel), to = list.length > 1 ? list.slice(0, -1).join(", ") + " and " + list.at(-1) : list[0];
  const what = !list.length
    ? (auto ? `New clips from ${who} are approved automatically, but stay in your library: no account is ticked.` : `New clips from ${who} wait for your review and stay in your library. Tick an account to post them.`)
    : (auto ? `New clips from ${who} post straight to ${to}, without review.` : `New clips from ${who} wait for your review. Each one you approve posts to ${to}.`);
  const lengths = rules?.minSeconds || rules?.maxSeconds ? ` Clips ${[rules.minSeconds ? "shorter than " + rules.minSeconds + "s" : "", rules.maxSeconds ? "longer than " + rules.maxSeconds + "s" : ""].filter(Boolean).join(" or ")} are held for you instead.` : "";
  return <fieldset className="autopilot"><legend>Posting <small>What happens to this channel&apos;s new clips</small></legend>
    <div className="autopilot-choices" role="radiogroup" aria-label="New clips">
      {AUTOPILOT.map(([v, label, note]) => <label key={v} className={"autopilot-choice" + (value === v ? " on" : "")}>
        <input type="radio" name="autopilot" value={v} checked={value === v} onChange={() => onChange(v)} />
        <span><b>{label}</b><small>{v === "workspace" ? "Follows Settings → Posting (now: " + (ws === "automatic" ? "post automatically" : "review every clip") + ")." : note}</small></span>
      </label>)}
    </div>
    {picker && <div><span className="field-label">Post clips to</span>{picker}</div>}
    <p className="autopilot-preview" aria-live="polite"><strong>What happens: </strong>{what}{list.length ? " Each account posts up to its daily limit; the rest wait their turn." + (rules?.extras ? " Your posting rules are added to each post." : "") + lengths : ""}</p>
  </fieldset>;
}

export function StreamerForm({ streamer, workflowSources, hasAccounts, busy, workspaceMode, workspaceText, workspaceViewer, workspaceLimit, workspaceDuration, workspaceMoments, picker, accountLabel, onSave }: {
  streamer: Streamer; workflowSources: Streamer[]; hasAccounts: boolean; busy: boolean; workspaceMode: string; workspaceText: { transcribe: boolean; subtitles: boolean; hooks?: boolean }; workspaceViewer: { importClips: number } & ViewerClipsWs; workspaceLimit: number; workspaceDuration:number; workspaceMoments:{momentPreset:string;momentSensitivity:number;clipCooldownSeconds:number;leadInSeconds:number;tailOutSeconds:number};
  picker: (value: string[], onChange: (next: string[]) => void) => ReactNode; accountLabel: (id: string) => string; onSave: (changes: StreamerChanges) => void;
}) {
  const [name, setName] = useState(streamer.name), [url, setUrl] = useState(streamer.url), [status, setStatus] = useState(streamer.status), [accounts, setAccounts] = useState(streamer.accounts), [mode, setMode] = useState(streamer.capture_mode ?? "clip"), [publish, setPublish] = useState(streamer.publish_mode ?? "workspace");
  const [text, setText] = useState(() => { const t = readText(streamer.clip_text); return { transcribe: choiceOf(t.transcribe), subtitles: choiceOf(t.subtitles), hook: choiceOf(t.hook) }; });
  const clipText = Object.fromEntries(TEXT_KEYS.filter(k => text[k] !== "workspace").map(k => [k, text[k] === "on"])) as ClipText;
  const [rules, setRules] = useState<Rules>(() => readRules(streamer.posting_rules));
  const [viewer, setViewer] = useState<ViewerClipsOwn>(() => streamer.viewer_clips ?? {});
  // Empty follows Settings → Daily limit.
  const [limit, setLimit] = useState<number | null>(streamer.daily_limit ?? null);
  const [interval, setInterval] = useState<number | null>(streamer.interval_seconds ?? null);
  const [clipDuration,setClipDuration]=useState<number|null>(streamer.clip_duration??null);
  const [quality, setQuality] = useState<OutputQuality | null>(streamer.outputQuality ?? null);
  const [momentPreset,setMomentPreset]=useState<"more"|"balanced"|"best"|null>(streamer.moment_preset??null),[momentSensitivity,setMomentSensitivity]=useState<number|null>(streamer.moment_sensitivity??null),[cooldown,setCooldown]=useState<number|null>(streamer.clip_cooldown_seconds??null),[leadIn,setLeadIn]=useState<number|null>(streamer.lead_in_seconds??null),[tailOut,setTailOut]=useState<number|null>(streamer.tail_out_seconds??null);
  const [schedule, setSchedule] = useState<Schedule | null>(() => readSchedule(streamer.schedule ?? null));
  const scheduleBad = !!schedule && !readSchedule(schedule);
  const [workflowFrom,setWorkflowFrom]=useState("");
  const applyWorkflow=()=>{const source=workflowSources.find(x=>x.id===workflowFrom);if(!source)return;setAccounts(source.accounts);setMode(source.capture_mode??"clip");setPublish(source.publish_mode??"workspace");const t=readText(source.clip_text);setText({transcribe:choiceOf(t.transcribe),subtitles:choiceOf(t.subtitles),hook:choiceOf(t.hook)});setRules(readRules(source.posting_rules));setViewer(source.viewer_clips??{});setLimit(source.daily_limit??null);setInterval(source.interval_seconds??null);setClipDuration(source.clip_duration??null);setQuality(source.outputQuality??null);setMomentPreset(source.moment_preset??null);setMomentSensitivity(source.moment_sensitivity??null);setCooldown(source.clip_cooldown_seconds??null);setLeadIn(source.lead_in_seconds??null);setTailOut(source.tail_out_seconds??null);};
  const twitch = /^https:\/\/(www\.)?twitch\.tv\//i.test(url.trim());
  const moved = url.trim() !== streamer.url;
  return <form className="form-body" onSubmit={e => { e.preventDefault(); onSave({ name: name.trim(), url: url.trim(), status, accounts, captureMode: mode, publishMode: publish, clipText, postingRules: rules, dailyLimit: limit, intervalSeconds: interval, clipDuration, outputQuality: quality, momentPreset,momentSensitivity,clipCooldownSeconds:cooldown,leadInSeconds:leadIn,tailOutSeconds:tailOut,schedule,...(twitch && { viewerClips: viewer }) }); }}>
    {workflowSources.length>0&&<div className="workflow-copy"><label>Copy workflow from<select value={workflowFrom} onChange={e=>setWorkflowFrom(e.target.value)}><option value="">Choose a channel…</option>{workflowSources.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><button type="button" className="secondary" disabled={!workflowFrom} onClick={applyWorkflow}>Apply workflow</button><small>Copies clipping cadence, review mode, account routing, quality and posting rules. Review the fields below, then save.</small></div>}
    <label>Display name<input required maxLength={80} value={name} onChange={e => setName(e.target.value)} /></label>
    <label>Channel URL<input type="url" required value={url} onChange={e => setUrl(e.target.value)} placeholder="https://www.twitch.tv/channel" />
      <small>{moved ? "Changing it follows a different channel from the next check. Clips already captured stay with this streamer." : "Twitch, YouTube, Kick or TikTok LIVE."}</small></label>
    <label>Clipping<select value={status} onChange={e => setStatus(e.target.value)}>
      <option value="armed">Enabled: clip whenever they are live</option>
      <option value="paused">Paused: no recording; clips already caught wait until you enable it</option>
      <option value="stopped">Stopped: no recording; clips already caught are still made</option>
    </select></label>
    <details className="advanced-options"><summary><span>Recording times</span><small>{schedule && !scheduleBad ? describeSchedule(readSchedule(schedule)) : "Any time they are live"}</small></summary><div className="advanced-options-body"><ScheduleFields value={schedule} onChange={setSchedule} /></div></details>
    <details className="advanced-options"><summary><span>Capture &amp; quality</span><small>Recording, intervals, resolution and limits</small></summary><div className="advanced-options-body">
    <label>When they go live<select value={mode} onChange={e => setMode(e.target.value)}>{Object.entries(captureModes).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      <small>{mode === "clip" ? "Clips are cut while they stream." : mode === "record" ? "The whole stream is saved on your worker PC (about 1 to 3 GB an hour) and clipped when it ends. Pick your own clips under Channels → Recordings." : "Clips are cut while they stream, and the whole stream is saved so you can pick more later."}{mode !== (streamer.capture_mode ?? "clip") ? " Applies from their next stream." : ""}</small></label>
    <label>Daily clip limit<input type="number" min={1} max={100} placeholder={"Workspace setting (" + workspaceLimit + ")"} value={limit ?? ""} onChange={e => setLimit(e.target.value === "" ? null : Math.max(1, Math.min(100, Math.round(Number(e.target.value)))))} />
      <small>Most clips a day from this streamer (resets at midnight UTC). Leave empty to use Settings → Daily limit. Viewers&apos; Twitch clips have their own limit.</small></label>
    <label>Timestamp clips every<select value={interval ?? ""} onChange={e => setInterval(e.target.value === "" ? null : Number(e.target.value))}><option value="">Workspace setting</option><option value="0">Off</option>{[5,10,15,30,60].map(n=><option value={n} key={n}>{n} seconds</option>)}</select><small>Add a normal-length clip centered on a stream timestamp at this cadence. Leave on Workspace setting to follow Settings → Finding moments.</small></label>
    <label>Automatic clip length<select value={clipDuration??""} onChange={e=>setClipDuration(e.target.value===""?null:Number(e.target.value))}><option value="">Workspace setting ({workspaceDuration}s)</option>{Array.from({length:16},(_,i)=>15+i*5).map(n=><option value={n} key={n}>{n} seconds</option>)}</select><small>Length for clips detected from this channel. Leave on Workspace setting to follow Settings.</small></label>
        <label>Moment selection<select value={momentPreset??""} onChange={e=>setMomentPreset((e.target.value||null) as typeof momentPreset)}><option value="">Workspace setting ({workspaceMoments.momentPreset})</option><option value="more">More clips</option><option value="balanced">Balanced</option><option value="best">Best moments</option></select><small>More favors catching more moments; Best uses a higher quality threshold. Audio, chat, speech and scene changes are combined.</small></label>
    <label>Detection sensitivity <span className="value">{momentSensitivity??workspaceMoments.momentSensitivity}%{momentSensitivity===null?" · workspace":""}</span><input type="range" min="0" max="100" step="5" value={momentSensitivity??workspaceMoments.momentSensitivity} onChange={e=>setMomentSensitivity(Number(e.target.value))}/><button type="button" className="text-button" onClick={()=>setMomentSensitivity(null)}>Use workspace setting</button></label>
    <label>Minimum time between automatic clips<select value={cooldown??""} onChange={e=>setCooldown(e.target.value===""?null:Number(e.target.value))}><option value="">Workspace setting ({workspaceMoments.clipCooldownSeconds}s)</option>{[0,30,60,90,120,180,300,600].map(n=><option key={n} value={n}>{n===0?"No minimum":n+" seconds"}</option>)}</select></label>
    <div className="split-fields"><label>Lead-in<select value={leadIn??""} onChange={e=>setLeadIn(e.target.value===""?null:Number(e.target.value))}><option value="">Workspace ({workspaceMoments.leadInSeconds}s)</option>{Array.from({length:9},(_,n)=><option value={n} key={n}>{n}s</option>)}</select></label><label>Tail-out<select value={tailOut??""} onChange={e=>setTailOut(e.target.value===""?null:Number(e.target.value))}><option value="">Workspace ({workspaceMoments.tailOutSeconds}s)</option>{Array.from({length:9},(_,n)=><option value={n} key={n}>{n}s</option>)}</select></label></div>
    <label>Video quality<select value={quality ?? ""} onChange={e => setQuality(e.target.value ? e.target.value as OutputQuality : null)}><option value="">Workspace setting (Standard)</option>{Object.entries(outputQualityLabels).map(([value,label])=><option value={value} key={value}>{label}</option>)}</select><small>Choose this channel&apos;s finished-clip quality, or leave it on the workspace setting.</small></label>
    </div></details>
    <AutopilotField value={publish} onChange={setPublish} ws={workspaceMode} channel={name} accounts={accounts} accountLabel={accountLabel} picker={hasAccounts ? picker(accounts, setAccounts) : undefined} rules={{ extras: rules.credit || !!rules.label || rules.hashtags.length > 0 || rules.mentions.length > 0, minSeconds: rules.minSeconds, maxSeconds: rules.maxSeconds }} />
    <details className="advanced-options"><summary><span>Clip text</span><small>Transcription, subtitles and opening titles</small></summary><div className="advanced-options-body"><ClipTextFields value={text} onChange={setText} ws={workspaceText} /></div></details>
    {twitch && <details className="advanced-options"><summary><span>Viewer clips</span><small>Import clips made by viewers on Twitch</small></summary><div className="advanced-options-body"><StreamerViewerClips value={viewer} onChange={setViewer} ws={workspaceViewer} /></div></details>}
    <details className="advanced-options"><summary><span>Posting rules</span><small>Credits, campaign requirements and clip length</small></summary><div className="advanced-options-body"><PostingRulesFields value={rules} onChange={setRules} streamer={{ name: name.trim() || streamer.name, url: url.trim() || streamer.url, platform: streamer.platform }} /></div></details>
    <button className="primary" type="submit" disabled={busy || !name.trim() || !url.trim() || scheduleBad}>{busy ? <Loader2 size={15} className="spin" /> : <Check size={15} />}Save changes</button>
  </form>;
}



