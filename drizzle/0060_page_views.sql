-- Dashboard page views (lib/page-views.mjs): how often each page is opened, per workspace and UTC day. One row per
-- page a day, so a view is a single upsert. Exported and deleted with the workspace (lib/account-data.ts).
CREATE TABLE `page_views` (
	`owner` text NOT NULL,
	`day` text NOT NULL,
	`page` text NOT NULL,
	`views` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`owner`, `day`, `page`)
) WITHOUT ROWID;
