CREATE TABLE `sheet_import_issues` (
	`id` integer PRIMARY KEY NOT NULL,
	`sheet_import_id` integer NOT NULL,
	`line` integer NOT NULL,
	`column_name` text,
	`code` text NOT NULL,
	`severity` text NOT NULL,
	`message` text NOT NULL,
	`observation_id` integer,
	`confirmed_at` integer,
	FOREIGN KEY (`sheet_import_id`) REFERENCES `sheet_imports`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`observation_id`) REFERENCES `price_observations`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "sheet_import_issues_severity_check" CHECK("sheet_import_issues"."severity" in ('error', 'warning')),
	CONSTRAINT "sheet_import_issues_line_check" CHECK("sheet_import_issues"."line" >= 1 and typeof("sheet_import_issues"."line") = 'integer')
);
--> statement-breakpoint
CREATE INDEX `sheet_import_issues_import_idx` ON `sheet_import_issues` (`sheet_import_id`,`line`);--> statement-breakpoint
CREATE INDEX `sheet_import_issues_observation_idx` ON `sheet_import_issues` (`observation_id`);--> statement-breakpoint
CREATE TABLE `sheet_imports` (
	`id` integer PRIMARY KEY NOT NULL,
	`snapshot_id` integer NOT NULL,
	`retailer_id` integer NOT NULL,
	`job_id` integer,
	`pipeline_run_id` integer,
	`file_name` text NOT NULL,
	`extractor_version` integer NOT NULL,
	`rows_read` integer DEFAULT 0 NOT NULL,
	`rows_imported` integer DEFAULT 0 NOT NULL,
	`rows_unchanged` integer DEFAULT 0 NOT NULL,
	`rows_rejected` integer DEFAULT 0 NOT NULL,
	`rows_flagged` integer DEFAULT 0 NOT NULL,
	`store_number` text NOT NULL,
	`refusal_code` text,
	`refusal_detail` text,
	`imported_at` integer NOT NULL,
	FOREIGN KEY (`snapshot_id`) REFERENCES `snapshots`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`retailer_id`) REFERENCES `retailers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`pipeline_run_id`) REFERENCES `pipeline_runs`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "sheet_imports_whole_numbers_check" CHECK(("sheet_imports"."rows_read" is null or typeof("sheet_imports"."rows_read") = 'integer') and ("sheet_imports"."rows_imported" is null or typeof("sheet_imports"."rows_imported") = 'integer') and ("sheet_imports"."rows_unchanged" is null or typeof("sheet_imports"."rows_unchanged") = 'integer') and ("sheet_imports"."rows_rejected" is null or typeof("sheet_imports"."rows_rejected") = 'integer') and ("sheet_imports"."rows_flagged" is null or typeof("sheet_imports"."rows_flagged") = 'integer') and ("sheet_imports"."imported_at" is null or typeof("sheet_imports"."imported_at") = 'integer')),
	CONSTRAINT "sheet_imports_counts_check" CHECK("sheet_imports"."rows_read" >= 0 and "sheet_imports"."rows_imported" >= 0 and "sheet_imports"."rows_unchanged" >= 0 and "sheet_imports"."rows_rejected" >= 0 and "sheet_imports"."rows_flagged" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sheet_imports_snapshot_version_store_unique` ON `sheet_imports` (`snapshot_id`,`extractor_version`,`store_number`);--> statement-breakpoint
CREATE INDEX `sheet_imports_run_idx` ON `sheet_imports` (`pipeline_run_id`);--> statement-breakpoint
DROP INDEX `price_observations_snapshot_product_version_unique`;--> statement-breakpoint
CREATE UNIQUE INDEX `price_observations_snapshot_product_version_observed_unique` ON `price_observations` (`snapshot_id`,`product_id`,`extractor_version`,`observed_at`);