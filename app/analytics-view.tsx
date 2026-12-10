"use client";
// The Analytics page: how posts are doing on the platforms (views, likes, comments, from Zernio about hourly) and
// what Clipflow did (clips captured and reviewed, posts published), overall, per streamer and per account.
import { useState, type ReactNode } from "react";
import { ExternalLink } from "lucide-react";

type Num = number | null;
export type Analytics = {
  totals: { published: number; views: Num; likes: Num; comments: Num; shares: Num; saves: Num; measured: number; metrics_at: string | null; failed: number; waiting: number } | null;
  clips: { total: number; approved: Num; rejected: Num; pending: Num; chat: Num; audio: Num } | null;
  top: { id: string; clip_id: string; platform: string; permalink: string | null; published_at: string | null; views: Num; likes: Num; comments: Num; shares: Num; saves: Num; streamer: string | null; account: string | null }[];
  streamers: { id: string; name: string; platform: string; clips: number; approved: number; chat: number; posts: number; views: Num; likes: Num }[];
  accounts: { id: string; platform: string; username: string; posts: number; views: Num; likes: Num; comments: Num; failed: number }[];
  daily: { posts: { day: string; n: number }[]; clips: { day: string; n: number }[] };
  syncedAt: string | null; noAccess: boolean;
  // What works (lib/insights.mjs): findings for the workspace and each streamer with enough measured posts, and the
  // chat weight the worker learned for each streamer.
  insights?: { all: Finding[]; measured: number; streamers: { id: string; name: string; findings: Finding[]; chatWeight: number | null }[] };
};
type Finding = { kind: string; text: string; ratio: number; n: number; other?: number; early?: boolean };

const compact = (n: Num) => n === null || n === undefined ? "—" : Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(n);
const full = (n: Num) => n === null || n === undefined ? "—" : Intl.NumberFormat().format(n);
const day = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric" });
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

// One series of daily counts as thin bars; hovering a bar shows its day and value.
function DailyBars({ title, unit, data }: { title: string; unit: string; data: { day: string; n: number }[] }) {
  const max = Math.max(1, ...data.map(d => d.n)), total = data.reduce((a, d) => a + d.n, 0);
  return <figure className="daily-bars">
    <figcaption><strong>{title}</strong><span>{total} in 14 days</span></figcaption>
    <div className="bars" role="img" aria-label={title + ": " + data.map(d => day(d.day) + " " + d.n).join(", ")}>
      {data.map(d => <div key={d.day} className="bar-slot" tabIndex={0} data-tip={day(d.day) + ": " + d.n + " " + unit + (d.n === 1 ? "" : "s")}>
        <div className="bar" style={{ height: d.n ? Math.max(4, (d.n / max) * 100) + "%" : 0 }} />
      </div>)}
    </div>
    <div className="bar-axis"><span>{day(data[0].day)}</span><span>{day(data[data.length - 1].day)}</span></div>
  </figure>;
}

// Which clips do best, from measured posts, and what the worker now leans on when it picks moments.
function WhatWorks({ insights }: { insights: NonNullable<Analytics["insights"]> }) {
  const lean = (w: number) => w > 0.55 ? "leans on chat (" + Math.round(w * 100) + "%) when picking moments" : w < 0.45 ? "leans on loudness (" + Math.round((1 - w) * 100) + "%) when picking moments" : "weighs chat and loudness evenly";
  const empty = !insights.all.length && !insights.streamers.length;
  const anyEarly = [...insights.all, ...insights.streamers.flatMap(s => s.findings)].some(f => f.early);
  // "4 vs 12 posts" when both sides are known (the group, then what it was compared with); an early sign says so.
  const item = (f: Finding) => <li key={f.kind} className={f.early ? "early" : undefined}>{f.early && <span className="tag amber">Early sign</span>} {f.text} <small className="muted">({f.other !== undefined ? f.n + " vs " + f.other : f.n} posts)</small></li>;
  return <section className="panel what-works"><div className="panel-heading"><div><h2>What works</h2><p>From {insights.measured} measured post{insights.measured === 1 ? "" : "s"}: typical (median) views, compared{anyEarly ? ". An early sign rests on fewer than 8 posts on one side, so a few more posts can change it." : ""}</p></div></div>
    {empty ? <div className="empty"><p>Clipflow needs at least 10 measured posts{insights.measured ? " (" + insights.measured + " so far)" : ""} before it can say which kinds of clips do best. It keeps learning as views come in.</p></div>
      : <div className="what-works-body">
        {insights.all.length > 0 && <div className="what-works-group"><strong>All streamers</strong><ul>{insights.all.map(item)}</ul></div>}
        {insights.streamers.map(s => <div key={s.id} className="what-works-group"><strong>{s.name}</strong><ul>
          {s.findings.map(item)}
          {s.chatWeight !== null && <li className="learned">The worker {lean(s.chatWeight)} for {s.name}.</li>}
        </ul></div>)}
      </div>}
  </section>;
}

export function AnalyticsView({ analytics, hasAccounts, brand, platformName, onConnect }: { analytics: Analytics | null; hasAccounts: boolean; brand: (name: string) => ReactNode; platformName: (p: string) => string; onConnect: () => void }) {
  // Channels with nothing captured or posted yet are folded away, so a long Channels list isn't a page of zeros.
  const [allStreamers, setAllStreamers] = useState(false);
  const active = analytics?.streamers.filter(s => s.clips || s.posts) ?? [], quiet = (analytics?.streamers.length ?? 0) - active.length;
  const streamerRows = allStreamers || !active.length ? analytics?.streamers ?? [] : active;
  if (!analytics?.totals || !analytics.clips) return <section className="panel"><div className="empty tall"><h3>Loading analytics…</h3></div></section>;
  const t = analytics.totals, c = analytics.clips;
  const engagement = t.views ? ((t.likes ?? 0) + (t.comments ?? 0) + (t.shares ?? 0) + (t.saves ?? 0)) / t.views : null;
  const status = analytics.noAccess ? "Your Zernio plan doesn't include analytics, so views and likes can't be read. Clipflow's own numbers below still update."
    : !t.published ? "Views, likes and comments appear here once clips are posted."
    : t.measured ? "Views, likes and comments come from the platforms through Zernio, refreshed about hourly" + ((analytics.syncedAt ?? t.metrics_at) ? "; last read " + when((analytics.syncedAt ?? t.metrics_at)!) : "") + "."
    : "Posts are published; their first numbers arrive within about an hour.";
  const tile = (label: string, value: string, detail: string) => <div className="metric"><div>{label}</div><strong>{value}</strong><p>{detail}</p></div>;
  return <>
    <div className="stats">
      {tile("Views", compact(t.views), t.measured ? "Across " + t.measured + " measured post" + (t.measured === 1 ? "" : "s") : "Not measured yet")}
      {tile("Likes", compact(t.likes), (t.comments ?? 0) + " comments · " + (t.shares ?? 0) + " shares · " + (t.saves ?? 0) + " saves")}
      {tile("Engagement rate", engagement === null ? "—" : (engagement * 100).toFixed(1) + "%", "Likes, comments, shares and saves per view")}
      {tile("Posts published", String(t.published), t.waiting + " waiting · " + t.failed + " failed")}
    </div>
    <p className="analytics-note">{status}</p>

    <div className="analytics-grid">
      <section className="panel"><div className="panel-heading"><div><h2>Activity</h2><p>Last 14 days (UTC)</p></div></div>
        <div className="daily-pair"><DailyBars title="Clips captured" unit="clip" data={analytics.daily.clips} /><DailyBars title="Posts published" unit="post" data={analytics.daily.posts} /></div></section>
      <section className="panel"><div className="panel-heading"><div><h2>Clips</h2><p>Everything the worker has captured</p></div></div>
        <div className="clip-breakdown">
          <div><strong>{c.total}</strong><span>captured</span></div>
          <div><strong>{c.approved ?? 0}</strong><span>accepted</span></div>
          <div><strong>{c.rejected ?? 0}</strong><span>rejected</span></div>
          <div><strong>{c.pending ?? 0}</strong><span>waiting for review</span></div>
          <div><strong>{c.chat ?? 0}</strong><span>from chat spikes</span></div>
          <div><strong>{c.audio ?? 0}</strong><span>from loud moments</span></div>
        </div></section>
    </div>

    {analytics.insights && <WhatWorks insights={analytics.insights} />}

    <section className="panel analytics-table"><div className="panel-heading"><div><h2>Top posts</h2><p>Most viewed first</p></div></div>
      {analytics.top.length ? <div className="table-scroll"><table className="phone-cards stat-cards"><thead><tr><th>Clip</th><th>Account</th><th>Posted</th><th className="num">Views</th><th className="num">Likes</th><th className="num">Comments</th><th className="num">Shares</th><th></th></tr></thead>
        <tbody>{analytics.top.map(p => <tr key={p.id}><td className="s-name"><strong>{p.streamer ?? "Removed streamer"}</strong></td><td className="s-sub"><span className="inline-brand">{brand(platformName(p.platform))}@{p.account ?? "removed"}</span></td><td className="s-sub">{p.published_at ? when(p.published_at) : "—"}</td><td className="num" data-label="Views">{full(p.views)}</td><td className="num" data-label="Likes">{full(p.likes)}</td><td className="num" data-label="Comments">{full(p.comments)}</td><td className="num" data-label="Shares">{full(p.shares)}</td><td className="s-link">{p.permalink && <a href={p.permalink} target="_blank" rel="noreferrer">View <ExternalLink size={11} /></a>}</td></tr>)}</tbody></table></div>
        : <div className="empty"><p>Nothing posted yet.</p>{!hasAccounts && <button className="secondary" onClick={onConnect}>Connect an account</button>}</div>}
    </section>

    <div className="analytics-grid">
      <section className="panel analytics-table"><div className="panel-heading"><div><h2>By streamer</h2><p>Which channels make the clips that do well</p></div></div>
        {analytics.streamers.length ? <><div className="table-scroll"><table className="phone-cards stat-cards"><thead><tr><th>Streamer</th><th className="num">Clips</th><th className="num">Accepted</th><th className="num">Posts</th><th className="num">Views</th><th className="num" title="Views per post">Per post</th></tr></thead>
          <tbody>{streamerRows.map(s => <tr key={s.id}><td className="s-name"><span className="inline-brand">{brand(s.platform)}<strong>{s.name}</strong></span></td><td className="num" data-label="Clips">{s.clips}</td><td className="num" data-label="Accepted">{s.approved}</td><td className="num" data-label="Posts">{s.posts}</td><td className="num" data-label="Views">{full(s.views)}</td><td className="num" data-label="Per post">{s.posts && s.views !== null ? full(Math.round(s.views / s.posts)) : "—"}</td></tr>)}</tbody></table></div>{active.length > 0 && quiet > 0 && <button type="button" className="text-button analytics-more" onClick={() => setAllStreamers(v => !v)}>{allStreamers ? "Hide channels with no clips yet" : "Show " + quiet + " more channel" + (quiet === 1 ? "" : "s") + " with no clips yet"}</button>}</>
          : <div className="empty"><p>No streamers yet.</p></div>}
      </section>
      <section className="panel analytics-table"><div className="panel-heading"><div><h2>By account</h2><p>How each account is doing</p></div></div>
        {analytics.accounts.length ? <div className="table-scroll"><table className="phone-cards stat-cards"><thead><tr><th>Account</th><th className="num">Posts</th><th className="num">Views</th><th className="num">Likes</th><th className="num">Comments</th><th className="num">Failed</th></tr></thead>
          <tbody>{analytics.accounts.map(a => <tr key={a.id}><td className="s-name"><span className="inline-brand">{brand(platformName(a.platform))}@{a.username}</span></td><td className="num" data-label="Posts">{a.posts}</td><td className="num" data-label="Views">{full(a.views)}</td><td className="num" data-label="Likes">{full(a.likes)}</td><td className="num" data-label="Comments">{full(a.comments)}</td><td className="num" data-label="Failed">{a.failed}</td></tr>)}</tbody></table></div>
          : <div className="empty"><p>No accounts connected.</p><button className="secondary" onClick={onConnect}>Connect an account</button></div>}
      </section>
    </div>
  </>;
}
