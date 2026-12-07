CREATE TABLE `golden_labels` (
	`id` integer PRIMARY KEY NOT NULL,
	`source_product_id` integer NOT NULL,
	`target_product_id` integer NOT NULL,
	`label` text NOT NULL,
	`is_hard_negative` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`source_product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`target_product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "golden_labels_label_check" CHECK("golden_labels"."label" in ('exact', 'equivalent', 'neither')),
	CONSTRAINT "golden_labels_distinct_products_check" CHECK("golden_labels"."source_product_id" <> "golden_labels"."target_product_id"),
	CONSTRAINT "golden_labels_hard_negative_check" CHECK("golden_labels"."is_hard_negative" = 0 or "golden_labels"."label" = 'neither')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `golden_labels_source_target_unique` ON `golden_labels` (`source_product_id`,`target_product_id`);--> statement-breakpoint
CREATE INDEX `golden_labels_target_idx` ON `golden_labels` (`target_product_id`);--> statement-breakpoint
CREATE TABLE `golden_sources` (
	`id` integer PRIMARY KEY NOT NULL,
	`product_id` integer NOT NULL,
	`is_holdout` integer NOT NULL,
	`labelled_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `golden_sources_product_unique` ON `golden_sources` (`product_id`);