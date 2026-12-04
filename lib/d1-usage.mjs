// Early warning before the site's database (Cloudflare D1) runs out of its daily allowance. On the free plan D1 allows
// 5 million rows read and 100,000 rows written a day (UTC); past that every query fails until midnight UTC, and the
// dashboard and worker API answer 503 (what happened on 2 and 3 December 2026). Pure, so it can be tested;
// lib/d1-usage.ts reads the numbers from Cloudflare and sends the alert.

export const FREE_LIMITS = { rowsRead: 5_000_000, rowsWritten: 100_000 };
export const STEPS = [70, 90, 100];

const pct = (used, limit) => (limit > 0 ? Math.floor((used / limit) * 100) : 0);
const fmt = n => (n >= 1e6 ? (Math.round(n / 1e5) / 10) + "M" : n >= 1e4 ? Math.round(n / 1e3) + "k" : String(n));

/** The highest step (0, 70, 90 or 100) either measure has reached today. */
export function usageLevel({ rowsRead = 0, rowsWritten = 0 }, limits = FREE_LIMITS) {
  const top = Math.max(pct(rowsRead, limits.rowsRead), pct(rowsWritten, limits.rowsWritten));
  return STEPS.filter(s => top >= s).pop() ?? 0;
}

/**
 * What to say, if anything: a message when today's level is above the one already alerted for today.
 * `last`: the stored "<date>:<level>" from the last alert, or null.
 * @returns {{ message: string | null, note: string }} note: what to store now.
 */
export function usageAlert(usage, date, last, limits = FREE_LIMITS) {
  const level = usageLevel(usage, limits);
  const [lastDate, lastLevel] = String(last ?? "").split(":");
  const before = lastDate === date ? Number(lastLevel) || 0 : 0;
  const note = date + ":" + Math.max(level, before);
  if (level <= before) return { message: null, note };
  const read = pct(usage.rowsRead ?? 0, limits.rowsRead), wrote = pct(usage.rowsWritten ?? 0, limits.rowsWritten);
  const head = level >= 100 ? "Clipflow's database is over its daily allowance" : "Clipflow's database has used " + level + "% of its daily allowance";
  const message = head + " (" + date + " UTC): " + fmt(usage.rowsRead ?? 0) + " of " + fmt(limits.rowsRead) + " rows read (" + read + "%), "
    + fmt(usage.rowsWritten ?? 0) + " of " + fmt(limits.rowsWritten) + " rows written (" + wrote + "%). "
    + (level >= 100 ? "Pages and the worker get errors until midnight UTC." : "If it reaches 100%, pages and the worker get errors until midnight UTC.")
    + " Workers Paid ($5/month) raises the limits.";
  return { message, note };
}
