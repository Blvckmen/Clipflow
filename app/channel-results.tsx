"use client";
// How one channel is doing, on its card on the Channels page: its clips and posts, their views, and the clearest thing
// Analytics has learned about its clips (lib/insights.mjs). From the cached Analytics summary (lib/analytics.ts).
import { ArrowUpRight } from "lucide-react";
import type { Analytics } from "./analytics-view";

type Insights = NonNullable<Analytics["insights"]>;
type Finding = Insights["streamers"][number]["findings"][number];
const compact = (n: number) => Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(n);
const plural = (n: number, one: string) => n + " " + one + (n === 1 ? "" : "s");

export function ChannelResults({ stat, findings, onOpen }: { stat?: Analytics["streamers"][number]; findings?: Finding[]; onOpen: () => void }) {
  if (!stat) return null;
  // Solid findings come first, so this is an early sign (said as one) only when there's nothing firmer.
  const f = findings?.[0], perPost = stat.views !== null && stat.posts > 0 ? Math.round(stat.views / stat.posts) : null;
  const facts = [plural(stat.clips, "clip"), stat.approved + " accepted", plural(stat.posts, "post")];
  return <div className="channel-results">
    <div className="channel-results-head"><small>Results</small><button type="button" className="text-button" onClick={onOpen}>Analytics<ArrowUpRight size={12} /></button></div>
    <p className="channel-results-facts">{facts.join(" · ")}{stat.views !== null && <> · <strong>{compact(stat.views)}</strong> views{perPost !== null && stat.posts > 1 && <span className="muted"> ({compact(perPost)} a post)</span>}</>}</p>
    {f ? <p className={"channel-results-finding" + (f.early ? " early" : "")}>{f.early && <span className="tag amber">Early sign</span>} {f.text} <small className="muted">({f.other !== undefined ? f.n + " vs " + f.other : f.n} posts)</small></p>
      : <p className="channel-results-finding muted">{stat.posts ? "Not enough measured posts yet to say which of its clips do best." : stat.clips ? "Nothing posted yet, so no views to learn from." : "No clips yet."}</p>}
  </div>;
}
