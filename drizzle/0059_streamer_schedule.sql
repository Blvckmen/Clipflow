-- Scheduled recording (lib/schedule.mjs): set times a channel is recorded, as JSON; null is any time.
ALTER TABLE `streamers` ADD `schedule` text;
