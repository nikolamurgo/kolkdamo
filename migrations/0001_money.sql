CREATE TABLE `list_items` (
	`id` text PRIMARY KEY NOT NULL,
	`list_id` text NOT NULL,
	`name` text NOT NULL,
	`quantity` real DEFAULT 1 NOT NULL,
	`unit` text DEFAULT 'kos' NOT NULL,
	`added_by` text NOT NULL,
	`checked_by` text,
	`checked_at` text,
	`position` integer NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`list_id`) REFERENCES `lists`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`added_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`checked_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "list_items_quantity_check" CHECK("list_items"."quantity" > 0),
	CONSTRAINT "list_items_unit_check" CHECK("list_items"."unit" IN ('kos', 'kg', 'g', 'l', 'pak.')),
	CONSTRAINT "list_items_checked_check" CHECK(("list_items"."checked_by" IS NULL) = ("list_items"."checked_at" IS NULL))
);
--> statement-breakpoint
CREATE INDEX `list_items_list_id_idx` ON `list_items` (`list_id`);--> statement-breakpoint
CREATE TABLE `lists` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`due_date` text,
	`status` text DEFAULT 'active' NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`finished_at` text,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "lists_status_check" CHECK("lists"."status" IN ('active', 'done')),
	CONSTRAINT "lists_due_date_check" CHECK("lists"."due_date" IS NULL OR "lists"."due_date" GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
	CONSTRAINT "lists_finished_check" CHECK(("lists"."status" = 'active' AND "lists"."finished_at" IS NULL) OR ("lists"."status" = 'done' AND "lists"."finished_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `lists_status_idx` ON `lists` (`status`);--> statement-breakpoint
CREATE TABLE `receipt_items` (
	`id` text PRIMARY KEY NOT NULL,
	`receipt_id` text NOT NULL,
	`position` integer NOT NULL,
	`name` text NOT NULL,
	`quantity_text` text,
	`price_cents` integer NOT NULL,
	`discount_cents` integer DEFAULT 0 NOT NULL,
	`owner` text DEFAULT 'S' NOT NULL,
	FOREIGN KEY (`receipt_id`) REFERENCES `receipts`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "receipt_items_owner_check" CHECK("receipt_items"."owner" IN ('A', 'B', 'S')),
	CONSTRAINT "receipt_items_discount_check" CHECK("receipt_items"."discount_cents" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `receipt_items_receipt_position_idx` ON `receipt_items` (`receipt_id`,`position`);--> statement-breakpoint
CREATE TABLE `receipts` (
	`id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`store` text NOT NULL,
	`description` text,
	`date` text NOT NULL,
	`payer` text NOT NULL,
	`total_cents` integer NOT NULL,
	`a_cents` integer NOT NULL,
	`b_cents` integer NOT NULL,
	`s_cents` integer NOT NULL,
	`owed_cents` integer NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`settled_at` text,
	`settlement_id` text,
	`photo_key` text,
	`ocr_raw` text,
	`ocr_provider` text,
	`list_id` text,
	`archived` integer DEFAULT false NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`payer`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`settlement_id`) REFERENCES `settlements`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`list_id`) REFERENCES `lists`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "receipts_source_check" CHECK("receipts"."source" IN ('photo', 'manual')),
	CONSTRAINT "receipts_date_check" CHECK("receipts"."date" GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
	CONSTRAINT "receipts_cents_check" CHECK("receipts"."total_cents" >= 0 AND "receipts"."a_cents" >= 0 AND "receipts"."b_cents" >= 0 AND "receipts"."s_cents" >= 0 AND "receipts"."owed_cents" >= 0),
	CONSTRAINT "receipts_status_check" CHECK(("receipts"."status" = 'open' AND "receipts"."settled_at" IS NULL AND "receipts"."settlement_id" IS NULL)
        OR ("receipts"."status" = 'settled' AND "receipts"."settled_at" IS NOT NULL)),
	CONSTRAINT "receipts_archived_check" CHECK("receipts"."archived" = 0 OR "receipts"."status" = 'settled')
);
--> statement-breakpoint
CREATE INDEX `receipts_status_settled_at_idx` ON `receipts` (`status`,`settled_at`);--> statement-breakpoint
CREATE INDEX `receipts_date_idx` ON `receipts` (`date`);--> statement-breakpoint
CREATE INDEX `receipts_settlement_id_idx` ON `receipts` (`settlement_id`);--> statement-breakpoint
CREATE INDEX `receipts_list_id_idx` ON `receipts` (`list_id`);--> statement-breakpoint
CREATE TABLE `settlements` (
	`id` text PRIMARY KEY NOT NULL,
	`from_user` text,
	`to_user` text,
	`amount_cents` integer NOT NULL,
	`confirmed_by` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`from_user`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`to_user`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`confirmed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "settlements_parties_check" CHECK(("settlements"."amount_cents" = 0 AND "settlements"."from_user" IS NULL AND "settlements"."to_user" IS NULL)
        OR ("settlements"."amount_cents" > 0 AND "settlements"."from_user" IS NOT NULL AND "settlements"."to_user" IS NOT NULL
            AND "settlements"."from_user" <> "settlements"."to_user" AND "settlements"."confirmed_by" = "settlements"."to_user"))
);
--> statement-breakpoint
CREATE TABLE `uploads` (
	`key` text PRIMARY KEY NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`used` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `uploads_used_created_at_idx` ON `uploads` (`used`,`created_at`);