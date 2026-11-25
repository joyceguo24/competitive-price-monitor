CREATE TABLE `categories` (
	`id` integer PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`parent_id` integer,
	`matching_profile` text NOT NULL,
	`priority` integer DEFAULT 0 NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`parent_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "categories_not_own_parent_check" CHECK("categories"."parent_id" is null or "categories"."parent_id" <> "categories"."id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_slug_unique` ON `categories` (`slug`);--> statement-breakpoint
CREATE TABLE `products` (
	`id` integer PRIMARY KEY NOT NULL,
	`retailer_id` integer NOT NULL,
	`external_id` text NOT NULL,
	`category_id` integer,
	`url` text NOT NULL,
	`title` text NOT NULL,
	`listing_title` text,
	`brand_raw` text,
	`model_raw` text,
	`upc` text,
	`image_url` text,
	`seller_type` text DEFAULT 'unknown' NOT NULL,
	`raw_attributes` text,
	`attributes` text,
	`attributes_version` integer,
	`attributes_complete` integer DEFAULT false NOT NULL,
	`brand_norm` text,
	`model_norm` text,
	`pack_count` integer,
	`in_scope` integer,
	`scope_reason` text,
	`is_simulated` integer DEFAULT false NOT NULL,
	`rating` real,
	`review_count` integer,
	`status` text DEFAULT 'active' NOT NULL,
	`first_seen_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	`details_fetched_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`retailer_id`) REFERENCES `retailers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "products_seller_type_check" CHECK("products"."seller_type" in ('first_party', 'third_party', 'unknown')),
	CONSTRAINT "products_status_check" CHECK("products"."status" in ('active', 'delisted')),
	CONSTRAINT "products_pack_count_check" CHECK("products"."pack_count" is null or "products"."pack_count" > 0),
	CONSTRAINT "products_whole_numbers_check" CHECK(("products"."pack_count" is null or typeof("products"."pack_count") = 'integer') and ("products"."review_count" is null or typeof("products"."review_count") = 'integer')),
	CONSTRAINT "products_upc_gtin14_check" CHECK("products"."upc" is null or (length("products"."upc") = 14 and "products"."upc" not glob '*[^0-9]*'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `products_retailer_external_unique` ON `products` (`retailer_id`,`external_id`);--> statement-breakpoint
CREATE INDEX `products_retailer_category_scope_idx` ON `products` (`retailer_id`,`category_id`,`in_scope`);--> statement-breakpoint
CREATE INDEX `products_brand_model_idx` ON `products` (`brand_norm`,`model_norm`);--> statement-breakpoint
CREATE INDEX `products_upc_idx` ON `products` (`upc`);--> statement-breakpoint
CREATE TABLE `retailer_categories` (
	`id` integer PRIMARY KEY NOT NULL,
	`retailer_id` integer NOT NULL,
	`category_id` integer NOT NULL,
	`entry_url` text NOT NULL,
	`label` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`retailer_id`) REFERENCES `retailers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `retailer_categories_retailer_entry_unique` ON `retailer_categories` (`retailer_id`,`entry_url`);--> statement-breakpoint
CREATE TABLE `retailers` (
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
	CONSTRAINT "retailers_role_check" CHECK("retailers"."role" in ('self', 'competitor')),
	CONSTRAINT "retailers_acquire_mode_check" CHECK("retailers"."acquire_mode" in ('api', 'import'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `retailers_slug_unique` ON `retailers` (`slug`);--> statement-breakpoint
CREATE TABLE `llm_calls` (
	`id` integer PRIMARY KEY NOT NULL,
	`purpose` text NOT NULL,
	`model` text NOT NULL,
	`prompt_version` text NOT NULL,
	`input_hash` text NOT NULL,
	`request` text NOT NULL,
	`response` text,
	`stop_reason` text,
	`input_tokens` integer,
	`output_tokens` integer,
	`cost_microusd` integer,
	`latency_ms` integer,
	`status` text NOT NULL,
	`pipeline_run_id` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`pipeline_run_id`) REFERENCES `pipeline_runs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `llm_calls_cache_key_unique` ON `llm_calls` (`model`,`prompt_version`,`input_hash`);--> statement-breakpoint
CREATE TABLE `matches` (
	`id` integer PRIMARY KEY NOT NULL,
	`source_product_id` integer NOT NULL,
	`target_product_id` integer NOT NULL,
	`match_type` text NOT NULL,
	`confidence` real NOT NULL,
	`method` text NOT NULL,
	`pack_ratio_bps` integer,
	`evidence` text NOT NULL,
	`llm_call_id` integer,
	`algorithm_version` integer NOT NULL,
	`status` text NOT NULL,
	`review_reason` text,
	`needs_recheck` integer DEFAULT false NOT NULL,
	`reviewed_at` integer,
	`review_note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`source_product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`target_product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`llm_call_id`) REFERENCES `llm_calls`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "matches_match_type_check" CHECK("matches"."match_type" in ('exact', 'equivalent', 'comparable', 'undetermined')),
	CONSTRAINT "matches_method_check" CHECK("matches"."method" in ('upc', 'brand_model', 'attributes', 'llm')),
	CONSTRAINT "matches_status_check" CHECK("matches"."status" in ('auto_accepted', 'auto_rejected', 'needs_review', 'approved', 'rejected', 'superseded')),
	CONSTRAINT "matches_distinct_products_check" CHECK("matches"."source_product_id" <> "matches"."target_product_id"),
	CONSTRAINT "matches_confidence_check" CHECK("matches"."confidence" >= 0 and "matches"."confidence" <= 1),
	CONSTRAINT "matches_pack_ratio_check" CHECK("matches"."pack_ratio_bps" is null or "matches"."pack_ratio_bps" > 0),
	CONSTRAINT "matches_whole_numbers_check" CHECK(("matches"."pack_ratio_bps" is null or typeof("matches"."pack_ratio_bps") = 'integer'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `matches_source_target_unique` ON `matches` (`source_product_id`,`target_product_id`);--> statement-breakpoint
CREATE INDEX `matches_target_idx` ON `matches` (`target_product_id`);--> statement-breakpoint
CREATE TABLE `price_observations` (
	`id` integer PRIMARY KEY NOT NULL,
	`product_id` integer NOT NULL,
	`snapshot_id` integer NOT NULL,
	`extractor_version` integer NOT NULL,
	`job_id` integer,
	`pipeline_run_id` integer,
	`observed_at` integer NOT NULL,
	`page_kind` text NOT NULL,
	`price_cents` integer,
	`regular_price_cents` integer,
	`is_promo` integer DEFAULT false NOT NULL,
	`promo_text` text,
	`price_status` text NOT NULL,
	`availability` text DEFAULT 'unknown' NOT NULL,
	`store_id` text,
	`zip_code` text,
	`superseded_at` integer,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`snapshot_id`) REFERENCES `snapshots`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`pipeline_run_id`) REFERENCES `pipeline_runs`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "price_observations_page_kind_check" CHECK("price_observations"."page_kind" in ('listing', 'detail')),
	CONSTRAINT "price_observations_price_status_check" CHECK("price_observations"."price_status" in ('ok', 'hidden', 'range', 'unavailable', 'parse_failed')),
	CONSTRAINT "price_observations_availability_check" CHECK("price_observations"."availability" in ('in_stock', 'out_of_stock', 'limited', 'unknown')),
	CONSTRAINT "price_observations_price_matches_status_check" CHECK(("price_observations"."price_status" = 'ok' and "price_observations"."price_cents" is not null and "price_observations"."price_cents" > 0) or ("price_observations"."price_status" <> 'ok' and "price_observations"."price_cents" is null)),
	CONSTRAINT "price_observations_whole_cents_check" CHECK(("price_observations"."price_cents" is null or typeof("price_observations"."price_cents") = 'integer') and ("price_observations"."regular_price_cents" is null or typeof("price_observations"."regular_price_cents") = 'integer')),
	CONSTRAINT "price_observations_regular_price_check" CHECK("price_observations"."regular_price_cents" is null or "price_observations"."regular_price_cents" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `price_observations_snapshot_product_version_unique` ON `price_observations` (`snapshot_id`,`product_id`,`extractor_version`);--> statement-breakpoint
CREATE INDEX `price_observations_product_observed_idx` ON `price_observations` (`product_id`,"observed_at" desc);--> statement-breakpoint
CREATE TABLE `comparisons` (
	`id` integer PRIMARY KEY NOT NULL,
	`pipeline_run_id` integer NOT NULL,
	`source_product_id` integer NOT NULL,
	`competitor_retailer_id` integer NOT NULL,
	`match_id` integer,
	`match_type` text,
	`match_confidence` real,
	`match_status` text,
	`pack_ratio_bps` integer,
	`self_observation_id` integer,
	`competitor_observation_id` integer,
	`self_price_cents` integer,
	`competitor_price_cents` integer,
	`competitor_equiv_price_cents` integer,
	`gap_cents` integer,
	`gap_bps` integer,
	`position` text NOT NULL,
	`exclusion_reason` text,
	FOREIGN KEY (`pipeline_run_id`) REFERENCES `pipeline_runs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`source_product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`competitor_retailer_id`) REFERENCES `retailers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`match_id`) REFERENCES `matches`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`self_observation_id`) REFERENCES `price_observations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`competitor_observation_id`) REFERENCES `price_observations`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "comparisons_position_check" CHECK("comparisons"."position" in ('cheaper', 'parity', 'pricier', 'not_comparable')),
	CONSTRAINT "comparisons_whole_numbers_check" CHECK(("comparisons"."pack_ratio_bps" is null or typeof("comparisons"."pack_ratio_bps") = 'integer') and ("comparisons"."self_price_cents" is null or typeof("comparisons"."self_price_cents") = 'integer') and ("comparisons"."competitor_price_cents" is null or typeof("comparisons"."competitor_price_cents") = 'integer') and ("comparisons"."competitor_equiv_price_cents" is null or typeof("comparisons"."competitor_equiv_price_cents") = 'integer') and ("comparisons"."gap_cents" is null or typeof("comparisons"."gap_cents") = 'integer') and ("comparisons"."gap_bps" is null or typeof("comparisons"."gap_bps") = 'integer')),
	CONSTRAINT "comparisons_match_type_check" CHECK("comparisons"."match_type" is null or "comparisons"."match_type" in ('exact', 'equivalent', 'comparable', 'undetermined')),
	CONSTRAINT "comparisons_match_status_check" CHECK("comparisons"."match_status" is null or "comparisons"."match_status" in ('auto_accepted', 'auto_rejected', 'needs_review', 'approved', 'rejected', 'superseded'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `comparisons_run_product_competitor_unique` ON `comparisons` (`pipeline_run_id`,`source_product_id`,`competitor_retailer_id`);--> statement-breakpoint
CREATE TABLE `price_recommendations` (
	`id` integer PRIMARY KEY NOT NULL,
	`pipeline_run_id` integer NOT NULL,
	`comparison_id` integer,
	`product_id` integer NOT NULL,
	`strategy_config_id` integer NOT NULL,
	`current_price_cents` integer,
	`target_price_cents` integer,
	`recommended_price_cents` integer,
	`action` text NOT NULL,
	`reason_code` text NOT NULL,
	`constraints_applied` text NOT NULL,
	`unit_cost_cents` integer,
	`margin_before_bps` integer,
	`margin_after_bps` integer,
	`est_weekly_margin_delta_cents` integer,
	`status` text DEFAULT 'proposed' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`pipeline_run_id`) REFERENCES `pipeline_runs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`comparison_id`) REFERENCES `comparisons`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`strategy_config_id`) REFERENCES `strategy_configs`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "price_recommendations_action_check" CHECK("price_recommendations"."action" in ('decrease', 'increase', 'hold')),
	CONSTRAINT "price_recommendations_status_check" CHECK("price_recommendations"."status" in ('proposed', 'accepted', 'dismissed')),
	CONSTRAINT "price_recommendations_whole_numbers_check" CHECK(("price_recommendations"."current_price_cents" is null or typeof("price_recommendations"."current_price_cents") = 'integer') and ("price_recommendations"."target_price_cents" is null or typeof("price_recommendations"."target_price_cents") = 'integer') and ("price_recommendations"."recommended_price_cents" is null or typeof("price_recommendations"."recommended_price_cents") = 'integer') and ("price_recommendations"."unit_cost_cents" is null or typeof("price_recommendations"."unit_cost_cents") = 'integer') and ("price_recommendations"."margin_before_bps" is null or typeof("price_recommendations"."margin_before_bps") = 'integer') and ("price_recommendations"."margin_after_bps" is null or typeof("price_recommendations"."margin_after_bps") = 'integer') and ("price_recommendations"."est_weekly_margin_delta_cents" is null or typeof("price_recommendations"."est_weekly_margin_delta_cents") = 'integer')),
	CONSTRAINT "price_recommendations_recommended_price_check" CHECK("price_recommendations"."recommended_price_cents" is null or "price_recommendations"."recommended_price_cents" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `price_recommendations_run_product_strategy_unique` ON `price_recommendations` (`pipeline_run_id`,`product_id`,`strategy_config_id`);--> statement-breakpoint
CREATE TABLE `product_costs` (
	`product_id` integer PRIMARY KEY NOT NULL,
	`unit_cost_cents` integer NOT NULL,
	`weekly_units` integer NOT NULL,
	`source` text NOT NULL,
	`seed` integer NOT NULL,
	`basis_price_cents` integer NOT NULL,
	`generated_at` integer NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "product_costs_source_check" CHECK("product_costs"."source" in ('simulated')),
	CONSTRAINT "product_costs_unit_cost_check" CHECK("product_costs"."unit_cost_cents" > 0),
	CONSTRAINT "product_costs_weekly_units_check" CHECK("product_costs"."weekly_units" >= 0),
	CONSTRAINT "product_costs_basis_price_check" CHECK("product_costs"."basis_price_cents" > 0),
	CONSTRAINT "product_costs_whole_numbers_check" CHECK(("product_costs"."unit_cost_cents" is null or typeof("product_costs"."unit_cost_cents") = 'integer') and ("product_costs"."weekly_units" is null or typeof("product_costs"."weekly_units") = 'integer') and ("product_costs"."basis_price_cents" is null or typeof("product_costs"."basis_price_cents") = 'integer'))
);
--> statement-breakpoint
CREATE TABLE `strategy_configs` (
	`id` integer PRIMARY KEY NOT NULL,
	`category_id` integer,
	`name` text NOT NULL,
	`strategy_type` text NOT NULL,
	`params` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "strategy_configs_strategy_type_check" CHECK("strategy_configs"."strategy_type" in ('match', 'beat_pct', 'beat_abs'))
);
--> statement-breakpoint
CREATE TABLE `fetch_tasks` (
	`id` integer PRIMARY KEY NOT NULL,
	`pipeline_run_id` integer NOT NULL,
	`retailer_id` integer NOT NULL,
	`job_id` integer,
	`url` text NOT NULL,
	`kind` text NOT NULL,
	`product_id` integer,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`http_status` integer,
	`outcome_code` text,
	`snapshot_id` integer,
	`fetched_at` integer,
	FOREIGN KEY (`pipeline_run_id`) REFERENCES `pipeline_runs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`retailer_id`) REFERENCES `retailers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`snapshot_id`) REFERENCES `snapshots`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "fetch_tasks_kind_check" CHECK("fetch_tasks"."kind" in ('listing', 'detail')),
	CONSTRAINT "fetch_tasks_status_check" CHECK("fetch_tasks"."status" in ('pending', 'done', 'failed', 'blocked', 'skipped'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `fetch_tasks_run_retailer_url_unique` ON `fetch_tasks` (`pipeline_run_id`,`retailer_id`,`url`);--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` integer PRIMARY KEY NOT NULL,
	`pipeline_run_id` integer NOT NULL,
	`stage` text NOT NULL,
	`retailer_id` integer,
	`params` text,
	`status` text DEFAULT 'queued' NOT NULL,
	`progress_done` integer DEFAULT 0 NOT NULL,
	`progress_total` integer,
	`stats` text,
	`error_code` text,
	`error_detail` text,
	`attempt` integer DEFAULT 1 NOT NULL,
	`cancel_requested` integer DEFAULT false NOT NULL,
	`locked_by` text,
	`heartbeat_at` integer,
	`queued_at` integer NOT NULL,
	`started_at` integer,
	`finished_at` integer,
	FOREIGN KEY (`pipeline_run_id`) REFERENCES `pipeline_runs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`retailer_id`) REFERENCES `retailers`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "jobs_stage_check" CHECK("jobs"."stage" in ('acquire', 'extract', 'normalize', 'match', 'simulate_costs', 'compare', 'recommend')),
	CONSTRAINT "jobs_status_check" CHECK("jobs"."status" in ('queued', 'running', 'succeeded', 'partial', 'failed', 'blocked', 'cancelled'))
);
--> statement-breakpoint
CREATE INDEX `jobs_status_queued_idx` ON `jobs` (`status`,`queued_at`);--> statement-breakpoint
CREATE TABLE `pipeline_runs` (
	`id` integer PRIMARY KEY NOT NULL,
	`category_id` integer NOT NULL,
	`trigger` text NOT NULL,
	`status` text NOT NULL,
	`config_snapshot` text NOT NULL,
	`kpis` text,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "pipeline_runs_trigger_check" CHECK("pipeline_runs"."trigger" in ('manual', 'scheduled')),
	CONSTRAINT "pipeline_runs_status_check" CHECK("pipeline_runs"."status" in ('running', 'awaiting_decision', 'succeeded', 'failed', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE `snapshots` (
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
	CONSTRAINT "snapshots_kind_check" CHECK("snapshots"."kind" in ('listing', 'detail')),
	CONSTRAINT "snapshots_capture_mode_check" CHECK("snapshots"."capture_mode" in ('api', 'import')),
	CONSTRAINT "snapshots_byte_size_check" CHECK("snapshots"."byte_size" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `snapshots_hash_url_unique` ON `snapshots` (`content_hash`,`url`);