// Sends the site owner a Discord alert as the database nears its daily allowance (lib/d1-usage.mjs decides when).
// Off unless the deploy set all of: D1_USAGE_TOKEN (a Cloudflare API token that can only read account analytics, kept
// apart from the deploy token), OPS_DISCORD_WEBHOOK (the operator's own channel, not a workspace's), and the
// CLOUDFLARE_ACCOUNT_ID and D1_DATABASE_ID vars. D1_PLAN=paid uses Workers Paid's limits.
import { FREE_LIMITS, usageAlert } from "./d1-usage.mjs";
import { sendDiscord } from "./alerts";

type Env = { DB?: D1Database; D1_USAGE_TOKEN?: string; OPS_DISCORD_WEBHOOK?: string; CLOUDFLARE_ACCOUNT_ID?: string; D1_DATABASE_ID?: string; D1_PLAN?: string };
const EVERY_MS = 15 * 60_000;
// Workers Paid: 25 billion rows read and 50 million written a month, taken as a day's even share.
const PAID_LIMITS = { rowsRead: Math.round(25e9 / 30), rowsWritten: Math.round(50e6 / 30) };

const QUERY = `query($a:String!,$db:String!,$d:Date!){viewer{accounts(filter:{accountTag:$a}){d1AnalyticsAdaptiveGroups(limit:1,filter:{databaseId:$db,date:$d}){sum{rowsRead rowsWritten}}}}}`;

/** Today's rows read and written (UTC), from Cloudflare's GraphQL analytics. */
export async function d1UsageToday(token: string, account: string, database: string, date: string) {
  const response = await fetch("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({ query: QUERY, variables: { a: account, db: database, d: date } }), signal: AbortSignal.timeout(15_000),
  });
  const json = await response.json().catch(() => null) as { errors?: { message: string }[]; data?: { viewer?: { accounts?: { d1AnalyticsAdaptiveGroups?: { sum: { rowsRead: number; rowsWritten: number } }[] }[] } } } | null;
  if (!response.ok || json?.errors?.length) throw new Error("Cloudflare analytics: " + (json?.errors?.[0]?.message ?? "HTTP " + response.status));
  const sum = json?.data?.viewer?.accounts?.[0]?.d1AnalyticsAdaptiveGroups?.[0]?.sum;
  return { rowsRead: sum?.rowsRead ?? 0, rowsWritten: sum?.rowsWritten ?? 0 };
}

export async function d1UsageAlert(env: Env, now = Date.now()) {
  const db = env.DB;
  if (!db || !env.D1_USAGE_TOKEN || !env.OPS_DISCORD_WEBHOOK || !env.CLOUDFLARE_ACCOUNT_ID || !env.D1_DATABASE_ID) return;
  try {
    // One sync_state row read until the next look is due.
    const state = await db.prepare("SELECT at,note FROM sync_state WHERE key='d1_usage'").first<{ at: string; note: string | null }>();
    if (state && now - Date.parse(state.at) < EVERY_MS && now >= Date.parse(state.at)) return;
    const date = new Date(now).toISOString().slice(0, 10);
    const usage = await d1UsageToday(env.D1_USAGE_TOKEN, env.CLOUDFLARE_ACCOUNT_ID, env.D1_DATABASE_ID, date);
    const { message, note } = usageAlert(usage, date, state?.note ?? null, env.D1_PLAN === "paid" ? PAID_LIMITS : FREE_LIMITS);
    // Store first, so a failed send isn't retried every minute; the next step up still alerts.
    await db.prepare("INSERT INTO sync_state (key,at,note) VALUES ('d1_usage',?,?) ON CONFLICT(key) DO UPDATE SET at=excluded.at,note=excluded.note").bind(new Date(now).toISOString(), note).run();
    if (message) {
      const problem = await sendDiscord(env.OPS_DISCORD_WEBHOOK, message);
      if (problem) console.error("Database usage alert not sent:", problem);
    }
    console.log("Database usage today:", usage.rowsRead, "rows read,", usage.rowsWritten, "written");
  } catch (error) {
    console.error("Database usage check failed:", error);
  }
}
