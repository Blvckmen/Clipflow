import { z } from "zod";
import { database } from "../../../../../db/raw";
import { workerOwner } from "../../../../../lib/worker-auth";
// The worker PC reports an AutoCut montage's progress: making, then done with the clip it became, or failed with why.
const body=z.discriminatedUnion("state",[
 z.object({state:z.literal("making")}),
 z.object({state:z.literal("done"),clipId:z.string().uuid()}),
 z.object({state:z.literal("failed"),error:z.string().max(1000)}),
]);
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}){
 try{
  const db=database(),owner=await workerOwner(request,db);
  if(!owner)return Response.json({error:"Invalid worker token."},{status:401});
  const {id}=await params,parsed=body.safeParse(await request.json().catch(()=>null));
  if(!/^[0-9a-f-]{36}$/i.test(id)||!parsed.success)return Response.json({error:"Invalid body."},{status:400});
  const b=parsed.data,iso=new Date().toISOString();
  const row=b.state==="making"?await db.prepare("UPDATE autocuts SET state='making',updated_at=? WHERE id=? AND owner=? AND state IN ('queued','making') RETURNING id").bind(iso,id,owner).first()
   :b.state==="done"?await db.prepare("UPDATE autocuts SET state='done',clip_id=?,error=NULL,updated_at=? WHERE id=? AND owner=? AND state IN ('queued','making') RETURNING id").bind(b.clipId,iso,id,owner).first()
   :await db.prepare("UPDATE autocuts SET state='failed',error=?,updated_at=? WHERE id=? AND owner=? AND state IN ('queued','making') RETURNING id").bind(b.error.slice(0,300),iso,id,owner).first();
  return row?Response.json({ok:true}):Response.json({error:"Montage not found."},{status:404});
 }catch(error){console.error("AutoCut report failed",error);return Response.json({error:"Not saved."},{status:503});}
}
