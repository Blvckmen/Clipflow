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
    let measured = false;
    for (const connection of await readers(env, db, owner).catch(() => [] as Connection[])) {
      const key = "analytics:" + owner + ":" + (connection.keyId ?? "site");
      const last = await db.prepare("SELECT at,note FROM sync_state WHERE key=?").bind(key).first<{ at: string; note: string | null }>();
      const wait = last?.note === "no-access" ? NO_ACCESS_RETRY_MS : EVERY_MS;
      if (last && now - Date.parse(last.at) < wait) continue;
      let note: string | null = null;
      try {
        const updates: D1PreparedStatement[] = [], iso = new Date(now).toISOString();
        for (let page = 1; page <= MAX_PAGES; page++) {
          const { posts, pages, access } = await listAnalytics(connection, page);
          if (!access) { note = "no-access"; break; }
          for (const post of posts) {
            const entries = post.platforms?.length ? post.platforms : [{ platform: post.platform ?? "", platformPostId: undefined, analytics: post.analytics }];
            for (const entry of entries) {
              const m: ZernioMetrics = entry.analytics ?? {};
              // Match Clipflow's post by the platform's post id, or by the Zernio post it was sent as. The unary + keeps
              // SQLite on the media/container indexes rather than walking all the owner's published posts. Only posts
              // whose numbers changed (or were never read) are written: rewriting every post hourly used most of D1's
              // daily write allowance. When the numbers were last read is sync_state's time (analyticsSummary syncedAt).
              updates.push(db.prepare(`UPDATE posts SET views=?1,likes=?2,comments=?3,shares=?4,saves=?5,metrics_at=?6
                WHERE id IN (SELECT id FROM posts WHERE media_id=?7 UNION ALL SELECT id FROM posts WHERE container_id=?8) AND +owner=?9 AND +state='published' AND +platform=?10
                AND (metrics_at IS NULL OR views IS NOT ?1 OR likes IS NOT ?2 OR comments IS NOT ?3 OR shares IS NOT ?4 OR saves IS NOT ?5)`)
                .bind(count(m.views), count(m.likes), count(m.comments), count(m.shares), count(m.saves), iso, entry.platformPostId ?? "", post.latePostId ?? post._id, owner, entry.platform));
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
// five minutes while the dashboard is open and it reads the whole post and clip history (about 20k D1 rows), while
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

export async function analyticsSummary(db: D1Database, owner: string, now = Date.now()) {
  const since = new Date(now - 13 * 86400_000).toISOString().slice(0, 10);
  const [totals, clips, top, streamers, accounts, postsDaily, clipsDaily, synced, measured] = await Promise.all([
    db.prepare(`SELECT count(*) AS published, sum(views) AS views, sum(likes) AS likes, sum(comments) AS comments, sum(shares) AS shares, sum(saves) AS saves,
      count(metrics_at) AS measured, max(metrics_at) AS metrics_at,
      (SELECT count(*) FROM posts WHERE owner=?1 AND state='failed') AS failed, (SELECT count(*) FROM posts WHERE owner=?1 AND state IN ('queued','processing')) AS waiting
      FROM posts WHERE owner=?1 AND state='published'`).bind(owner).first(),
    db.prepare(`SELECT count(*) AS total, sum(review='approved') AS approved, sum(review='rejected') AS rejected, sum(review='pending') AS pending,
      sum(reason='chat') AS chat, sum(reason='audio') AS audio FROM clips WHERE owner=?`).bind(owner).first(),
    // The top 10 are picked before the joins, which otherwise ran for every published post (7.9k rows a load, 5.1k now).
    db.prepare(`SELECT p.id,p.clip_id,p.platform,p.permalink,p.published_at,p.views,p.likes,p.comments,p.shares,p.saves,s.name AS streamer,a.username AS account
      FROM (SELECT id,clip_id,platform,permalink,published_at,views,likes,comments,shares,saves,account_id FROM posts WHERE owner=? AND state='published'
        ORDER BY coalesce(views,-1) DESC, published_at DESC LIMIT 10) p
      LEFT JOIN clips c ON c.id=p.clip_id LEFT JOIN streamers s ON s.id=c.streamer_id LEFT JOIN accounts a ON a.id=p.account_id
      ORDER BY coalesce(p.views,-1) DESC, p.published_at DESC`).bind(owner).all(),
    db.prepare(`SELECT s.id,s.name,s.platform,s.learned,
      (SELECT count(*) FROM clips c WHERE c.streamer_id=s.id) AS clips,
      (SELECT count(*) FROM clips c WHERE c.streamer_id=s.id AND c.review='approved') AS approved,
      (SELECT count(*) FROM clips c WHERE c.streamer_id=s.id AND c.reason='chat') AS chat,
      (SELECT count(*) FROM posts p JOIN clips c ON c.id=p.clip_id WHERE c.streamer_id=s.id AND p.state='published') AS posts,
      (SELECT sum(p.views) FROM posts p JOIN clips c ON c.id=p.clip_id WHERE c.streamer_id=s.id AND p.state='published') AS views,
      (SELECT sum(p.likes) FROM posts p JOIN clips c ON c.id=p.clip_id WHERE c.streamer_id=s.id AND p.state='published') AS likes
      FROM streamers s WHERE s.owner=? ORDER BY coalesce(views,0) DESC, clips DESC`).bind(owner).all(),
    db.prepare(`SELECT a.id,a.platform,a.username,count(p.id) AS posts,sum(p.views) AS views,sum(p.likes) AS likes,sum(p.comments) AS comments,
      (SELECT count(*) FROM posts f WHERE f.account_id=a.id AND f.state='failed') AS failed
      FROM accounts a LEFT JOIN posts p ON p.account_id=a.id AND p.state='published' WHERE a.owner=? GROUP BY a.id ORDER BY coalesce(views,0) DESC, posts DESC`).bind(owner).all(),
    db.prepare("SELECT substr(published_at,1,10) AS day,count(*) AS n FROM posts WHERE owner=? AND state='published' AND published_at>=? GROUP BY day").bind(owner, since).all<{ day: string; n: number }>(),
    db.prepare("SELECT substr(created_at,1,10) AS day,count(*) AS n FROM clips WHERE owner=? AND created_at>=? GROUP BY day").bind(owner, since).all<{ day: string; n: number }>(),
    db.prepare("SELECT max(at) AS at, max(note='no-access') AS no_access FROM sync_state WHERE substr(key,1,?)=?").bind(("analytics:" + owner + ":").length, "analytics:" + owner + ":").first<{ at: string | null; no_access: number | null }>(),
    measuredPosts(db, owner),
  ]);
  // What works: for the whole workspace, and for each streamer with enough measured posts of its own.
  const learnedOf = (json: unknown) => { try { return (JSON.parse(String(json)) as { chatWeight?: number }).chatWeight ?? null; } catch { return null; } };
  const insights = {
    all: findings(measured), measured: measured.length,
    streamers: (streamers.results as { id: string; name: string; learned?: string | null }[]).map(s => ({ id: s.id, name: s.name, findings: findings(measured.filter(p => p.streamer === s.id)), chatWeight: learnedOf(s.learned) })).filter(s => s.findings.length || s.chatWeight !== null),
  };
  const days = Array.from({ length: 14 }, (_, i) => new Date(now - (13 - i) * 86400_000).toISOString().slice(0, 10));
  const byDay = (rows: { day: string; n: number }[]) => days.map(day => ({ day, n: rows.find(r => r.day === day)?.n ?? 0 }));
  return {
    totals, clips, insights, top: top.results, streamers: streamers.results, accounts: accounts.results,
    daily: { posts: byDay(postsDaily.results), clips: byDay(clipsDaily.results) },
    syncedAt: synced?.at ?? null, noAccess: !!synced?.no_access,
  };
}
