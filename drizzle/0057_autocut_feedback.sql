ALTER TABLE preferences ADD COLUMN moment_preset TEXT NOT NULL DEFAULT 'balanced';
ALTER TABLE preferences ADD COLUMN moment_sensitivity INTEGER NOT NULL DEFAULT 55;
ALTER TABLE preferences ADD COLUMN clip_cooldown_seconds INTEGER NOT NULL DEFAULT 90;
ALTER TABLE preferences ADD COLUMN lead_in_seconds INTEGER NOT NULL DEFAULT 2;
ALTER TABLE preferences ADD COLUMN tail_out_seconds INTEGER NOT NULL DEFAULT 3;

ALTER TABLE streamers ADD COLUMN moment_preset TEXT;
ALTER TABLE streamers ADD COLUMN moment_sensitivity INTEGER;
ALTER TABLE streamers ADD COLUMN clip_cooldown_seconds INTEGER;
ALTER TABLE streamers ADD COLUMN lead_in_seconds INTEGER;
ALTER TABLE streamers ADD COLUMN tail_out_seconds INTEGER;
ALTER TABLE streamers ADD COLUMN clip_duration INTEGER;

ALTER TABLE clips ADD COLUMN moment_feedback TEXT;
