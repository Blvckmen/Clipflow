// The worker reports a recording when it starts and when it ends, nothing in between. A PC that stops checking in
// partway (switched off, crashed, re-paired elsewhere) would leave it "Recording now" for good: counted as recorded
// all along, and never expired (lib/recordings.ts skips recordings still in progress). After this long without a
// check-in, it's ended as failed, at the PC's last check-in. If the PC comes back, its report of what it saved
// replaces this (app/api/worker/recordings).
export const STUCK_AFTER_MS = 60 * 60_000;
export const STUCK_ERROR = "Your PC stopped checking in during this recording. If it comes back, what it saved still arrives.";

/** Ends every workspace's stuck recordings; returns how many. `db` is D1 (or anything with its prepare/bind/run). */
export async function endStuckRecordings(db, now = Date.now()) {
  const cutoff = new Date(now - STUCK_AFTER_MS).toISOString();
  const result = await db.prepare("UPDATE recordings SET state='failed',error=?," +
    "ended_at=coalesce(ended_at,max(started_at,coalesce((SELECT max(w.last_seen) FROM worker_tokens w WHERE w.owner=recordings.owner),started_at))) " +
    "WHERE state IN ('recording','importing') AND started_at<? AND NOT EXISTS (SELECT 1 FROM worker_tokens w WHERE w.owner=recordings.owner AND w.last_seen>=?)")
    .bind(STUCK_ERROR, cutoff, cutoff).run();
  return result.meta.changes;
}
