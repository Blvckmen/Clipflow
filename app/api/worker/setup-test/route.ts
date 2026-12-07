import { database } from "../../../../db/raw";
import { workerOwner } from "../../../../lib/worker-auth";
import { readReport } from "../../../../lib/setup-test.mjs";
export const dynamic="force-dynamic";
// The worker's progress on a setup test (worker/setup-test.mjs): each step's state as it goes, then done or failed.
// Only the workspace's current test, and only while it's still open: a test replaced from the dashboard is ignored.
export async function POST(request:Request){
 try{
  const db=database(),owner=await workerOwner(request,db);
  if(!owner)return Response.json({error:"Invalid worker token."},{status:401});
  let report;try{report=readReport(await request.json());}catch{report=null;}
  if(!report)return Response.json({error:"Invalid setup test report."},{status:400});
  const r=await db.prepare("UPDATE setup_tests SET state=?,steps=?,error=?,clip_seconds=coalesce(?,clip_seconds),updated_at=? WHERE owner=? AND id=? AND state IN ('queued','running')")
   .bind(report.state,JSON.stringify(report.steps),report.error,report.clipSeconds,new Date().toISOString(),owner,report.id).run();
  // 410: this test was replaced or already finished; the worker stops it.
  if(!r.meta.changes)return Response.json({error:"That test is no longer current."},{status:410});
  return Response.json({ok:true});
 }catch(error){console.error("Setup test report failed",error);return Response.json({error:"Report not saved."},{status:503});}
}
