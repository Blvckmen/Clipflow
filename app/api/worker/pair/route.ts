import { env } from "cloudflare:workers";
import { database } from "../../../../db/raw";
import { hashToken, newToken } from "../../../../lib/worker-auth";
import { hashPairCode, normalizePairCode } from "../../../../lib/pairing.mjs";
export const dynamic="force-dynamic";
const MAX_BODY=4096,PAIR_TRIES_PER_MINUTE=12;
async function limited(request:Request,db:D1Database){
 const now=Date.now(),iso=new Date(now).toISOString(),windowStart=new Date(now-60_000).toISOString();
 const ip=request.headers.get("cf-connecting-ip")??"unknown",pepper=(env as {TOKEN_KEY?:string}).TOKEN_KEY??"clipflow-worker-pair";
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(pepper+"\0"+ip));
 const fingerprint=[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,"0")).join("");
 const row=await db.prepare(`INSERT INTO sync_state (key,at,note) VALUES (?,?, '1')
  ON CONFLICT(key) DO UPDATE SET
   note=CASE WHEN sync_state.at<=? THEN '1' ELSE CAST(CAST(coalesce(sync_state.note,'0') AS INTEGER)+1 AS TEXT) END,
   at=CASE WHEN sync_state.at<=? THEN excluded.at ELSE sync_state.at END
  RETURNING CAST(note AS INTEGER) AS attempts`)
  .bind("worker_pair_rate:"+fingerprint,iso,windowStart,windowStart).first<{attempts:number}>();
 // Reap stale per-IP counters at most hourly; addresses stay keyed and never stored in clear text.
 const cleanup=await db.prepare(`INSERT INTO sync_state (key,at,note) VALUES ('worker_pair_rate_cleanup',?,NULL)
  ON CONFLICT(key) DO UPDATE SET at=excluded.at WHERE sync_state.at<? RETURNING key`)
  .bind(iso,new Date(now-60*60_000).toISOString()).first();
 if(cleanup)await db.prepare("DELETE FROM sync_state WHERE key LIKE 'worker_pair_rate:%' AND at<?").bind(new Date(now-24*60*60_000).toISOString()).run();
 return (row?.attempts??0)>PAIR_TRIES_PER_MINUTE;
}
async function readSmallJson(request:Request){
 const declared=Number(request.headers.get("content-length"));
 if(Number.isFinite(declared)&&declared>MAX_BODY)throw new RangeError("Request body too large.");
 const reader=request.body?.getReader();if(!reader)throw new Error("Missing request body.");
 const chunks:Uint8Array[]=[];let size=0;
 try{
  for(;;){const next=await reader.read();if(next.done)break;size+=next.value.byteLength;if(size>MAX_BODY){await reader.cancel();throw new RangeError("Request body too large.");}chunks.push(next.value);}
 }finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 return JSON.parse(new TextDecoder().decode(bytes));
}
// A PC trades a pairing code from Connect worker for a worker token (worker/pair.mjs). Like Create worker token, the
// new token replaces (revokes) any earlier one. The code works once: it's deleted in the same statement that finds it.
export async function POST(request:Request){
 const wrong=()=>Response.json({error:"That code is wrong or has expired. Make a new one under Connect worker in the dashboard."},{status:400});
 try{
  const db=database();
  if(await limited(request,db))return Response.json({error:"Too many pairing attempts. Wait a minute and try again."},{status:429,headers:{"Cache-Control":"no-store","Retry-After":"60"}});
  let body:{code?:unknown}|null;
  try{body=await readSmallJson(request) as {code?:unknown};}
  catch(error){if(error instanceof RangeError)return Response.json({error:"Request body too large."},{status:413});return wrong();}
  const code=normalizePairCode(body?.code);
  if(!code)return wrong();
  const now=new Date().toISOString();
  const row=await db.prepare("DELETE FROM pairing_codes WHERE code_hash=? AND expires_at>? RETURNING owner").bind(await hashPairCode(code),now).first<{owner:string}>();
  if(!row)return wrong();
  const token=newToken();
  await db.batch([
   db.prepare("INSERT INTO worker_tokens (owner,token_hash,created_at,last_seen) VALUES (?,?,?,NULL) ON CONFLICT(owner) DO UPDATE SET token_hash=excluded.token_hash,created_at=excluded.created_at,last_seen=NULL,last_error=NULL,last_error_at=NULL").bind(row.owner,await hashToken(token),now),
   db.prepare("INSERT INTO events (id,owner,message,created_at) VALUES (?,?,?,?)").bind(crypto.randomUUID(),row.owner,"Paired a PC with a pairing code. Any previous worker token was revoked.",now),
  ]);
  return Response.json({token,url:new URL(request.url).origin},{headers:{"Cache-Control":"private, no-store"}});
 }catch(error){console.error("Pairing failed",error);return Response.json({error:"Pairing didn't work this time. Try again in a minute."},{status:503});}
}
