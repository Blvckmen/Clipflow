// Reads how published posts are doing (views, likes, comments, shares, saves) from Zernio, which refreshes them
// about hourly, and stores them on Clipflow's posts. Runs from the once-a-minute cron trigger but only does the
// work for each Zernio connection once an hour.
import { listAnalytics, ZernioError, type ZernioMetrics } from "./zernio";
import { keyConnection, listKeys, siteConnection, type Connection } from "./zernio-keys";
import { findings, learnedChatWeight, viewProfile } from "./insights.mjs";

type Env = Cloudflare.Env;
// SCAN_MS: how often the cron looks for workspaces to sync at all (each connection still syncs hourly); looking every
// minute read more D1 rows than everything else together.
const EVERY_MS = 60 * 60_000, SCAN_MS = 10 * 60_000, NO_ACCESS_RETRY_MS = 24 * 3600_000, MAX_PAGES = 5;
const count = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.round(n) : null);

// Every key a workspace's published posts went out with: its own keys, plus the site's shared key while any of its
// accounts still posts with that one (an account keeps the key it was connected with).
async function readers(env: Env, db: D1Database, owner: string): Promise<Connection[]> {
  const own = await Promise.all((await listKeys(db, owner)).map(k => keyConnection(env, k)));
  const site = siteConnection(env);
  const usesSite = site && await db.prepare("SELECT 1 FROM accounts WHERE owner=? AND provider='zernio' AND zernio_key_id IS NULL LIMIT 1").bind(owner).first();
  return usesSite ? [...own, site] : own;
}

type PostNumbers = { id: string; views: number | null; likes: number | null; comments: number | null; shares: number | null; saves: number | null; metrics_at: string | null };
// A workspace's published posts by "<platform>|<platform's post id>" (media_id) and "<platform>|<Zernio post id>"
// (container_id).
type Published = { media: Map<string, PostNumbers[]>; sent: Map<string, PostNumbers[]> };

export async function publishedPosts(db: D1Database, owner: string): Promise<Published> {
  const { results } = await db.prepare("SELECT id,platform,media_id,container_id,views,likes,comments,shares,saves,metrics_at FROM posts INDEXED BY posts_owner_state WHERE owner=? AND state='published'")
    .bind(owner).all<PostNumbers & { platform: string; media_id: string | null; container_id: string | null }>();
  const media = new Map<string, PostNumbers[]>(), sent = new Map<string, PostNumbers[]>();
  const add = (map: Map<string, PostNumbers[]>, k: string, row: PostNumbers) => { const list = map.get(k); if (list) list.push(row); else map.set(k, [row]); };
  for (const { platform, media_id, container_id, ...row } of results) {
    if (media_id) add(media, platform + "|" + media_id, row);
    if (container_id) add(sent, platform + "|" + container_id, row);
  }
  return { media, sent };
}

/** The published posts a Zernio entry is about: by the platform's post id, or by the Zernio post they were sent as. */
export function matches(published: Published, platform: string, platformPostId: string | undefined, zernioId: string | undefined): PostNumbers[] {
  const found = [...(platformPostId ? published.media.get(platform + "|" + platformPostId) ?? [] : []), ...(zernioId ? published.sent.get(platform + "|" + zernioId) ?? [] : [])];
  return [...new Set(found)];
}

export async function syncAnalytics(env: Env, now = Date.now()) {
  const db = env.DB!;
  const scanned = await db.prepare("SELECT at FROM sync_state WHERE key='analytics:scan'").first<{ at: string }>();
  if (scanned && now - Date.parse(scanned.at) < SCAN_MS && now >= Date.parse(scanned.at)) return;
  await db.prepare("INSERT INTO sync_state (key,at,note) VALUES ('analytics:scan',?,NULL) ON CONFLICT(key) DO UPDATE SET at=excluded.at").bind(new Date(now).toISOString()).run();
  // Only workspaces that have something published through Zernio. The LIMIT 1 subquery stops at the first published
  // post; the EXISTS form this replaced walked every published post per account (about 33k rows a run, over half of
  // all D1 reads, which pushed the site past D1's daily read allowance).
  const { results: owners } = await db.prepare("SELECT o.owner FROM (SELECT DISTINCT owner FROM accounts WHERE provider='zernio') o WHERE (SELECT 1 FROM posts p WHERE p.owner=o.owner AND p.state='published' LIMIT 1) IS NOT NULL").all<{ owner: string }>();
  for (const { owner } of owners) {
    let measured = false, mine: Published | null = null;
    for (const connection of await readers(env, db, owner).catch(() => [] as Connection[])) {
      const key = "analytics:" + owner + ":" + (connection.keyId ?? "site");
      const last = await db.prepare("SELECT at,note FROM sync_state WHERE key=?").bind(key).first<{ at: string; note: string | null }>();
      const wait = last?.note === "no-access" ? NO_ACCESS_RETRY_MS : EVERY_MS;
      if (last && now - Date.parse(last.at) < wait) continue;
      let note: string | null = null;
      try {
        const updates: D1PreparedStatement[] = [], iso = new Date(now).toISOString();
        // The workspace's published posts, read once (one row each) and matched here: an UPDATE per Zernio post that
        // looked its own match up read several rows each, for every post Zernio lists, every hour.
        mine ??= await publishedPosts(db, owner);
        for (let page = 1; page <= MAX_PAGES; page++) {
          const { posts, pages, access } = await listAnalytics(connection, page);
          if (!access) { note = "no-access"; break; }
          for (const post of posts) {
            const entries = post.platforms?.length ? post.platforms : [{ platform: post.platform ?? "", platformPostId: undefined, analytics: post.analytics }];
            for (const entry of entries) {
              const m: ZernioMetrics = entry.analytics ?? {};
              const n = [count(m.views), count(m.likes), count(m.comments), count(m.shares), count(m.saves)] as const;
              // Clipflow's posts by the platform's post id, or by the Zernio post they were sent as. Only posts whose
              // numbers changed (or were never read) are written: rewriting every post hourly used most of D1's daily
              // write allowance. When the numbers were last read is sync_state's time (analyticsSummary syncedAt).
              for (const row of matches(mine, entry.platform, entry.platformPostId, post.latePostId ?? post._id)) {
                if (row.metrics_at !== null && row.views === n[0] && row.likes === n[1] && row.comments === n[2] && row.shares === n[3] && row.saves === n[4]) continue;
                [row.views, row.likes, row.comments, row.shares, row.saves] = n; row.metrics_at = iso;
                updates.push(db.prepare("UPDATE posts SET views=?,likes=?,comments=?,shares=?,saves=?,metrics_at=? WHERE id=? AND state='published'").bind(...n, iso, row.id));
              }
            }
          }
          if (page >= pages) break;
        }
        // Relearn only when some post's numbers actually changed.
        for (let i = 0; i < updates.length; i += 50)
          if ((await db.batch(updates.slice(i, i + 50))).some(r => (r.meta?.changes ?? 0) > 0)) measured = true;
      } catch (error) {
        // A plan without analytics (older Zernio plans need an add-on): try again tomorrow, not every hour.
        if (error instanceof ZernioError && (error.code === "analytics_addon_required" || error.status === 403)) note = "no-access";
        else { console.error("Analytics sync failed", key, error); note = "error"; }
      }
      await db.prepare("INSERT INTO sync_state (key,at,note) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET at=excluded.at,note=excluded.note").bind(key, new Date(now).toISOString(), note).run();
    }
    // New numbers: relearn what works for each streamer, once per workspace an hour at most. Its connections sync at
    // different times, so relearning after each one ran it at nearly every scan.
    if (measured) {
      const learnKey = "learn:" + owner, learned = await db.prepare("SELECT at FROM sync_state WHERE key=?").bind(learnKey).first<{ at: string }>();
      if (!learned || now - Date.parse(learned.at) >= EVERY_MS || now < Date.parse(learned.at)) {
        await learnFromViews(db, owner).catch(error => console.error("Learning from views failed", owner, error));
        await db.prepare("INSERT INTO sync_state (key,at,note) VALUES (?,?,NULL) ON CONFLICT(key) DO UPDATE SET at=excluded.at").bind(learnKey, new Date(now).toISOString()).run();
      }
    }
  }
}

// The workspace's measured posts with what each clip was (why it was cut, how long, whether it had a hook), newest
// first, for lib/insights.mjs. posts_owner_state finds them; clips are joined by primary key.
async function measuredPosts(db: D1Database, owner: string) {
  const { results } = await db.prepare(`SELECT c.streamer_id,c.reason,c.duration,(coalesce(json_extract(c.edit,'$.hook.text'),'')!='' AND coalesce(json_extract(c.edit,'$.hook.on'),1)!=0) AS hook,coalesce(json_extract(c.edit,'$.frame.mode'),'unknown') AS framing,coalesce(json_extract(c.edit,'$.captions.on'),c.captions,0) AS subtitles,p.views,p.platform
    FROM posts p INDEXED BY posts_owner_state JOIN clips c ON c.id=p.clip_id
    WHERE p.owner=? AND p.state='published' AND p.views IS NOT NULL ORDER BY p.published_at DESC LIMIT 500`).bind(owner).all<{ streamer_id: string; reason: string | null; duration: number | null; hook: number; framing: string | null; subtitles: number; views: number; platform: string }>();
  return results.map(r => ({ streamer: r.streamer_id, reason: r.reason, duration: r.duration, hook: !!r.hook, framing: r.framing, subtitles: !!r.subtitles, views: r.views, platform: r.platform }));
}

// Stores what was learned for each streamer (streamers.learned), only where it changed: the chat weight the worker uses
// to pick moments, and the view profile the virality score uses (lib/virality.mjs learnedScore).
export async function learnFromViews(db: D1Database, owner: string) {
  const posts = await measuredPosts(db, owner);
  const { results: streamers } = await db.prepare("SELECT id,learned FROM streamers WHERE owner=?").bind(owner).all<{ id: string; learned: string | null }>();
  const updates = streamers.map(s => {
    const own = posts.filter(p => p.streamer === s.id), weight = learnedChatWeight(own), views = viewProfile(own);
    const next = weight === null && !views ? null : JSON.stringify({ ...(weight !== null && { chatWeight: weight }), ...(views && { views }) });
    return next === s.learned ? null : db.prepare("UPDATE streamers SET learned=? WHERE id=? AND owner=?").bind(next, s.id, owner);
  }).filter((x): x is D1PreparedStatement => !!x);
  if (updates.length) await db.batch(updates);
}

// Everything the Analytics page shows for one workspace: what Clipflow did (clips captured, reviewed, posted) and,
// where the platforms report it, how the posts did. Days are UTC dates, the last 14.
// The summary kept for SUMMARY_MS per workspace (sync_state "analytics_summary:<owner>"). The Overview loads it every
// five minutes while the dashboard is open and it reads the whole post and clip history (about 4k D1 rows), while
// views only change hourly. A failure to store it just means it's worked out again next time.
const SUMMARY_MS = 15 * 60_000;
export const summaryKey = (owner: string) => "analytics_summary:" + owner;
export async function cachedAnalyticsSummary(db: D1Database, owner: string, now = Date.now()) {
  const kept = await db.prepare("SELECT at,note FROM sync_state WHERE key=?").bind(summaryKey(owner)).first<{ at: string; note: string | null }>().catch(() => null);
  if (kept?.note && now - Date.parse(kept.at) < SUMMARY_MS && now >= Date.parse(kept.at)) {
    try { return JSON.parse(kept.note) as Awaited<ReturnType<typeof analyticsSummary>>; } catch { /* worked out again below */ }
  }
  const summary = await analyticsSummary(db, owner, now);
  await db.prepare("INSERT INTO sync_state (key,at,note) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET at=excluded.at,note=excluded.note")
    .bind(summaryKey(owner), new Date(now).toISOString(), JSON.stringify(summary)).run().catch(error => console.error("Analytics summary not kept", error));
  return summary;
}

type PublishedRow = {
  id: string; clip_id: string; platform: string; permalink: string | null; published_at: string | null; views: number | null; likes: number | null; comments: number | null;
  shares: number | null; saves: number | null; metrics_at: string | null; account_id: string; has_clip: number; streamer_id: string | null; reason: string | null;
  duration: number | null; hook: number; framing: string | null; subtitles: number;
};
export async function analyticsSummary(db: D1Database, owner: string, now = Date.now()) {
  const since = new Date(now - 13 * 86400_000).toISOString().slice(0, 10);
  // The published posts are read once (one row each, plus their clip by primary key) and every total below is worked
  // out from them here. Eight queries that each walked the post history read about 20-28k rows a summary.
  const [published, clipRows, unpublished, streamerRows, accountRows, clipsDaily, synced] = await Promise.all([
    db.prepare(`SELECT p.id,p.clip_id,p.platform,p.permalink,p.published_at,p.views,p.likes,p.comments,p.shares,p.saves,p.metrics_at,p.account_id,
      c.id IS NOT NULL AS has_clip,c.streamer_id,c.reason,c.duration,(coalesce(json_extract(c.edit,'$.hook.text'),'')!='' AND coalesce(json_extract(c.edit,'$.hook.on'),1)!=0) AS hook,
      coalesce(json_extract(c.edit,'$.frame.mode'),'unknown') AS framing,coalesce(json_extract(c.edit,'$.captions.on'),c.captions,0) AS subtitles
      FROM posts p INDEXED BY posts_owner_state LEFT JOIN clips c ON c.id=p.clip_id WHERE p.owner=? AND p.state='published'`).bind(owner).all<PublishedRow>(),
    db.prepare("SELECT streamer_id,count(*) AS n,sum(review='approved') AS approved,sum(review='rejected') AS rejected,sum(review='pending') AS pending,sum(reason='chat') AS chat,sum(reason='audio') AS audio FROM clips WHERE owner=? GROUP BY streamer_id")
      .bind(owner).all<{ streamer_id: string; n: number; approved: number; rejected: number; pending: number; chat: number; audio: number }>(),
    // Failed and waiting posts, through posts_owner_state.
    db.prepare("SELECT account_id,state,count(*) AS n FROM posts WHERE owner=? AND state IN ('failed','queued','processing') GROUP BY account_id,state").bind(owner).all<{ account_id: string; state: string; n: number }>(),
    db.prepare("SELECT id,name,platform,learned FROM streamers WHERE owner=?").bind(owner).all<{ id: string; name: string; platform: string; learned: string | null }>(),
    db.prepare("SELECT id,platform,username FROM accounts WHERE owner=?").bind(owner).all<{ id: string; platform: string; username: string | null }>(),
    db.prepare("SELECT substr(created_at,1,10) AS day,count(*) AS n FROM clips WHERE owner=? AND created_at>=? GROUP BY day").bind(owner, since).all<{ day: string; n: number }>(),
    db.prepare("SELECT max(at) AS at, max(note='no-access') AS no_access FROM sync_state WHERE substr(key,1,?)=?").bind(("analytics:" + owner + ":").length, "analytics:" + owner + ":").first<{ at: string | null; no_access: number | null }>(),
  ]);
  const posts = published.results;
  // SQL's sum(): null when there is nothing to add up.
  const sum = (rows: PublishedRow[], k: "views" | "likes" | "comments" | "shares" | "saves") => rows.reduce<number | null>((t, r) => r[k] === null ? t : (t ?? 0) + r[k]!, null);
  const count = (rows: { n: number }[]) => rows.reduce((t, r) => t + r.n, 0);
  const totals = {
    published: posts.length, views: sum(posts, "views"), likes: sum(posts, "likes"), comments: sum(posts, "comments"), shares: sum(posts, "shares"), saves: sum(posts, "saves"),
    measured: posts.filter(p => p.metrics_at !== null).length, metrics_at: posts.reduce<string | null>((m, p) => p.metrics_at !== null && (m === null || p.metrics_at > m) ? p.metrics_at : m, null),
    failed: count(unpublished.results.filter(r => r.state === "failed")), waiting: count(unpublished.results.filter(r => r.state !== "failed")),
  };
  const c = clipRows.results, total = count(c);
  const clips = { total, approved: total ? c.reduce((t, r) => t + r.approved, 0) : null, rejected: total ? c.reduce((t, r) => t + r.rejected, 0) : null, pending: total ? c.reduce((t, r) => t + r.pending, 0) : null, chat: total ? c.reduce((t, r) => t + r.chat, 0) : null, audio: total ? c.reduce((t, r) => t + r.audio, 0) : null };
  const streamerName = new Map(streamerRows.results.map(s => [s.id, s.name])), accountName = new Map(accountRows.results.map(a => [a.id, a.username]));
  const byViews = (a: PublishedRow, b: PublishedRow) => (b.views ?? -1) - (a.views ?? -1) || (b.published_at ?? "").localeCompare(a.published_at ?? "");
  const top = [...posts].sort(byViews).slice(0, 10).map(p => ({ id: p.id, clip_id: p.clip_id, platform: p.platform, permalink: p.permalink, published_at: p.published_at, views: p.views, likes: p.likes, comments: p.comments, shares: p.shares, saves: p.saves, streamer: (p.streamer_id && streamerName.get(p.streamer_id)) ?? null, account: accountName.get(p.account_id) ?? null }));
  const streamers = streamerRows.results.map(s => {
    const own = posts.filter(p => p.streamer_id === s.id), k = c.find(r => r.streamer_id === s.id);
    return { ...s, clips: k?.n ?? 0, approved: k?.approved ?? 0, chat: k?.chat ?? 0, posts: own.length, views: sum(own, "views"), likes: sum(own, "likes") };
  }).sort((a, b) => (b.views ?? 0) - (a.views ?? 0) || b.clips - a.clips);
  const accounts = accountRows.results.map(a => {
    const own = posts.filter(p => p.account_id === a.id);
    return { ...a, posts: own.length, views: sum(own, "views"), likes: sum(own, "likes"), comments: sum(own, "comments"), failed: count(unpublished.results.filter(r => r.account_id === a.id && r.state === "failed")) };
  }).sort((a, b) => (b.views ?? 0) - (a.views ?? 0) || b.posts - a.posts);
  const postsDaily = { results: [...posts.filter(p => p.published_at && p.published_at.slice(0, 10) >= since).reduce((m, p) => m.set(p.published_at!.slice(0, 10), (m.get(p.published_at!.slice(0, 10)) ?? 0) + 1), new Map<string, number>())].map(([day, n]) => ({ day, n })) };
  // As measuredPosts: measured posts of clips that still exist, newest first, at most 500.
  const measured = posts.filter(p => p.has_clip && p.views !== null).sort((a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? "")).slice(0, 500)
    .map(r => ({ streamer: r.streamer_id!, reason: r.reason, duration: r.duration, hook: !!r.hook, framing: r.framing, subtitles: !!r.subtitles, views: r.views!, platform: r.platform }));
  // What works: for the whole workspace, and for each streamer with enough measured posts of its own.
  const learnedOf = (json: unknown) => { try { return (JSON.parse(String(json)) as { chatWeight?: number }).chatWeight ?? null; } catch { return null; } };
  const insights = {
    all: findings(measured), measured: measured.length,
    streamers: streamers.map(s => ({ id: s.id, name: s.name, findings: findings(measured.filter(p => p.streamer === s.id)), chatWeight: learnedOf(s.learned) })).filter(s => s.findings.length || s.chatWeight !== null),
  };
  const days = Array.from({ length: 14 }, (_, i) => new Date(now - (13 - i) * 86400_000).toISOString().slice(0, 10));
  const byDay = (rows: { day: string; n: number }[]) => days.map(day => ({ day, n: rows.find(r => r.day === day)?.n ?? 0 }));
  return {
    totals, clips, insights, top, streamers, accounts,
    daily: { posts: byDay(postsDaily.results), clips: byDay(clipsDaily.results) },
    syncedAt: synced?.at ?? null, noAccess: !!synced?.no_access,
  };
}
