DROP INDEX `receipts_list_id_idx`;--> statement-breakpoint
CREATE UNIQUE INDEX `receipts_list_id_unique` ON `receipts` (`list_id`);