PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_retailers` (
	`id` integer PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`base_url` text NOT NULL,
	`role` text NOT NULL,
	`allowed_hosts` text NOT NULL,
	`store_id` text,
	`store_zip` text,
	`acquire_mode` text NOT NULL,
	`pacing` text,
	`blocked_until` integer,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "retailers_role_check" CHECK("__new_retailers"."role" in ('self', 'competitor')),
	CONSTRAINT "retailers_acquire_mode_check" CHECK("__new_retailers"."acquire_mode" in ('api', 'import', 'direct'))
);
--> statement-breakpoint
INSERT INTO `__new_retailers`("id", "slug", "name", "base_url", "role", "allowed_hosts", "store_id", "store_zip", "acquire_mode", "pacing", "blocked_until", "is_active", "created_at", "updated_at") SELECT "id", "slug", "name", "base_url", "role", "allowed_hosts", "store_id", "store_zip", "acquire_mode", "pacing", "blocked_until", "is_active", "created_at", "updated_at" FROM `retailers`;--> statement-breakpoint
DROP TABLE `retailers`;--> statement-breakpoint
ALTER TABLE `__new_retailers` RENAME TO `retailers`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `retailers_slug_unique` ON `retailers` (`slug`);--> statement-breakpoint
CREATE TABLE `__new_snapshots` (
	`id` integer PRIMARY KEY NOT NULL,
	`retailer_id` integer NOT NULL,
	`kind` text NOT NULL,
	`url` text NOT NULL,
	`path` text NOT NULL,
	`content_hash` text NOT NULL,
	`byte_size` integer NOT NULL,
	`store_id_seen` text,
	`captured_at` integer NOT NULL,
	`capture_mode` text NOT NULL,
	FOREIGN KEY (`retailer_id`) REFERENCES `retailers`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "snapshots_kind_check" CHECK("__new_snapshots"."kind" in ('listing', 'detail')),
	CONSTRAINT "snapshots_capture_mode_check" CHECK("__new_snapshots"."capture_mode" in ('api', 'import', 'direct')),
	CONSTRAINT "snapshots_byte_size_check" CHECK("__new_snapshots"."byte_size" >= 0)
);
--> statement-breakpoint
INSERT INTO `__new_snapshots`("id", "retailer_id", "kind", "url", "path", "content_hash", "byte_size", "store_id_seen", "captured_at", "capture_mode") SELECT "id", "retailer_id", "kind", "url", "path", "content_hash", "byte_size", "store_id_seen", "captured_at", "capture_mode" FROM `snapshots`;--> statement-breakpoint
DROP TABLE `snapshots`;--> statement-breakpoint
ALTER TABLE `__new_snapshots` RENAME TO `snapshots`;--> statement-breakpoint
CREATE UNIQUE INDEX `snapshots_hash_url_unique` ON `snapshots` (`content_hash`,`url`);