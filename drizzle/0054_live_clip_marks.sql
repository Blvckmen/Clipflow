CREATE TABLE live_clip_marks (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  streamer_id TEXT NOT NULL,
  requested_at TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'queued',
  clip_id TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX live_clip_marks_owner_state ON live_clip_marks(owner, state, created_at);
