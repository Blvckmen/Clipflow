import { currentUser } from "../../../auth";
import { database } from "../../../../db/raw";
export const dynamic="force-dynamic";
// A recording's heat strip (loudness and chat), for the Recordings player. Kept out of the dashboard load because
// each one is a few thousand numbers.
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}){
 const user=await currentUser();if(!user)return Response.json({error:"Sign in to see recordings."},{status:401});
 const {id}=await params;
 const db=database();
 const row=await db.prepare("SELECT signals,streamer_id,started_at,ended_at,duration FROM recordings WHERE id=? AND owner=?").bind(id,user.userId).first<{signals:string|null;streamer_id:string;started_at:string;ended_at:string|null;duration:number|null}>();
 if(!row)return Response.json({error:"Recording not found."},{status:404});
 let signals=null;try{signals=row.signals?JSON.parse(row.signals):null;}catch{/* unreadable: no strip */}
 const end=row.ended_at??new Date(Date.parse(row.started_at)+(row.duration??0)*1000).toISOString();
 const {results}=await db.prepare("SELECT created_at,duration,reason FROM clips WHERE owner=? AND streamer_id=? AND reason IN ('audio','chat','interval','command','event','marker','crowd','viewer') AND created_at>=? AND created_at<=? ORDER BY created_at LIMIT 500").bind(user.userId,row.streamer_id,row.started_at,new Date(Date.parse(end)+5*60_000).toISOString()).all<{created_at:string;duration:number;reason:string}>();
 const capturedMoments=results.map(c=>({at:Math.max(0,(Date.parse(c.created_at)-Date.parse(row.started_at))/1000),duration:c.duration,reason:c.reason}));
 return Response.json({signals,capturedMoments},{headers:{"Cache-Control":"private, max-age=60"}});
}
