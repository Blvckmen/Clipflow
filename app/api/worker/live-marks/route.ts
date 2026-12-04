import { z } from "zod";
import { database } from "../../../../db/raw";
import { workerOwner } from "../../../../lib/worker-auth";

export async function POST(request:Request){
 try{
  const db=database(),owner=await workerOwner(request,db);
  if(!owner)return Response.json({error:"Invalid worker token."},{status:401});
  let body;try{body=z.object({id:z.string().uuid(),state:z.enum(["done","failed"]),clipId:z.string().uuid().optional(),error:z.string().max(300).optional()}).parse(await request.json());}
  catch{return Response.json({error:"Invalid live mark report."},{status:400});}
  await db.prepare("DELETE FROM live_clip_marks WHERE id=? AND owner=? AND state='queued'").bind(body.id,owner).run();
  return Response.json({ok:true});
 }catch(error){console.error("Live clip mark report failed",error);return Response.json({error:"Live clip mark report not saved."},{status:503});}
}
