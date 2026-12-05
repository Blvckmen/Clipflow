"use client";
// Small pieces the workspace's pages share: live status, pickers, score and platform badges, metrics.
import { Flame, Play, Radio } from "lucide-react";
import { viralityLabel } from "../lib/virality.mjs";
import { type Streamer, LIVE_STALE_MS, onAir, hintOf, type Review, type Clip, type Account, platformName, RATEABLE, platformColor } from "./workspace-model";
export function LiveStatus({s,now}:{s:Streamer;now:number}){
 if(!s.live_status||!s.live_checked_at||now-Date.parse(s.live_checked_at)>LIVE_STALE_MS)return <span className="muted">Not checked</span>;
 const label={live:"Live",recording:"Recording",limit:"Daily limit reached",locked:"Live · can't record",offline:"Offline",error:"Check failed"}[s.live_status]??s.live_status;
 return <span title={(hintOf(s.live_status)?hintOf(s.live_status)+" ":"")+"Checked "+new Date(s.live_checked_at).toLocaleTimeString()}><span className={"tag "+(s.live_status==="live"||s.live_status==="recording"?"lime":s.live_status==="error"||s.live_status==="limit"||s.live_status==="locked"?"amber":"")}>{label}</span>{s.live_title&&onAir(s.live_status)&&<small className="muted live-title"> {s.live_title}</small>}</span>;
}
export function ReviewTag({review}:{review:Review}){return <span className={"tag "+(review==="approved"?"lime":review==="pending"?"amber":"")}>{review==="approved"?"Approved":review==="pending"?"Needs review":"Rejected"}</span>}
// The routing editor: which connected accounts post one streamer's clips.
export function AccountPicker({accounts,value,onChange}:{accounts:Account[];value:string[];onChange:(next:string[])=>void}){
 const allSelected=accounts.length>0&&accounts.every(a=>value.includes(a.id));
 return <div className="account-picker"><div className="account-picker-actions"><button type="button" className="secondary" disabled={allSelected} onClick={()=>onChange([...new Set([...value,...accounts.map(a=>a.id)])])}>Select all</button><button type="button" className="secondary" disabled={!value.length} onClick={()=>onChange([])}>Deselect all</button></div>{accounts.map(a=><label key={a.id}><input type="checkbox" checked={value.includes(a.id)} onChange={e=>onChange(e.target.checked?[...value,a.id]:value.filter(x=>x!==a.id))}/><Brand name={platformName(a.platform)}/><span>@{a.username}{a.status!=="connected"&&<small> · reconnect needed</small>}</span></label>)}</div>;
}
export function StreamerPicker({streamers,value,onChange}:{streamers:Streamer[];value:string[];onChange:(next:string[])=>void}){
 const allSelected=streamers.length>0&&streamers.every(s=>value.includes(s.id));
 return <div className="account-picker"><div className="account-picker-actions"><button type="button" className="secondary" disabled={allSelected} onClick={()=>onChange([...new Set([...value,...streamers.map(s=>s.id)])])}>Select all</button><button type="button" className="secondary" disabled={!value.length} onClick={()=>onChange([])}>Deselect all</button></div>{streamers.map(s=><label key={s.id}><input type="checkbox" checked={value.includes(s.id)} onChange={e=>onChange(e.target.checked?[...value,s.id]:value.filter(x=>x!==s.id))}/><Brand name={s.platform}/><span>{s.name}{s.status!=="armed"&&<small> · {s.status==="paused"?"paused":"stopped"}</small>}</span></label>)}</div>;
}
export function MomentFeedback({clip,busy,onFeedback}:{clip:Clip;busy:boolean;onFeedback:(v:"good"|"missed"|"not_interesting")=>void}){
 if(!RATEABLE.includes(clip.reason??""))return null;
 return <div className="moment-feedback" role="group" aria-label="Rate this automatic clip"><small>Help tune future clips:</small>{([["good","Good"],["missed","Missed moment"],["not_interesting","Not interesting"]] as const).map(([value,label])=><button type="button" key={value} className={clip.moment_feedback===value?"active":""} aria-pressed={clip.moment_feedback===value} disabled={busy} onClick={()=>onFeedback(value)}>{label}</button>)}</div>;
}
// The score badge on a clip: Hot, Promising, OK or Weak (lib/virality.mjs).
export function ScoreBadge({score,why}:{score?:number;why?:string|null}){if(score==null)return null;const label=viralityLabel(score);return <span className={"score-badge "+label.toLowerCase()+(why?" learned":"")} title={"Virality score "+score+" of 100 ("+label+")"+(why?". "+why+".":": from why it was clipped, how far chat jumped, the AI's rating and how loud it got. It learns from views once this streamer has some measured posts.")} aria-label={"Virality score "+score+(why?", "+why:"")}><Flame size={11}/>{score}</span>;}
export function Brand({name}:{name:string}){return <span className="brand" style={{color:platformColor[name],background:platformColor[name]+"15"}}>{name==="YouTube"?<Play size={16} fill="currentColor"/>:name==="Twitch"?<Radio size={19}/>:name==="Instagram"?<span>◎</span>:name==="TikTok"?<span>♪</span>:name==="Facebook"?<b>f</b>:name==="Threads"?<b>@</b>:<b>{name==="Kick"?"K":"𝕏"}</b>}</span>}
export function Metric({label,value,detail,icon}:{label:string;value:string;detail:string;icon:React.ReactNode}){return <article className="metric"><div>{label}<span>{icon}</span></div><strong>{value}</strong><p>{detail}</p></article>}
