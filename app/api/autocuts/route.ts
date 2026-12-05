import { z } from "zod";
import { currentUser } from "../../auth";
import { database } from "../../../db/raw";
import { AUTOCUT, planAutocut, validPlan } from "../../../lib/autocut.mjs";
export const dynamic="force-dynamic";
// AutoCut montages (lib/autocut.mjs). GET ?clips=<id,...>&mode=&length=&pace=: two plans to choose from. GET: the
// workspace's montages, newest first. POST {options, plan}: queue one for the worker PC.
const headers={"Cache-Control":"private, no-store"};
const parse=(json:string|null)=>{if(!json)return null;try{return JSON.parse(json);}catch{return null;}};
const options=z.object({mode:z.enum(AUTOCUT.modes as [string,...string[]]),length:z.number().refine(n=>AUTOCUT.lengths.includes(n)),pace:z.enum(AUTOCUT.paces as [string,...string[]]),transition:z.enum(AUTOCUT.transitions as [string,...string[]]).default("cut")});
const shot=z.object({clip:z.string().uuid(),start:z.number().min(0).max(600),end:z.number().min(0).max(600)});
const body=z.object({title:z.string().trim().max(80).optional(),options,plan:z.object({shots:z.array(shot).min(1).max(AUTOCUT.maxShots)})});
type Row={id:string;created_at:string;edit:string|null;transcript:string|null;signals:string|null;views:number|null;streamer:string|null};

// The user's clips that can go in a montage (an unframed source and a trim), as the planner wants them.
async function usableClips(db:D1Database,owner:string,ids:string[]){
 if(!ids.length)return [];
 const {results}=await db.prepare(`SELECT c.id,c.created_at,c.edit,c.transcript,c.signals,s.name AS streamer,(SELECT max(p.views) FROM posts p WHERE p.clip_id=c.id) AS views
   FROM clips c LEFT JOIN streamers s ON s.id=c.streamer_id WHERE c.owner=? AND c.source_key IS NOT NULL AND c.edit IS NOT NULL AND c.id IN (SELECT value FROM json_each(?))`).bind(owner,JSON.stringify(ids)).all<Row>();
 return results.flatMap(r=>{
  const trim=parse(r.edit)?.trim,signals=parse(r.signals)??{},words=parse(r.transcript);
  if(!trim||!Number.isFinite(trim.start)||!Number.isFinite(trim.end)||trim.end-trim.start<0.5)return [];
  return [{id:r.id,createdAt:r.created_at,trim:{start:trim.start,end:trim.end},words:Array.isArray(words)?words:[],energy:Array.isArray(signals.energy)?signals.energy:[],chat:Array.isArray(signals.chat)?signals.chat:[],views:r.views,streamer:r.streamer}];
 });
}

export async function GET(request:Request){
 const user=await currentUser();if(!user)return Response.json({error:"Sign in to use AutoCut."},{status:401});
 const db=database(),q=new URL(request.url).searchParams,ids=(q.get("clips")??"").split(",").filter(id=>/^[0-9a-f-]{36}$/i.test(id)).slice(0,AUTOCUT.maxClips);
 if(!q.has("clips")){
  // A montage's clip has the montage's id, so one whose clip has arrived is ready even if the worker's report was lost.
  const [{results},prefs]=await Promise.all([
   db.prepare("SELECT a.id,a.title,CASE WHEN m.id IS NOT NULL THEN 'done' WHEN a.state='done' THEN 'making' ELSE a.state END AS state,m.id AS clip_id,a.error,a.created_at FROM autocuts a LEFT JOIN clips m ON m.id=a.id AND m.owner=a.owner WHERE a.owner=? ORDER BY a.created_at DESC LIMIT 20").bind(user.userId).all(),
   db.prepare("SELECT autocut_paused FROM preferences WHERE owner=?").bind(user.userId).first<{autocut_paused:number}>(),
  ]);
  return Response.json({autocuts:results,paused:!!prefs?.autocut_paused},{headers});
 }
 const opts=options.safeParse({mode:q.get("mode")??"montage",length:Number(q.get("length")??15),pace:q.get("pace")??"balanced"});
 if(!opts.success)return Response.json({error:"Choose a mode, length and pace."},{status:400});
 const clips=await usableClips(db,user.userId,ids);
 // &trim=<id>,<start>,<end>: the editor's trim on screen (saved or not) for that clip, in place of its saved one.
 const [tid,ts,te]=(q.get("trim")??"").split(","),start=Number(ts),end=Number(te),own=clips.find(c=>c.id===tid);
 if(own&&ts&&te&&Number.isFinite(start)&&Number.isFinite(end)&&start>=0&&end<=600&&end-start>=0.5)own.trim={start,end};
 if(clips.length<AUTOCUT.minClips)return Response.json({error:"These clips no longer have their original video, so AutoCut can't use them."},{status:400});
 const plans=[0,1].map(v=>planAutocut(clips,opts.data,v));
 return Response.json({plans,clips:clips.map(c=>({id:c.id,streamer:c.streamer}))},{headers});
}

export async function PATCH(request:Request){
 const user=await currentUser();if(!user)return Response.json({error:"Sign in to use AutoCut."},{status:401});
 const b=z.discriminatedUnion("action",[
  z.object({action:z.literal("pause"),paused:z.boolean()}),
  z.object({action:z.literal("stop"),id:z.string().uuid()}),
 ]).safeParse(await request.json().catch(()=>null));
 if(!b.success)return Response.json({error:"Invalid AutoCut control."},{status:400});
 const db=database(),iso=new Date().toISOString();
 if(b.data.action==="pause"){
  await db.prepare("INSERT INTO preferences (owner,mode,autocut_paused) VALUES (?,'review',?) ON CONFLICT(owner) DO UPDATE SET autocut_paused=excluded.autocut_paused").bind(user.userId,Number(b.data.paused)).run();
 }else{
  const row=await db.prepare("UPDATE autocuts SET state='cancelled',error=NULL,updated_at=? WHERE id=? AND owner=? AND state IN ('queued','making') AND NOT EXISTS (SELECT 1 FROM clips WHERE clips.id=autocuts.id AND clips.owner=autocuts.owner) RETURNING id").bind(iso,b.data.id,user.userId).first();
  if(!row)return Response.json({error:"This montage can no longer be stopped."},{status:409});
 }
 return Response.json({ok:true});
}

export async function POST(request:Request){
 const user=await currentUser();if(!user)return Response.json({error:"Sign in to use AutoCut."},{status:401});
 const parsed=body.safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return Response.json({error:"That montage can't be made."},{status:400});
 const db=database(),owner=user.userId,{options:o,plan}=parsed.data;
 const clips=await usableClips(db,owner,[...new Set(plan.shots.map(s=>s.clip))]);
 const why=validPlan(plan,o.length,clips.map(c=>c.id));
 if(why)return Response.json({error:why},{status:400});
 // One at a time per workspace: the worker PC makes them in turn, after live clips.
 const busy=await db.prepare("SELECT 1 FROM autocuts a INDEXED BY autocuts_owner_state WHERE a.owner=? AND a.state IN ('queued','making') AND NOT EXISTS (SELECT 1 FROM clips m WHERE m.id=a.id) LIMIT 1").bind(owner).first();
 if(busy)return Response.json({error:"A montage is already being made. Try again when it's ready."},{status:409});
 const names=[...new Set(clips.map(c=>c.streamer).filter(Boolean))];
 const title=parsed.data.title||(names.length===1?names[0]+" · ":"")+"AutoCut "+o.length+"s";
 const id=crypto.randomUUID(),iso=new Date().toISOString();
 await db.prepare("INSERT INTO autocuts (id,owner,title,options,plan,state,created_at,updated_at) VALUES (?,?,?,?,?,'queued',?,?)").bind(id,owner,title,JSON.stringify(o),JSON.stringify({shots:plan.shots}),iso,iso).run();
 return Response.json({id,title});
}
