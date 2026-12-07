-- Live history (lib/live-history.mjs): the stretches of time each channel was on air, from the worker's status reports
-- (app/api/worker/status), one row per stretch and state, so coverage can say how much live time was captured. Kept
-- 35 days; exported and deleted with the workspace (lib/account-data.ts).
CREATE TABLE `live_sessions` (
	`id` integer PRIMARY KEY,
	`owner` text NOT NULL,
	`streamer_id` text NOT NULL,
	`state` text NOT NULL,
	`started_at` text NOT NULL,
	`seen_at` text NOT NULL,
	`ended_at` text
);
--> statement-breakpoint
CREATE INDEX `live_sessions_open` ON `live_sessions` (`owner`,`streamer_id`) WHERE `ended_at` IS NULL;
--> statement-breakpoint
CREATE INDEX `live_sessions_owner_started` ON `live_sessions` (`owner`,`started_at`);
