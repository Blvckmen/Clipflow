"use client";
// The team's reactions on a clip card in the clip library (team review, lib/team.mjs): 🔥 3 · 👎 1 · 2 notes.
import { useEffect, useState } from "react";
import { REACTIONS, reactionText } from "../lib/team.mjs";

export type TeamSum = { fire: number; ok: number; skip: number; trim: number; notes: { name: string; kind: keyof typeof REACTIONS; note: string; at: number | null }[]; takes: number };

// The owner's clips' team reactions, loaded once the library is shown and again when `refresh` changes.
export function useTeamSummary(on: boolean, refresh: unknown) {
  const [summary, setSummary] = useState<Record<string, TeamSum>>({});
  useEffect(() => {
    if (!on) return;
    let live = true;
    fetch("/api/team?view=summary", { cache: "no-store" }).then(r => r.ok ? r.json() as Promise<{ summary: Record<string, TeamSum> }> : null).then(b => { if (live && b) setSummary(b.summary); }).catch(() => {});
    return () => { live = false; };
  }, [on, refresh]);
  return summary;
}

export function TeamBadge({ s }: { s?: TeamSum }) {
  if (!s) return null;
  const parts = (Object.keys(REACTIONS) as (keyof typeof REACTIONS)[]).filter(k => s[k] > 0).map(k => REACTIONS[k].emoji + s[k]);
  if (!parts.length && !s.takes) return null;
  const title = ["Team: " + parts.join(" "), ...s.notes.map(n => n.name + ": " + reactionText(n)), s.takes ? s.takes + " reaction take" + (s.takes === 1 ? "" : "s") + " (Edit → Extras → Reaction)" : ""].filter(Boolean).join("\n");
  return <span className="team-badge" title={title} aria-label={title}>{parts.join(" ")}{s.notes.length > 0 && <i>💬{s.notes.length}</i>}{s.takes > 0 && <i>🎥{s.takes}</i>}</span>;
}
