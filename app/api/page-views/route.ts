import { currentUser } from "../../auth";
import { database } from "../../../db/raw";
import { pageName, viewDay } from "../../../lib/page-views.mjs";
export const dynamic="force-dynamic";

// POST /api/page-views {page}: counts one view of a dashboard page (lib/page-views.mjs) for the signed-in workspace.
// One upsert, no reads. An unknown page, or a database that's unavailable, is ignored: counting must never get in the way.
export async function POST(request:Request){
 const user=await currentUser();if(!user)return new Response(null,{status:204});
 const body=await request.json().catch(()=>null) as {page?:unknown}|null, page=pageName(body?.page);
 if(!page)return new Response(null,{status:204});
 try{await database().prepare("INSERT INTO page_views(owner,day,page,views) VALUES(?,?,?,1) ON CONFLICT(owner,day,page) DO UPDATE SET views=views+1").bind(user.userId,viewDay(),page).run();}
 catch(error){console.error("Page view not counted",error);}
 return new Response(null,{status:204});
}
