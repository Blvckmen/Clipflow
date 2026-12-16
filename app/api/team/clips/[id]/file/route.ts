import { currentUser } from "../../../../../auth";
import { bucket, database } from "../../../../../../db/raw";
import { serveClip } from "../../../../../../lib/serve-clip";
import { teamAccess } from "../../../../../../lib/team-access";
export const dynamic="force-dynamic";
// Streams a workspace's clip to one of its clippers (?w=<workspace>) or its owner, for team review.
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){
 const user=await currentUser();if(!user)return new Response("Sign in to view clips.",{status:401});
 const store=bucket();if(!store)return new Response("Clip storage is not enabled.",{status:404});
 const db=database(),access=await teamAccess(db,user,new URL(request.url).searchParams.get("w"));
 if(!access)return new Response("You're not on this team.",{status:403});
 const {id}=await params;
 const clip=await db.prepare("SELECT file_key FROM clips WHERE id=? AND owner=?").bind(id,access.workspace).first<{file_key:string|null}>();
 if(!clip?.file_key)return new Response("Clip file not found.",{status:404});
 return serveClip(store,clip.file_key,request,{cache:"private, max-age=3600"});
}
