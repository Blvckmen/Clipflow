// The workspace's data shapes (GET /api/dashboard) and the small helpers its pages share (app/workspace.tsx).
import type { Background } from "./background-library";
import { defaults, type OutputQuality } from "../lib/clipflow";
import type { Plan } from "./plan-panel";
import type { Device } from "./this-pc";
import type { Publishing } from "./publishing-setup";
import type { AccountOptions } from "../lib/account-options";
import type { Recording, RecordingRequest } from "./recordings-view";
import type { Candidate, ViewerClipsOwn } from "./viewer-clips";
export const typingIn=(t:EventTarget|null)=>t instanceof HTMLElement&&(/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)||t.isContentEditable);
export type Streamer={id:string;name:string;url:string;platform:string;status:string;live_status:string|null;live_checked_at:string|null;live_title:string|null;accounts:string[];capture_mode?:string;publish_mode?:string|null;style?:unknown;clip_text?:string|null;posting_rules?:unknown;clip_duration?:number|null;priority?:number|null;created_at?:string;viewer_clips?:ViewerClipsOwn;daily_limit?:number|null;interval_seconds?:number|null;outputQuality?:OutputQuality|null;moment_preset?:"more"|"balanced"|"best"|null;moment_sensitivity?:number|null;clip_cooldown_seconds?:number|null;lead_in_seconds?:number|null;tail_out_seconds?:number|null;schedule?:string|null};
export const LIVE_STALE_MS=15*60_000;
// "limit": live, but the worker isn't recording because today's clip limit is used up (it resets at midnight UTC).
// "locked": TikTok says the channel is live but won't give this PC the video (an 18+ live, a region lock, or one only
// signed-in viewers see).
export const onAir=(status:string|null)=>status==="live"||status==="recording"||status==="limit"||status==="locked";
export const LIMIT_HINT="Live, but today's clip limit is used up. Clipping starts again at midnight UTC, or raise the limit in Settings.";
export const LOCKED_HINT="Live, but TikTok won't share this live with Clipflow's PC (often an 18+ or signed-in-only live). Add your TikTok sign-in as TIKTOK_COOKIE in worker/.env to record it.";
export const hintOf=(status:string|null)=>status==="limit"?LIMIT_HINT:status==="locked"?LOCKED_HINT:"";
export type Settings=typeof defaults;
export type Review="pending"|"approved"|"rejected";
export type ClipQuality={sourceWidth:number;sourceHeight:number;sourceHasAudio:boolean;outputWidth?:number;outputHeight?:number;blackFrames?:boolean|null};
export type Clip={id:string;streamer_id:string;streamer:string|null;created_at:string;duration:number;captions:boolean;size:number;stored:boolean;review:Review;reason:string|null;moment_feedback:"good"|"missed"|"not_interesting"|null;evidence?:string[];moment_rating?:number|null;quality?:ClipQuality|null;qualityWarnings?:string[];editable:boolean;source_stored:boolean;render_state:string|null;render_error:string|null;rendered_at:string|null;edit_rev:number;thumb_rev?:number|null;score?:number;scoreWhy?:string|null;post_caption?:string|null;targets?:Record<string,Post["state"]>};
// AutoCut from the editor: the same streamer's other clips from within 8 hours of this one (most likely the same
// stream) that still have their editable source, nearest first, up to 19 so the montage stays within 20 clips.
export const streamClips=(clips:Clip[],id:string)=>{const me=clips.find(c=>c.id===id);if(!me)return [];const at=Date.parse(me.created_at),near=(c:Clip)=>Math.abs(Date.parse(c.created_at)-at);
 return clips.filter(c=>c.id!==id&&c.streamer_id===me.streamer_id&&c.source_stored&&c.editable&&near(c)<=8*3600e3).sort((x,y)=>near(x)-near(y)).slice(0,19);};
export type ClipFilter="all"|Review;
export const reviewFilters:Record<ClipFilter,string>={pending:"Needs review",approved:"Approved",rejected:"Rejected",all:"All"};
export const reasonLabels:Record<string,string>={command:"!clip in chat",chat:"Chat spike",audio:"Loudest moment",interval:"Timestamp interval",marker:"Marked live",best:"Best of a recording",manual:"Picked from a recording",viewer:"Viewer's Twitch clip",crowd:"Viewers clipped it live",event:"Gift, bits or raid",autocut:"AutoCut montage"};
export const renderPreview=(template?:string)=>(template||"").replace(/\{streamer\}/g,"sodapoppin").replace(/\{platform\}/g,"Twitch").slice(0,120)||"—";
export const formatBytes=(n:number)=>n<1024*1024?Math.round(n/1024)+" KB":n<1024**3?(n/1024**2).toFixed(1)+" MB":(n/1024**3).toFixed(2)+" GB";
export type Engine={connected:boolean;lastSeen:string|null;tokenCreated:string|null;status:string;lastError:string|null;lastErrorAt:string|null;device?:Device|null;deviceAt?:string|null;settingsRev?:string};
export const ERROR_RECENT_MS=24*3600_000;
export type Account={id:string;provider:string;platform:string;username:string;status:string;connected_at:string;last_error:string|null;options:AccountOptions;zernio_key_id:string|null};
// Display name of an account's platform, from Zernio's platform ids.
export const platformName=(platform:string)=>({instagram:"Instagram",tiktok:"TikTok",youtube:"YouTube",facebook:"Facebook",twitter:"X",threads:"Threads"} as Record<string,string>)[platform]??platform;
export type Post={id:string;clip_id:string;platform:string;account_id:string;account:string|null;state:"queued"|"processing"|"published"|"failed"|"review"|"skipped";permalink:string|null;error:string|null;attempts:number;created_at:string;published_at:string|null;streamer:string|null;round?:number;views?:number|null;likes?:number|null;draft?:boolean|number};
export type MomentBreakdown={total:number;kept:number;edited:number;discarded:number;manual:number;good:number;missed:number;notInteresting:number};
export type MomentStats=MomentBreakdown&{byStreamer?:Record<string,MomentBreakdown>};
export type Data={user:string;account?:{twitch:boolean;twitchLogin:string|null;google?:boolean;googleEmail?:string|null;session:boolean};plan?:Plan|null;streamers:Streamer[];settings:Settings;events:{id:string;message:string;created_at:string}[];clips:Clip[];moreClips?:boolean;engine:Engine;accounts:Account[];posts:Post[];publishing:Publishing&{ai:boolean;socialCaptions:boolean};storage:boolean;storageUsage?:{estimatedBytes:number;clips:number;sources:number;recordings:number;backgrounds:number;highlights:number;storedClips:number;totalClips:number};ratingSamples?:number[];backgrounds?:Background[];recordings?:Recording[];recordingRequests?:RecordingRequest[];viewerClipCandidates?:Candidate[];autocutStats?:MomentStats;recordingNow?:string[];liveSessions?:LiveSession[];liveSince?:string|null}
// A stretch of time a channel was on air (lib/live-history.mjs), for Recordings → coverage.
export type LiveSession={streamer_id:string;state:string;started_at:string;seen_at:string;ended_at:string|null};;
// Why the moment was picked: the signals that agreed, and the AI's rating of it (the worker's moment detection).
export const evidenceLabels:Record<string,string>={audio:"audio",chat:"chat activity",speech:"speech reaction",visual:"scene change"};
export const evidenceText=(c:Clip)=>c.evidence?.length?"Selected with: "+c.evidence.map(x=>evidenceLabels[x]??x).join(" + ")+(c.moment_rating!=null?" · moment rating "+c.moment_rating.toFixed(1)+"/10":""):null;
// The worker's quality check on the source and the finished clip: the problems it found, or what it checked.
export function qualityCheck(c:Clip):{issues:string[];text:string}|null{
 const q=c.quality;if(!q&&!c.qualityWarnings?.length)return null;
 const issues=[q&&q.sourceWidth>0&&q.sourceWidth<720?"source below 720p":null,q?.sourceHasAudio===false?"no audio track":null,q?.outputWidth&&q.outputWidth<720?"output below 720p":null,q?.blackFrames===true?"sustained black frames detected":null,...(c.qualityWarnings??[])].filter((x):x is string=>!!x);
 return {issues,text:issues.length?"Quality check: "+issues.join(" · "):q?.outputWidth?"Quality check: "+q.outputWidth+"×"+q.outputHeight+" · audio detected":"Quality check: source video analysed"};
}
// Automatic clips can be rated, to tune which moments get clipped next.
export const RATEABLE=["audio","chat","interval"];
export const postStates:Record<Post["state"],{label:string;tone:string}>={queued:{label:"Queued",tone:"amber"},processing:{label:"Uploading",tone:"amber"},published:{label:"Published",tone:"lime"},failed:{label:"Failed",tone:""},review:{label:"Needs review",tone:"amber"},skipped:{label:"Skipped",tone:""}};
export const postRetryHint=(error:string)=>/auth|token|unauthor|permission|connect/i.test(error)?"Reconnect this publishing account, then retry.":/rate|limit|429|too many/i.test(error)?"The platform is limiting requests. Wait a few minutes, then retry.":/size|duration|resolution|format|codec|dimension/i.test(error)?"Check the clip's length and video format in the editor before retrying.":/network|timeout|tempor|5\d\d|unavailable/i.test(error)?"This may be temporary. Retry when the account or platform is reachable.":"Check the full error details, then retry or reconnect the account.";
// A clip's status with the account the gallery is filtered by: a post's state, or "linked" (set to post, not yet sent).
export type TargetState=Post["state"]|"linked";
export const targetStates:Record<TargetState,{label:string;tone:string}>={...postStates,linked:{label:"Set to post",tone:""}};
export const when=(iso:string)=>new Date(iso).toLocaleString(undefined,{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"});
// Asked before anything that makes a new worker token while the PC is connected: the old token stops working at once.
export const disconnectWarning=(what:string)=>what+" disconnects the PC that's running now: it stops recording and making clips until it gets the new token (paste it, or pair with the code). Go ahead?";
export const NO_POSTS:Post[]=[];
export const byScore=(a:{score?:number;created_at:string},b:{score?:number;created_at:string})=>(b.score??0)-(a.score??0)||b.created_at.localeCompare(a.created_at);
export const sourcePlatforms=["Twitch","YouTube","Kick","TikTok"];
export const platformColor:Record<string,string>={Twitch:"#bba0ff",YouTube:"#ff7b7e",Kick:"#a2f96f",TikTok:"#77dbe1",Instagram:"#ed9ac8",Facebook:"#8ab7ff",X:"#dde1e8",Threads:"#dde1e8"};
