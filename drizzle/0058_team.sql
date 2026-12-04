-- Team review (lib/team.mjs): clippers invited into a workspace react to its clips before they are posted, and can
-- record a reaction take the owner may lay over a clip.
CREATE TABLE `team_members` (
	`workspace` text NOT NULL,
	`member` text NOT NULL,
	`name` text,
	`role` text DEFAULT 'clipper' NOT NULL,
	`added_at` text NOT NULL,
	PRIMARY KEY(`workspace`, `member`)
);
--> statement-breakpoint
CREATE INDEX `team_members_member` ON `team_members` (`member`);
--> statement-breakpoint
CREATE TABLE `team_invites` (
	`workspace` text PRIMARY KEY NOT NULL,
	`code_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `team_invites_code` ON `team_invites` (`code_hash`);
--> statement-breakpoint
CREATE TABLE `clip_reactions` (
	`clip_id` text NOT NULL,
	`member` text NOT NULL,
	`workspace` text NOT NULL,
	`name` text,
	`kind` text NOT NULL,
	`note` text,
	`at_sec` real,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`clip_id`, `member`)
);
--> statement-breakpoint
CREATE INDEX `clip_reactions_workspace` ON `clip_reactions` (`workspace`,`updated_at`);
--> statement-breakpoint
CREATE TABLE `reaction_takes` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace` text NOT NULL,
	`clip_id` text NOT NULL,
	`member` text NOT NULL,
	`name` text,
	`file_key` text NOT NULL,
	`size` integer NOT NULL,
	`duration` real NOT NULL,
	`has_video` integer NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `reaction_takes_clip` ON `reaction_takes` (`workspace`,`clip_id`);
--> statement-breakpoint
CREATE TABLE `team_rules` (
	`workspace` text PRIMARY KEY NOT NULL,
	`approve_at` integer,
	`reject_at` integer,
	`updated_at` text NOT NULL
);
