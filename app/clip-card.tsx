"use client";
// A clip in the library grid (app/workspace.tsx).
import { ArrowUpRight, Check, Film, Loader2, Pencil, Send, Trash2, X } from "lucide-react";
import { TeamBadge, type TeamSum } from "./team-badge";
import { ClipThumb } from "./clip-thumb";
import { type Review, type Clip, reasonLabels, type Post, evidenceText, qualityCheck, type TargetState, targetStates, when } from "./workspace-model";
import { ReviewTag, MomentFeedback, ScoreBadge } from "./workspace-bits";
// Library card: a thumbnail (hover plays a muted preview). With the keyboard, Enter on the picture opens the clip and
// Delete removes it (with Undo); while clips are ticked, Delete is for the ticked ones instead (see the page's keys).
export function ClipCard({clip,posts,target,team,busy,selected,selecting,onSelect,onPlay,onEdit,onReview,onFeedback,onDelete,onPost}:{clip:Clip;posts:Post[];target?:{account:string;state:TargetState};team?:TeamSum;busy:boolean;selected:boolean;selecting:boolean;onSelect:(on:boolean)=>void;onPlay:()=>void;onEdit:()=>void;onReview:(r:Review)=>void;onFeedback:(v:"good"|"missed"|"not_interesting")=>void;onDelete:()=>void;onPost:()=>void}){
 const published=posts.filter(p=>p.state==="published"),queued=posts.filter(p=>p.state==="queued"||p.state==="processing");
 return <article className={"clip-card"+(selected?" selected":"")} onKeyDown={e=>{if(selecting||(e.key!=="Delete"&&e.key!=="Backspace")||e.target instanceof HTMLInputElement)return;e.preventDefault();onDelete();}}>
  <label className="clip-select" title={selected?"Deselect":"Select"}><input type="checkbox" checked={selected} onChange={e=>onSelect(e.target.checked)} aria-label={"Select clip from "+(clip.streamer??"a removed streamer")}/></label>
  <button className="clip-thumb" onClick={onPlay} disabled={!clip.stored} aria-label={"Play clip from "+(clip.streamer??"a removed streamer")}>
   {clip.stored?<ClipThumb clip={clip}/>:<span className="thumb-empty"><Film size={26}/>On worker</span>}
   <span className="thumb-length">{clip.duration}s</span>
   <ScoreBadge score={clip.score} why={clip.scoreWhy}/>
   <TeamBadge s={team}/>
   {clip.render_state==="queued"&&<span className="thumb-state"><Loader2 size={12} className="spin"/>Rendering edit</span>}
   {clip.render_state==="failed"&&<span className="thumb-state bad" title={clip.render_error??""}>Render failed</span>}
  </button>
  <div className="clip-info">
   <div className="clip-line"><strong>{clip.streamer||"Removed streamer"}</strong><ReviewTag review={clip.review}/></div>
   <small>{when(clip.created_at)}{clip.reason?" · "+(reasonLabels[clip.reason]??clip.reason):""}{published.length?" · posted to "+[...new Set(published.map(p=>"@"+(p.account??"account")))].join(", ")+(published.some(p=>p.views!=null)?" · "+Intl.NumberFormat(undefined,{notation:"compact"}).format(published.reduce((a,p)=>a+(p.views??0),0))+" views":""):queued.length?" · queued to post":""}</small>
   {evidenceText(clip)&&<small className="moment-evidence">{evidenceText(clip)}</small>}
   {(()=>{const q=qualityCheck(clip);return q&&<small className={"moment-evidence"+(q.issues.length?" amber":"")}>{q.text}</small>;})()}
   <MomentFeedback clip={clip} busy={busy} onFeedback={onFeedback}/>
   {target&&<small className="clip-target" title={"Channel workflow routing: this clip is linked to @"+target.account+". Current clip status is "+clip.review+"; posting follows the channel's review or auto-post setting."}><span className={"tag "+targetStates[target.state].tone}>{targetStates[target.state].label}</span>@{target.account}<span className="muted"> · channel workflow</span></small>}
   <div className="clip-actions">
    <button className="secondary" disabled={!clip.editable} title={clip.editable?"Trim, reframe and restyle":"Captured before editing was available"} onClick={onEdit}><Pencil size={14}/>Edit</button>
    {clip.review!=="approved"&&<button className="icon-button" aria-label="Approve clip" title="Approve" disabled={busy} onClick={()=>onReview("approved")}><Check size={15}/></button>}
    {clip.review!=="rejected"&&<button className="icon-button" aria-label="Reject clip" title="Reject" disabled={busy} onClick={()=>onReview("rejected")}><X size={15}/></button>}
    {clip.stored&&<button className="icon-button" aria-label="Post clip" title={published.length?"Post again":"Post"} disabled={busy} onClick={onPost}><Send size={15}/></button>}{clip.stored&&<a className="icon-button" aria-label="Download clip" title="Download" href={"/api/clips/"+clip.id+"/file?download=1"}><ArrowUpRight size={15}/></a>}
    <button className="icon-button" aria-label="Delete clip" title="Delete" disabled={busy} onClick={onDelete}><Trash2 size={15}/></button>
   </div>
  </div>
 </article>;
}
