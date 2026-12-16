import { currentUser } from "../../../../auth";
import { bucket, database } from "../../../../../db/raw";
import { serveClip } from "../../../../../lib/serve-clip";
import { sameOrigin, teamAccess } from "../../../../../lib/team-access";
export const dynamic="force-dynamic";
type Take={workspace:string;member:string;file_key:string;clip_id:string};
const find=(db:D1Database,id:string)=>db.prepare("SELECT workspace,member,file_key,clip_id FROM reaction_takes WHERE id=?").bind(id).first<Take>();

// Plays a reaction take, for its workspace's owner and clippers.
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){
 const user=await currentUser();if(!user)return new Response("Sign in first.",{status:401});
 const store=bucket();if(!store)return new Response("Storage is not enabled.",{status:404});
 const db=database(),take=await find(db,(await params).id);
 if(!take||!await teamAccess(db,user,take.workspace))return new Response("Take not found.",{status:404});
 const head=await store.head(take.file_key);
 return serveClip(store,take.file_key,request,{cache:"private, max-age=3600",contentType:head?.httpMetadata?.contentType??"video/webm"});
}
// Deletes a take: its owner (the clipper who made it) or the workspace's owner. A clip that uses it keeps the rendered
// file it has; its next render goes without the reaction.
export async function DELETE(request:Request,{params}:{params:Promise<{id:string}>}){
 const user=await currentUser();if(!user)return Response.json({error:"Sign in first."},{status:401});
 if(!sameOrigin(request))return Response.json({error:"Request origin rejected."},{status:403});
 const db=database(),id=(await params).id,take=await find(db,id);
 if(!take||(take.member!==user.userId&&take.workspace!==user.userId))return Response.json({error:"Take not found."},{status:404});
 await db.prepare("DELETE FROM reaction_takes WHERE id=?").bind(id).run();
 await bucket()?.delete(take.file_key);
 return Response.json({message:"Take deleted."});
}
