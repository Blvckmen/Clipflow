"use client";
// The sidebar's "Team review" link, for someone who clips for another workspace's team (joined from an invite link):
// without it, the only way back to their review list was the invite link. Hidden with the Team feature
// (lib/shown-features.mjs) and for anyone on no team.
import { useEffect, useState } from "react";
import { Users } from "lucide-react";
import { SHOWN } from "../lib/shown-features.mjs";

export function TeamLink() {
  const [teams, setTeams] = useState(0);
  useEffect(() => {
    if (!SHOWN.team) return;
    let live = true;
    fetch("/api/team?view=teams", { cache: "no-store" }).then(r => r.ok ? r.json() as Promise<{ teams?: number }> : null).then(b => { if (live) setTeams(b?.teams ?? 0); }).catch(() => {});
    return () => { live = false; };
  }, []);
  if (!SHOWN.team || !teams) return null;
  return <a className="help-link" href="/team" style={{ textDecoration: "none" }}><Users size={17} />Team review</a>;
}
