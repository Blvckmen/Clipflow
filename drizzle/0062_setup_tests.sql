-- Setup test (Connect worker → Test my setup, lib/setup-test.mjs): the worker records about 30 seconds of a live
-- channel, makes one clip from it and reports each step. One row per workspace, the latest test; its clip is kept
-- in R2 at setup-tests/<owner>/clip.mp4, outside the clip library. Exported and deleted with the workspace.
CREATE TABLE `setup_tests` (
	`owner` text PRIMARY KEY NOT NULL,
	`id` text NOT NULL,
	`url` text NOT NULL,
	`state` text NOT NULL,
	`steps` text,
	`error` text,
	`clip_seconds` real,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
