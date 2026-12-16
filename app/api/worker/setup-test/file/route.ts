import { bucket, database } from "../../../../../db/raw";
import { workerOwner } from "../../../../../lib/worker-auth";
import { MAX_TEST_CLIP_BYTES, setupTestKey } from "../../../../../lib/setup-test.mjs";
export const dynamic="force-dynamic";
// The setup test's clip (worker/setup-test.mjs), uploaded like a real clip but kept outside the library at
// setup-tests/<owner>/clip.mp4, for the current running test only (x-setup-test: its id).
export async function PUT(request:Request){
 try{
  const db=database(),owner=await workerOwner(request,db);
  if(!owner)return Response.json({error:"Invalid worker token."},{status:401});
  const store=bucket();if(!store)return Response.json({error:"Clip storage is not enabled."},{status:501});
  const id=request.headers.get("x-setup-test")??"";
  const open=await db.prepare("SELECT 1 FROM setup_tests WHERE owner=? AND id=? AND state='running'").bind(owner,id).first();
  if(!open)return Response.json({error:"That test is no longer current."},{status:410});
  const declared=Number(request.headers.get("content-length"));
  if(!Number.isFinite(declared)||declared<=0||declared>MAX_TEST_CLIP_BYTES)return Response.json({error:"Test clip too large."},{status:413});
  const bytes=await request.arrayBuffer();
  if(!bytes.byteLength||bytes.byteLength>MAX_TEST_CLIP_BYTES)return Response.json({error:"Test clip too large."},{status:413});
  await store.put(setupTestKey(owner),bytes,{httpMetadata:{contentType:"video/mp4"}});
  return Response.json({ok:true});
 }catch(error){console.error("Setup test upload failed",error);return Response.json({error:"Test clip not saved."},{status:503});}
}
