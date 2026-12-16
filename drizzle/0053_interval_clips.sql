ALTER TABLE preferences ADD COLUMN interval_seconds INTEGER NOT NULL DEFAULT 0;
ALTER TABLE streamers ADD COLUMN interval_seconds INTEGER;
