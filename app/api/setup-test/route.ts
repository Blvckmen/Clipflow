import { currentUser } from "../../auth";
import { bucket, database } from "../../../db/raw";
import { parseStreamer } from "../../../lib/clipflow";
import { sameOrigin } from "../../../lib/team-access";
import { initialSteps, setupTestKey, viewOf } from "../../../lib/setup-test.mjs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store"};
type Row={id:string;url:string;state:string;steps:string|null;error:string|null;clip_seconds:number|null;created_at:string;updated_at:string};

// Connect worker → Test my setup: the latest test and how far it got (lib/setup-test.mjs). One primary-key read.
export async function GET(){
 const user=await currentUser();if(!user)return Response.json({error:"Sign in first."},{status:401});
 const row=await database().prepare("SELECT id,url,state,steps,error,clip_seconds,created_at,updated_at FROM setup_tests WHERE owner=?").bind(user.userId).first<Row>();
 return Response.json({test:viewOf(row)},{headers});
}

// Starts a test on a channel that's live now: the worker picks it up at its next check-in (within a minute). A new
// test replaces the last one and its clip.
export async function POST(request:Request){
 const user=await currentUser();if(!user)return Response.json({error:"Sign in first."},{status:401});
 if(!sameOrigin(request))return Response.json({error:"Request origin rejected."},{status:403});
 let body:{url?:unknown};try{body=await request.json();}catch{return Response.json({error:"Paste the channel to test."},{status:400});}
 let channel;try{channel=parseStreamer(String(body.url??""));}catch(error){return Response.json({error:(error as Error).message},{status:400});}
 const db=database(),owner=user.userId,now=new Date().toISOString();
 const paired=await db.prepare("SELECT last_seen FROM worker_tokens WHERE owner=?").bind(owner).first<{last_seen:string|null}>();
 if(!paired)return Response.json({error:"Connect your PC first (Connect worker), then test it."},{status:409});
 // One at a time; a test the PC never picked up, or one that went quiet, no longer counts (viewOf).
 const last=viewOf(await db.prepare("SELECT id,url,state,steps,error,clip_seconds,created_at,updated_at FROM setup_tests WHERE owner=?").bind(owner).first<Row>());
 if(last&&(last.state==="queued"||last.state==="running"))return Response.json({error:"A test is already running. Wait for it to finish."},{status:409});
 await bucket()?.delete(setupTestKey(owner));
 const id=crypto.randomUUID();
 await db.prepare("INSERT INTO setup_tests (owner,id,url,state,steps,error,clip_seconds,created_at,updated_at) VALUES (?,?,?,'queued',?,NULL,NULL,?,?) ON CONFLICT(owner) DO UPDATE SET id=excluded.id,url=excluded.url,state='queued',steps=excluded.steps,error=NULL,clip_seconds=NULL,created_at=excluded.created_at,updated_at=excluded.updated_at")
  .bind(owner,id,channel.url,JSON.stringify(initialSteps()),now,now).run();
 const row=await db.prepare("SELECT id,url,state,steps,error,clip_seconds,created_at,updated_at FROM setup_tests WHERE owner=?").bind(owner).first<Row>();
 return Response.json({test:viewOf(row),message:"Test started on "+channel.name+". Your PC picks it up within a minute."},{headers});
}
