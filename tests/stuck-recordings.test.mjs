// lib/stuck-recordings.mjs against SQLite (D1 is SQLite): only recordings whose PC went quiet are ended.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { STUCK_AFTER_MS, STUCK_ERROR, endStuckRecordings } from "../lib/stuck-recordings.mjs";

const now = Date.parse("2026-12-07T12:00:00Z");
const ago = minutes => new Date(now - minutes * 60_000).toISOString();

// A D1-shaped wrapper round node:sqlite: prepare(sql).bind(...).run() → { meta: { changes } }.
function d1(sqlite) {
  return { prepare: sql => ({ bind: (...values) => ({ run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } }) }) }) };
}

function setup() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("CREATE TABLE worker_tokens (owner TEXT PRIMARY KEY, token_hash TEXT, created_at TEXT, last_seen TEXT)");
  sqlite.exec("CREATE TABLE recordings (id TEXT PRIMARY KEY, owner TEXT, state TEXT, started_at TEXT, ended_at TEXT, error TEXT)");
  const worker = (owner, lastSeen) => sqlite.prepare("INSERT INTO worker_tokens VALUES (?,?,?,?)").run(owner, "h-" + owner, ago(10_000), lastSeen);
  const recording = (id, owner, state, startedAt, endedAt = null) => sqlite.prepare("INSERT INTO recordings VALUES (?,?,?,?,?,NULL)").run(id, owner, state, startedAt, endedAt);
  const row = id => sqlite.prepare("SELECT state,ended_at,error FROM recordings WHERE id=?").get(id);
  return { sqlite, worker, recording, row, db: d1(sqlite) };
}

test("a recording whose PC stopped checking in is ended as failed, at the last check-in", async () => {
  const { worker, recording, row, db } = setup();
  worker("quiet", ago(3 * 60));
  recording("r1", "quiet", "recording", ago(10 * 60));
  recording("r2", "quiet", "importing", ago(5 * 60));
  assert.equal(await endStuckRecordings(db, now), 2);
  assert.deepEqual({ ...row("r1") }, { state: "failed", ended_at: ago(3 * 60), error: STUCK_ERROR });
  assert.equal(row("r2").state, "failed");
});

test("a PC still checking in keeps its recordings going", async () => {
  const { worker, recording, row, db } = setup();
  worker("online", ago(2));
  recording("long", "online", "recording", ago(30 * 60));
  assert.equal(await endStuckRecordings(db, now), 0);
  assert.equal(row("long").state, "recording");
});

test("a recording that only just started isn't ended, even with the PC quiet", async () => {
  const { worker, recording, row, db } = setup();
  worker("quiet", ago(2 * 60));
  recording("new", "quiet", "recording", ago(STUCK_AFTER_MS / 60_000 - 5));
  assert.equal(await endStuckRecordings(db, now), 0);
  assert.equal(row("new").state, "recording");
});

test("with no worker token at all, it ends at its start; finished recordings are left alone", async () => {
  const { recording, row, db } = setup();
  recording("orphan", "gone", "recording", ago(4 * 60));
  recording("done", "gone", "ready", ago(9 * 60), ago(8 * 60));
  recording("queued", "gone", "queued", ago(9 * 60));
  assert.equal(await endStuckRecordings(db, now), 1);
  assert.deepEqual({ ...row("orphan") }, { state: "failed", ended_at: ago(4 * 60), error: STUCK_ERROR });
  assert.equal(row("done").state, "ready");
  assert.equal(row("queued").state, "queued");
});

test("a check-in from before the recording started doesn't end it earlier than it began", async () => {
  const { worker, recording, row, db } = setup();
  worker("quiet", ago(10 * 60));
  recording("r", "quiet", "recording", ago(2 * 60));
  await endStuckRecordings(db, now);
  assert.equal(row("r").ended_at, ago(2 * 60));
});
