-- The single baseline for the whole schema: `user`/`session`/`account`/`verification`
-- (Better Auth, S3), the curated catalog (`authors`, `meditation_readings`, its
-- translations), device-owned domain rows (`tasks`, reflections, preferences, theme
-- progress, program steps), and `reading_logs` with its nullable, `set null` owner
-- (S12, S4, S21).
--
-- This replaces the seven incremental migrations 0000-0006 (zero deployed data, so
-- there is nothing to carry forward), which makes two compromises unnecessary:
--
--   1. No `DELETE` of device-local rows. The old 0006 cleared `tasks`,
--      `user_question_preferences`, `user_theme_progress`, `user_reflections` and
--      `user_reflection_items` because the legacy `users` table could not be repointed
--      in place, and discarded the rows rather than migrate them. A baseline creates
--      those tables already pointing at `user.id`, so nothing is discarded.
--   2. No `DROP`/recreate of the four referencing tables. SQLite cannot alter a foreign
--      key, so the old 0006 rebuilt them; here they are created in their final shape once.
--
-- Formatting note: `` `version` ``, `` `user_id` `` and `` `config` `` sit inline on the
-- preceding line because the seven-step chain added them with `ALTER TABLE ... ADD COLUMN`,
-- and SQLite renders an added column that way in `sqlite_master`. Keeping that rendering
-- keeps the stored schema text byte-identical to what the chain produced; moving those
-- columns onto their own lines would change only whitespace, never the schema.
CREATE TABLE IF NOT EXISTS `authors` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`bio` text,
	`created_at` text NOT NULL,
	CONSTRAINT "authors_name_not_empty" CHECK(length(trim("authors"."name")) > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `authors_name_unique` ON `authors` (`name`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `meditation_reading_translations` (
	`reading_id` text NOT NULL,
	`locale` text NOT NULL,
	`title` text NOT NULL,
	`content` text NOT NULL,
	PRIMARY KEY(`reading_id`, `locale`),
	FOREIGN KEY (`reading_id`) REFERENCES `meditation_readings`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "locale_valid" CHECK("meditation_reading_translations"."locale" IN ('es', 'en'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `meditation_readings` (
	`id` text PRIMARY KEY NOT NULL,
	`author_id` text NOT NULL,
	`created_at` text NOT NULL, `version` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`author_id`) REFERENCES `authors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `reading_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`reading_id` text NOT NULL,
	`read_at` text NOT NULL, `user_id` text REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`reading_id`) REFERENCES `meditation_readings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reading_logs_user_idx` ON `reading_logs` (`user_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `reflection_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '',
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `reflection_categories_slug_unique` ON `reflection_categories` (`slug`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `reflection_themes` (
	`id` text PRIMARY KEY NOT NULL,
	`category_id` text NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '',
	`target_question_count` integer NOT NULL,
	`catch_up_window_days` integer DEFAULT 2 NOT NULL,
	`edit_window_days` integer DEFAULT 3 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `reflection_categories`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `theme_cohorts` (
	`id` text PRIMARY KEY NOT NULL,
	`theme_id` text NOT NULL,
	`name` text NOT NULL,
	`enrollment_start_date` text NOT NULL,
	`enrollment_end_date` text NOT NULL,
	`program_start_date` text NOT NULL,
	`enrollment_grace_days` integer NOT NULL,
	`status` text DEFAULT 'upcoming' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`theme_id`) REFERENCES `reflection_themes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `reflection_questions` (
	`id` text PRIMARY KEY NOT NULL,
	`category_id` text NOT NULL,
	`theme_id` text,
	`prompt` text NOT NULL,
	`periodicity` text NOT NULL,
	`preferred_time_of_day` text,
	`response_type` text DEFAULT 'text' NOT NULL,
	`is_default_suggested` integer DEFAULT 0 NOT NULL,
	`order_index` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL, `config` text,
	FOREIGN KEY (`category_id`) REFERENCES `reflection_categories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`theme_id`) REFERENCES `reflection_themes`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`role` text,
	`banned` integer DEFAULT false,
	`ban_reason` text,
	`ban_expires` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `user_email_unique` ON `user` (`email`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `session` (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` text NOT NULL,
	`impersonated_by` text,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `session_token_unique` ON `session` (`token`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `session_userId_idx` ON `session` (`user_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `account` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `account_userId_idx` ON `account` (`user_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `verification_identifier_idx` ON `verification` (`identifier`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`title` text NOT NULL,
	`category` text NOT NULL,
	`description` text DEFAULT '',
	`is_done` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `user_question_preferences` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`question_id` text NOT NULL,
	`is_enabled` integer DEFAULT true NOT NULL,
	`is_pinned_shortcut` integer DEFAULT false NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`question_id`) REFERENCES `reflection_questions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `user_question_preferences_user_question_idx` ON `user_question_preferences` (`user_id`,`question_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `user_theme_progress` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`theme_id` text NOT NULL,
	`cohort_id` text NOT NULL,
	`cycle_run_number` integer DEFAULT 1 NOT NULL,
	`current_step` integer DEFAULT 1 NOT NULL,
	`answered_count` integer DEFAULT 0 NOT NULL,
	`skipped_count` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'in_progress' NOT NULL,
	`started_at` text NOT NULL,
	`completed_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`theme_id`) REFERENCES `reflection_themes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`cohort_id`) REFERENCES `theme_cohorts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `user_reflections` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`question_id` text NOT NULL,
	`theme_id` text,
	`cycle_run_id` text,
	`status` text DEFAULT 'answered' NOT NULL,
	`content` text,
	`numeric_value` integer,
	`skip_reason` text,
	`for_date` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`question_id`) REFERENCES `reflection_questions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`theme_id`) REFERENCES `reflection_themes`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`cycle_run_id`) REFERENCES `user_theme_progress`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "numeric_value_range" CHECK("user_reflections"."numeric_value" IS NULL OR ("user_reflections"."numeric_value" >= 1 AND "user_reflections"."numeric_value" <= 10))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `user_reflection_items` (
	`id` text PRIMARY KEY NOT NULL,
	`reflection_id` text NOT NULL,
	`order_index` integer NOT NULL,
	`content` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`reflection_id`) REFERENCES `user_reflections`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `user_reflection_items_reflection_idx` ON `user_reflection_items` (`reflection_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `program_step_contents` (
	`id` text PRIMARY KEY NOT NULL,
	`question_id` text NOT NULL,
	`video_url` text,
	`preparatory_text` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`question_id`) REFERENCES `reflection_questions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `program_step_contents_question_idx` ON `program_step_contents` (`question_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `program_step_resources` (
	`id` text PRIMARY KEY NOT NULL,
	`step_content_id` text NOT NULL,
	`kind` text NOT NULL,
	`label` text NOT NULL,
	`url` text NOT NULL,
	`order_index` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`step_content_id`) REFERENCES `program_step_contents`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `program_step_resources_step_content_idx` ON `program_step_resources` (`step_content_id`);
