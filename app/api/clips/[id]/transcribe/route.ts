import { currentUser } from "../../../../auth";
import { database } from "../../../../../db/raw";
export const dynamic="force-dynamic";

// "Add subtitles" in the editor, for a clip made without words (its transcription was too slow while the PC was busy,
// or transcription was off). Turns its subtitles on and queues a re-render that asks the worker to transcribe the
// clip's source first (edit.retranscribe; worker/main.mjs rerender). Never for a clip that already has words, or an
// old clip whose subtitles are part of the picture.
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}){
 const user=await currentUser();if(!user)return Response.json({error:"Sign in to edit clips."},{status:401});
 const origin=request.headers.get("origin");if(origin&&origin!==new URL(request.url).origin)return Response.json({error:"Request origin rejected."},{status:403});
 try{
  const db=database(),{id}=await params;
  const r=await db.prepare(`UPDATE clips SET edit=json_set(edit,'$.captions.on',json('true'),'$.retranscribe',json('true')),edit_rev=edit_rev+1,render_state='queued',render_error=NULL
    WHERE id=? AND owner=? AND edit IS NOT NULL AND coalesce(transcript,'[]') IN ('[]','null','')
    AND coalesce(json_extract(edit,'$.words'),'[]')='[]' AND coalesce(json_extract(source_meta,'$.legacy'),0)=0`).bind(id,user.userId).run();
  if(!r.meta.changes)return Response.json({error:"This clip already has words, or can't be transcribed here."},{status:409});
  const clip=await db.prepare("SELECT edit,edit_rev,render_state FROM clips WHERE id=? AND owner=?").bind(id,user.userId).first<{edit:string;edit_rev:number;render_state:string}>();
  return Response.json({ok:true,edit:clip?JSON.parse(clip.edit):null,rev:clip?.edit_rev??null,renderState:clip?.render_state??"queued"});
 }catch(error){console.error("Transcribe request failed",error);return Response.json({error:"Couldn't queue the transcription. Try again."},{status:503});}
}
