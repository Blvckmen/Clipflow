import { currentUser } from "../../../auth";
import { bucket } from "../../../../db/raw";
import { serveClip } from "../../../../lib/serve-clip";
import { setupTestKey } from "../../../../lib/setup-test.mjs";
export const dynamic="force-dynamic";
// The last setup test's clip, for its owner only (its key is under their own prefix).
export async function GET(request:Request){
 const user=await currentUser();if(!user)return new Response("Sign in first.",{status:401});
 const store=bucket();if(!store)return new Response("Clip storage is not enabled.",{status:404});
 const key=setupTestKey(user.userId);
 if(!await store.head(key))return new Response("No test clip.",{status:404});
 return serveClip(store,key,request,{cache:"private, no-store",contentType:"video/mp4"});
}
