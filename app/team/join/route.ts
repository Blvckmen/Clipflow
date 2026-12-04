import { currentUser, signInPath } from "../../auth";
import { database } from "../../../db/raw";
import { sha256 } from "../../../lib/app-auth.mjs";
import { MAX_MEMBERS, memberName } from "../../../lib/team.mjs";
export const dynamic="force-dynamic";
// A team invite link (/team/join?code=…, made in Settings → Team): signs the visitor in first if needed (the sign-in
// comes back here; a live invite lets a new account in even while sign-ups are closed), then adds them to the
// workspace as a clipper and opens their review list.
export async function GET(request:Request){
 const url=new URL(request.url),origin=url.origin,code=url.searchParams.get("code")??"";
 const back=(message:string)=>Response.redirect(origin+"/team?problem="+encodeURIComponent(message),302);
 if(!/^[0-9a-f]{64}$/.test(code))return back("That invite link isn't complete. Ask for the link again.");
 const user=await currentUser();
 if(!user){
  const path=signInPath();
  if(path==="/")return back("Sign in to Clipflow first, then open the invite link again.");
  return Response.redirect(origin+path+(path.includes("?")?"&":"?")+"return_to="+encodeURIComponent("/team/join?code="+code),302);
 }
 const db=database(),now=new Date().toISOString();
 const invite=await db.prepare("SELECT workspace FROM team_invites WHERE code_hash=? AND expires_at>?").bind(await sha256(code),now).first<{workspace:string}>();
 if(!invite)return back("That invite link has expired or was replaced. Ask the owner for a new one.");
 if(invite.workspace===user.userId)return Response.redirect(origin+"/",302);
 const count=(await db.prepare("SELECT COUNT(*) AS n FROM team_members WHERE workspace=?").bind(invite.workspace).first<{n:number}>())?.n??0;
 const already=await db.prepare("SELECT 1 FROM team_members WHERE workspace=? AND member=?").bind(invite.workspace,user.userId).first();
 if(!already){
  if(count>=MAX_MEMBERS)return back("This team is full ("+MAX_MEMBERS+" clippers). Ask the owner to remove someone first.");
  const name=memberName(user.displayName);
  await db.batch([
   db.prepare("INSERT INTO team_members (workspace,member,name,role,added_at) VALUES (?,?,?,'clipper',?) ON CONFLICT DO NOTHING").bind(invite.workspace,user.userId,name,now),
   db.prepare("INSERT INTO events (id,owner,message,created_at) VALUES (?,?,?,?)").bind(crypto.randomUUID(),invite.workspace,name+" joined your team as a clipper.",now),
  ]);
 }
 return Response.redirect(origin+"/team?w="+encodeURIComponent(invite.workspace),302);
}
