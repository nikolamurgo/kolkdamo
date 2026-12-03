-- Added as columns (no table rebuild), so the CHECK sits on the column itself.
ALTER TABLE `users` ADD `gender` text CHECK (`gender` IS NULL OR `gender` IN ('m', 'f'));--> statement-breakpoint
ALTER TABLE `users` ADD `name_dative` text;
