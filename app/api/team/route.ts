import { z } from "zod";
import { currentUser } from "../../auth";
import { database } from "../../../db/raw";
import { INVITE_DAYS, readReaction, readRules, ruleOutcome } from "../../../lib/team.mjs";
import { sameOrigin, teamAccess, teamSummary, workspaceLabel } from "../../../lib/team-access";
import { randomToken, sha256 } from "../../../lib/app-auth.mjs";
export const dynamic="force-dynamic";
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
type ClipRow={id:string;streamer:string|null;created_at:string;duration:number;review:string;edit_rev:number;posted:number};

// Team review (lib/team.mjs).
// GET ?view=settings              the owner's team: members, the invite link's expiry and the rules.
// GET ?view=teams                 how many teams this person clips for (the dashboard's Team review link).
// GET ?view=summary               the owner's clips' team reactions, counted (the clip library's badges).
// GET ?view=clip&clip=<id>[&w=]   one clip's reactions and reaction takes (the editor, and a clipper's clip).
// GET [?w=<workspace>]            a clipper's review list: the workspaces they clip for and the chosen one's clips.
export async function GET(request:Request){
 const user=await currentUser();if(!user)return json({error:"Sign in to see your team."},401);
 const url=new URL(request.url),view=url.searchParams.get("view"),db=database();
 if(view==="settings"){
  const owner=user.userId;
  const [members,invite,rules]=await db.batch([
   db.prepare("SELECT member,name,added_at FROM team_members WHERE workspace=? ORDER BY added_at").bind(owner),
   db.prepare("SELECT expires_at FROM team_invites WHERE workspace=? AND expires_at>?").bind(owner,new Date().toISOString()),
   db.prepare("SELECT approve_at,reject_at FROM team_rules WHERE workspace=?").bind(owner),
  ]);
  const r=rules.results[0] as {approve_at:number|null;reject_at:number|null}|undefined;
  return json({members:(members.results as {member:string;name:string|null;added_at:string}[]).map(m=>({member:m.member,name:m.name??"A clipper",addedAt:m.added_at})),
   invite:invite.results[0]?{expiresAt:(invite.results[0] as {expires_at:string}).expires_at}:null,rules:{approveAt:r?.approve_at??null,rejectAt:r?.reject_at??null}});
 }
 // Whether this person clips for anyone's team: the dashboard's "Team review" link (app/team-link.tsx).
 if(view==="teams"){
  const n=(await db.prepare("SELECT COUNT(*) AS n FROM team_members WHERE member=?").bind(user.userId).first<{n:number}>())?.n??0;
  return json({teams:n});
 }
 if(view==="summary"){
  // Clips waiting for review, and the newest others: the ones the library shows first.
  const ids=(await db.prepare("SELECT id FROM clips WHERE owner=? AND (review='pending' OR created_at>?) ORDER BY created_at DESC LIMIT 400").bind(user.userId,new Date(Date.now()-30*86_400_000).toISOString()).all<{id:string}>()).results.map(r=>r.id);
  return json({summary:await teamSummary(db,user.userId,ids)});
 }
 const access=await teamAccess(db,user,url.searchParams.get("w"));
 if(!access)return json({error:"You're not on this team. Ask its owner for a new invite link."},403);
 if(view==="clip"){
  const clipId=url.searchParams.get("clip")??"";
  const clip=await db.prepare("SELECT id FROM clips WHERE id=? AND owner=?").bind(clipId,access.workspace).first();
  if(!clip)return json({error:"Clip not found."},404);
  const [reactions,takes]=await db.batch([
   db.prepare("SELECT member,name,kind,note,at_sec,updated_at FROM clip_reactions WHERE workspace=? AND clip_id=? ORDER BY updated_at").bind(access.workspace,clipId),
   db.prepare("SELECT id,member,name,duration,has_video,created_at FROM reaction_takes WHERE workspace=? AND clip_id=? ORDER BY created_at").bind(access.workspace,clipId),
  ]);
  type R={member:string;name:string|null;kind:string;note:string|null;at_sec:number|null;updated_at:string};
  type T={id:string;member:string;name:string|null;duration:number;has_video:number;created_at:string};
  return json({role:access.role,
   reactions:(reactions.results as R[]).map(r=>({name:r.member===user.userId?"You":r.name??"A clipper",kind:r.kind,note:r.note,at:r.at_sec,at_iso:r.updated_at,mine:r.member===user.userId})),
   takes:(takes.results as T[]).map(t=>({id:t.id,name:t.member===user.userId?"You":t.name??"A clipper",duration:t.duration,hasVideo:!!t.has_video,createdAt:t.created_at,mine:t.member===user.userId}))});
 }
 // A clipper's review list. Their own workspace counts too when they have one, so an owner can try it.
 const memberships=(await db.prepare("SELECT workspace FROM team_members WHERE member=? ORDER BY added_at").bind(user.userId).all<{workspace:string}>()).results;
 const workspaces=await Promise.all(memberships.map(async m=>({id:m.workspace,label:await workspaceLabel(db,m.workspace)})));
 const clips=(await db.prepare("SELECT c.id,s.name AS streamer,c.created_at,c.duration,c.review,c.edit_rev,EXISTS (SELECT 1 FROM posts p WHERE p.clip_id=c.id AND p.owner=c.owner AND p.state='published') AS posted FROM clips c LEFT JOIN streamers s ON s.id=c.streamer_id AND s.owner=c.owner WHERE c.owner=? AND c.file_key IS NOT NULL AND (c.review='pending' OR c.created_at>?) ORDER BY CASE WHEN c.review='pending' THEN 0 ELSE 1 END,c.created_at DESC LIMIT 120")
  .bind(access.workspace,new Date(Date.now()-14*86_400_000).toISOString()).all<ClipRow>()).results;
 const ids=clips.map(c=>c.id),summary=await teamSummary(db,access.workspace,ids);
 const mine=new Map<string,{kind:string;note:string|null;at:number|null}>();
 for(let i=0;i<ids.length;i+=90){
  const part=ids.slice(i,i+90);
  const rows=(await db.prepare("SELECT clip_id,kind,note,at_sec FROM clip_reactions WHERE workspace=? AND member=? AND clip_id IN ("+part.map(()=>"?").join(",")+")").bind(access.workspace,user.userId,...part).all<{clip_id:string;kind:string;note:string|null;at_sec:number|null}>()).results;
  for(const r of rows)mine.set(r.clip_id,{kind:r.kind,note:r.note,at:r.at_sec});
 }
 return json({workspace:access.workspace,role:access.role,label:await workspaceLabel(db,access.workspace),workspaces,
  clips:clips.map(c=>({id:c.id,streamer:c.streamer,createdAt:c.created_at,duration:c.duration,review:c.review,rev:c.edit_rev,posted:!!c.posted,mine:mine.get(c.id)??null,team:summary[c.id]??null}))});
}

const body=z.discriminatedUnion("action",[
 z.object({action:z.literal("createInvite")}),
 z.object({action:z.literal("revokeInvite")}),
 z.object({action:z.literal("removeMember"),member:z.string().min(1).max(200)}),
 z.object({action:z.literal("rules"),approveAt:z.number().int().nullable(),rejectAt:z.number().int().nullable()}),
 z.object({action:z.literal("react"),w:z.string().max(200).nullable().optional(),clip:z.string().min(1).max(100),kind:z.string(),note:z.string().max(2000).optional(),at:z.number().nullable().optional()}),
 z.object({action:z.literal("unreact"),w:z.string().max(200).nullable().optional(),clip:z.string().min(1).max(100)}),
 z.object({action:z.literal("leave"),w:z.string().min(1).max(200)}),
]);
export async function POST(request:Request){
 const user=await currentUser();if(!user)return json({error:"Sign in first."},401);
 if(!sameOrigin(request))return json({error:"Request origin rejected."},403);
 let input;try{input=body.parse(await request.json());}catch{return json({error:"Check the request and try again."},400);}
 const db=database(),owner=user.userId,now=new Date().toISOString();
 const note=(message:string)=>db.prepare("INSERT INTO events (id,owner,message,created_at) VALUES (?,?,?,?)").bind(crypto.randomUUID(),owner,message,now);
 switch(input.action){
  case "createInvite":{
   // One link at a time: making a new one ends the old one.
   const code=randomToken(),expires=new Date(Date.now()+INVITE_DAYS*86_400_000).toISOString();
   await db.batch([db.prepare("INSERT INTO team_invites (workspace,code_hash,created_at,expires_at) VALUES (?,?,?,?) ON CONFLICT(workspace) DO UPDATE SET code_hash=excluded.code_hash,created_at=excluded.created_at,expires_at=excluded.expires_at").bind(owner,await sha256(code),now,expires),note("Made a team invite link (works for "+INVITE_DAYS+" days).")]);
   return json({link:new URL(request.url).origin+"/team/join?code="+code,expiresAt:expires,message:"Invite link made. Anyone with it can join as a clipper for "+INVITE_DAYS+" days."});
  }
  case "revokeInvite":
   await db.prepare("DELETE FROM team_invites WHERE workspace=?").bind(owner).run();
   return json({message:"The invite link no longer works."});
  case "removeMember":{
   const gone=await db.prepare("DELETE FROM team_members WHERE workspace=? AND member=? RETURNING name").bind(owner,input.member).first<{name:string|null}>();
   if(!gone)return json({error:"That clipper isn't on your team."},404);
   await note("Removed "+(gone.name??"a clipper")+" from the team. Their reactions stay on the clips.").run();
   return json({message:"Removed "+(gone.name??"the clipper")+"."});
  }
  case "rules":{
   const rules=readRules(input);
   if("error" in rules)return json({error:rules.error},400);
   await db.prepare("INSERT INTO team_rules (workspace,approve_at,reject_at,updated_at) VALUES (?,?,?,?) ON CONFLICT(workspace) DO UPDATE SET approve_at=excluded.approve_at,reject_at=excluded.reject_at,updated_at=excluded.updated_at").bind(owner,rules.approveAt,rules.rejectAt,now).run();
   return json({rules,message:"Team rules saved."});
  }
  case "leave":
   await db.prepare("DELETE FROM team_members WHERE workspace=? AND member=?").bind(input.w,owner).run();
   return json({message:"You left the team."});
  case "react":
  case "unreact":{
   const access=await teamAccess(db,user,input.w??null);
   if(!access)return json({error:"You're not on this team."},403);
   const clip=await db.prepare("SELECT c.id,c.review,c.duration,s.name AS streamer FROM clips c LEFT JOIN streamers s ON s.id=c.streamer_id AND s.owner=c.owner WHERE c.id=? AND c.owner=?").bind(input.clip,access.workspace).first<{id:string;review:string;duration:number;streamer:string|null}>();
   if(!clip)return json({error:"Clip not found."},404);
   if(input.action==="unreact"){
    await db.prepare("DELETE FROM clip_reactions WHERE clip_id=? AND member=?").bind(clip.id,owner).run();
    return json({message:"Reaction removed."});
   }
   const reaction=readReaction(input,{duration:clip.duration});
   if("error" in reaction)return json({error:reaction.error},400);
   await db.prepare("INSERT INTO clip_reactions (clip_id,member,workspace,name,kind,note,at_sec,updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(clip_id,member) DO UPDATE SET name=excluded.name,kind=excluded.kind,note=excluded.note,at_sec=excluded.at_sec,updated_at=excluded.updated_at")
    .bind(clip.id,owner,access.workspace,access.name,reaction.kind,reaction.note,reaction.at,now).run();
   // The owner's team rules, only for a clip still waiting for review (never one the owner decided).
   const rules=await db.prepare("SELECT approve_at AS approveAt,reject_at AS rejectAt FROM team_rules WHERE workspace=?").bind(access.workspace).first<{approveAt:number|null;rejectAt:number|null}>();
   let decided:string|null=null;
   if(rules&&(rules.approveAt||rules.rejectAt)){
    const summary=(await teamSummary(db,access.workspace,[clip.id]))[clip.id];
    decided=ruleOutcome(summary,rules,clip.review);
    if(decided){
     const done=await db.prepare("UPDATE clips SET review=?,reviewed_at=? WHERE id=? AND owner=? AND review='pending'").bind(decided,now,clip.id,access.workspace).run();
     if(done.meta.changes)await db.prepare("INSERT INTO events (id,owner,message,created_at) VALUES (?,?,?,?)").bind(crypto.randomUUID(),access.workspace,"Team rule "+(decided==="approved"?"approved":"rejected")+" a clip"+(clip.streamer?" from "+clip.streamer:"")+": "+(decided==="approved"?summary.fire+" 🔥":summary.skip+" 👎")+" from the team.",now).run();
     else decided=null;
    }
   }
   return json({message:decided?"Saved. That was enough for the team rule: the clip is "+decided+".":"Reaction saved.",decided});
  }
 }
}
