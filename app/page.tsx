import { redirect } from "next/navigation";
import Dashboard from "./workspace";
import { Landing } from "./landing";
import { currentUser, signInPath } from "./auth";
import { database } from "../db/raw";
import { SHOWN } from "../lib/shown-features.mjs";
export const dynamic = "force-dynamic";

// Home. Signed out: the landing page, decided here so the browser doesn't first ask for a dashboard it can't have.
// Someone who only clips for another workspace's team (no channels of their own) goes to their review list; ?own=1
// (the team page's "Your own workspace") opens their own workspace instead.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await currentUser(), params = await searchParams;
  // A sign-in that failed (e.g. not invited while sign-ups are closed) comes back as ?signin_error=.
  const problem = typeof params.signin_error === "string" ? params.signin_error.slice(0, 300) : undefined;
  if (!user) return <Landing signIn={signInPath()} error={problem || undefined} />;
  if (SHOWN.team && params.own === undefined) {
    const row = await database().prepare("SELECT EXISTS (SELECT 1 FROM team_members WHERE member=?) AND NOT EXISTS (SELECT 1 FROM streamers WHERE owner=?) AS clipper").bind(user.userId, user.userId).first<{ clipper: number }>().catch(() => null);
    if (row?.clipper) redirect("/team");
  }
  return <Dashboard />;
}
