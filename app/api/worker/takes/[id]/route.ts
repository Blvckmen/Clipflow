import { bucket, database } from "../../../../../db/raw";
import { workerOwner } from "../../../../../lib/worker-auth";
import { serveClip } from "../../../../../lib/serve-clip";
export const dynamic="force-dynamic";
// Lets the owner's worker download a reaction take to lay over a clip it re-renders (edit.reaction).
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){
 const db=database(),owner=await workerOwner(request,db);
 if(!owner)return Response.json({error:"Invalid worker token."},{status:401});
 const store=bucket();if(!store)return Response.json({error:"Storage is not enabled."},{status:404});
 const {id}=await params;
 const row=await db.prepare("SELECT file_key FROM reaction_takes WHERE id=? AND workspace=?").bind(id,owner).first<{file_key:string}>();
 if(!row)return Response.json({error:"Take not found."},{status:404});
 return serveClip(store,row.file_key,request,{cache:"private, no-store",contentType:"application/octet-stream"});
}
