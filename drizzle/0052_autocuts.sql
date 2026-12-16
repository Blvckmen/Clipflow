CREATE TABLE `autocuts` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`title` text NOT NULL,
	`options` text NOT NULL,
	`plan` text NOT NULL,
	`state` text NOT NULL,
	`clip_id` text,
	`error` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `autocuts_owner_state` ON `autocuts` (`owner`,`state`);