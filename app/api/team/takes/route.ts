import { currentUser } from "../../../auth";
import { bucket, database } from "../../../../db/raw";
import { MAX_TAKES_PER_CLIP, MAX_TAKE_BYTES, MAX_TAKE_SECONDS, takeType } from "../../../../lib/team.mjs";
import { sameOrigin, teamAccess } from "../../../../lib/team-access";
export const dynamic="force-dynamic";
// A reaction take recorded in the browser (app/team/record-take.tsx): POST the file itself, with
// ?w=<workspace>&clip=<id>&duration=<seconds>&video=0|1. Kept in R2 at takes/<workspace>/<id>; the owner can lay it
// over the clip in the editor (Extras → Reaction).
export async function POST(request:Request){
 const user=await currentUser();if(!user)return Response.json({error:"Sign in first."},{status:401});
 if(!sameOrigin(request))return Response.json({error:"Request origin rejected."},{status:403});
 const store=bucket();if(!store)return Response.json({error:"Clip storage is not enabled, so takes can't be kept."},{status:409});
 const url=new URL(request.url),db=database(),access=await teamAccess(db,user,url.searchParams.get("w"));
 if(!access)return Response.json({error:"You're not on this team."},{status:403});
 const type=takeType(request.headers.get("content-type"));
 if(!type)return Response.json({error:"This browser recorded a format Clipflow can't use. Try Chrome, Edge or Firefox."},{status:415});
 const declared=Number(request.headers.get("content-length"));
 if(declared>MAX_TAKE_BYTES)return Response.json({error:"That take is too big. Keep it to about the clip's length."},{status:413});
 const duration=Number(url.searchParams.get("duration")),clipId=url.searchParams.get("clip")??"";
 if(!Number.isFinite(duration)||duration<1||duration>MAX_TAKE_SECONDS)return Response.json({error:"A take is 1 to "+MAX_TAKE_SECONDS+" seconds long."},{status:400});
 const clip=await db.prepare("SELECT id FROM clips WHERE id=? AND owner=?").bind(clipId,access.workspace).first();
 if(!clip)return Response.json({error:"Clip not found."},{status:404});
 const mine=(await db.prepare("SELECT COUNT(*) AS n FROM reaction_takes WHERE workspace=? AND clip_id=? AND member=?").bind(access.workspace,clipId,user.userId).first<{n:number}>())?.n??0;
 if(mine>=MAX_TAKES_PER_CLIP)return Response.json({error:"You have "+MAX_TAKES_PER_CLIP+" takes on this clip already. Delete one to record another."},{status:409});
 const bytes=await request.arrayBuffer();
 if(bytes.byteLength<1024||bytes.byteLength>MAX_TAKE_BYTES)return Response.json({error:"That take didn't record properly. Try again."},{status:400});
 const id=crypto.randomUUID(),key="takes/"+access.workspace.replace(/[^\w.-]/g,"_")+"/"+id,now=new Date().toISOString();
 const video=url.searchParams.get("video")==="1"&&type.startsWith("video/");
 await store.put(key,bytes,{httpMetadata:{contentType:type}});
 await db.batch([
  db.prepare("INSERT INTO reaction_takes (id,workspace,clip_id,member,name,file_key,size,duration,has_video,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(id,access.workspace,clipId,user.userId,access.name,key,bytes.byteLength,Math.round(duration*10)/10,video?1:0,now),
  db.prepare("INSERT INTO events (id,owner,message,created_at) VALUES (?,?,?,?)").bind(crypto.randomUUID(),access.workspace,(access.role==="owner"?"You":access.name)+" recorded a "+(video?"video":"voice")+" reaction to a clip. Add it in the editor under Extras → Reaction.",now),
 ]);
 return Response.json({id,message:"Take saved. The owner can add it to the clip."});
}
