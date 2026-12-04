// Who may see a workspace's team review (lib/team.mjs): its owner, and the clippers let in by its invite link.
import type { User } from "../app/auth";
import { memberName, summarize } from "./team.mjs";

export type TeamAccess = { workspace: string; role: "owner" | "clipper"; name: string };

// `workspace` null or the user's own id: the user's own workspace, as its owner.
export async function teamAccess(db: D1Database, user: User, workspace: string | null): Promise<TeamAccess | null> {
  if (!workspace || workspace === user.userId) return { workspace: user.userId, role: "owner", name: memberName(user.displayName, "Owner") };
  const row = await db.prepare("SELECT name FROM team_members WHERE workspace=? AND member=?").bind(workspace, user.userId).first<{ name: string | null }>();
  return row ? { workspace, role: "clipper", name: memberName(row.name ?? user.displayName) } : null;
}

// A same-site request only (the team routes change things with cookies).
export const sameOrigin = (request: Request) => { const o = request.headers.get("origin"); return !o || o === new URL(request.url).origin; };

// The team's reactions and takes on the given clips, counted per clip.
export async function teamSummary(db: D1Database, workspace: string, clipIds: string[]) {
  if (!clipIds.length) return {};
  const out: ReturnType<typeof summarize> = {};
  // D1 takes at most 100 bound values a statement.
  for (let i = 0; i < clipIds.length; i += 90) {
    const ids = clipIds.slice(i, i + 90), marks = ids.map(() => "?").join(",");
    const [reactions, takes] = await db.batch([
      db.prepare("SELECT clip_id,member,name,kind,note,at_sec FROM clip_reactions WHERE workspace=? AND clip_id IN (" + marks + ") ORDER BY updated_at").bind(workspace, ...ids),
      db.prepare("SELECT clip_id FROM reaction_takes WHERE workspace=? AND clip_id IN (" + marks + ")").bind(workspace, ...ids),
    ]);
    Object.assign(out, summarize(reactions.results as never[], takes.results as never[]));
  }
  return out;
}

// The streamers a workspace clips, as its name for its clippers ("Kai, Enzo").
export async function workspaceLabel(db: D1Database, workspace: string) {
  const rows = (await db.prepare("SELECT name FROM streamers WHERE owner=? ORDER BY name LIMIT 4").bind(workspace).all<{ name: string }>()).results;
  return rows.length ? rows.slice(0, 3).map(r => r.name).join(", ") + (rows.length > 3 ? " and more" : "") : "A ClipFlow workspace";
}
