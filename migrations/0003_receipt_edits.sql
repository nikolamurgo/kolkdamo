ALTER TABLE `receipts` ADD `edited_by` text REFERENCES users(id);--> statement-breakpoint
ALTER TABLE `receipts` ADD `edited_at` text;