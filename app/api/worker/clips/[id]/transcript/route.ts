import { z } from "zod";
import { database } from "../../../../../../db/raw";
import { workerOwner } from "../../../../../../lib/worker-auth";

// The worker sends the words it transcribed for a clip that had none ("Add subtitles" in the editor; app/api/clips/
// [id]/transcribe). Stored only while the clip still has no words, so it never replaces a transcript, or words
// corrected by hand. Clears the edit's retranscribe request either way.
const word=z.tuple([z.number().min(0).max(4000),z.number().min(0).max(4000),z.string().max(40)]);
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}){
 try{
  const db=database(),owner=await workerOwner(request,db);
  if(!owner)return Response.json({error:"Invalid worker token."},{status:401});
  let words;try{words=z.object({words:z.array(word).max(20000)}).parse(await request.json()).words;}catch{return Response.json({error:"Invalid transcript."},{status:400});}
  const {id}=await params;
  const r=await db.prepare(`UPDATE clips SET transcript=CASE WHEN coalesce(transcript,'[]') IN ('[]','null','') AND coalesce(json_extract(edit,'$.words'),'[]')='[]' THEN ? ELSE transcript END,
    edit=json_remove(edit,'$.retranscribe') WHERE id=? AND owner=?`).bind(JSON.stringify(words),id,owner).run();
  if(!r.meta.changes)return Response.json({error:"Clip not found."},{status:404});
  return Response.json({ok:true});
 }catch(error){console.error("Transcript save failed",error);return Response.json({error:"Transcript not saved."},{status:503});}
}
