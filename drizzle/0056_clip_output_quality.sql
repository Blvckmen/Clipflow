ALTER TABLE `preferences` ADD `output_quality` text DEFAULT 'standard' NOT NULL;
--> statement-breakpoint
ALTER TABLE `streamers` ADD `output_quality` text;
