CREATE TABLE `worker_lease` (
	`id` integer PRIMARY KEY NOT NULL,
	`worker_id` text NOT NULL,
	`pid` integer NOT NULL,
	`started_at` integer NOT NULL,
	`heartbeat_at` integer NOT NULL,
	CONSTRAINT "worker_lease_single_row_check" CHECK("worker_lease"."id" = 1),
	CONSTRAINT "worker_lease_whole_numbers_check" CHECK(("worker_lease"."pid" is null or typeof("worker_lease"."pid") = 'integer') and ("worker_lease"."started_at" is null or typeof("worker_lease"."started_at") = 'integer') and ("worker_lease"."heartbeat_at" is null or typeof("worker_lease"."heartbeat_at") = 'integer'))
);
