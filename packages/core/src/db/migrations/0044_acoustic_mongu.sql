CREATE TABLE `__keep_media` AS SELECT * FROM `media`;--> statement-breakpoint
CREATE TABLE `__keep_nav_item` AS SELECT * FROM `nav_item`;--> statement-breakpoint
CREATE TABLE `__keep_path_registry` AS SELECT * FROM `path_registry`;--> statement-breakpoint
CREATE TABLE `__keep_thread_collection` AS SELECT * FROM `thread_collection`;--> statement-breakpoint
DELETE FROM `media`;--> statement-breakpoint
DELETE FROM `nav_item`;--> statement-breakpoint
DELETE FROM `path_registry`;--> statement-breakpoint
DELETE FROM `thread_collection`;--> statement-breakpoint
CREATE TABLE `__new_post` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`format` text NOT NULL,
	`status` text DEFAULT 'published' NOT NULL,
	`visibility` text DEFAULT 'public',
	`pinned_at` integer,
	`featured_at` integer,
	`title` text,
	`url` text,
	`body` text,
	`body_html` text,
	`body_html_version` integer DEFAULT 1 NOT NULL,
	`body_text` text,
	`word_count` integer,
	`quote_text` text,
	`summary` text,
	`rating` real,
	`preview_image_key` text,
	`preview_kind` text,
	`preview_provider` text,
	`preview_icon_key` text,
	`reply_to_id` text,
	`thread_id` text NOT NULL,
	`language` text,
	`translation_group_id` text,
	`quiet_reply` integer DEFAULT false NOT NULL,
	`published_at` integer,
	`last_activity_at` integer,
	`thread_updated_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`site_id`) REFERENCES `site`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`site_id`,`reply_to_id`) REFERENCES `__new_post`(`site_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`site_id`,`thread_id`) REFERENCES `__new_post`(`site_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "chk_post_reply_to_not_self" CHECK("__new_post"."reply_to_id" IS NULL OR "__new_post"."reply_to_id" <> "__new_post"."id"),
	CONSTRAINT "chk_post_thread_shape" CHECK((
        "__new_post"."reply_to_id" IS NULL
        AND "__new_post"."thread_id" = "__new_post"."id"
      ) OR (
        "__new_post"."reply_to_id" IS NOT NULL
        AND "__new_post"."thread_id" <> "__new_post"."id"
      ))
);--> statement-breakpoint
CREATE UNIQUE INDEX `__new_uq_post_site_id_id` ON `__new_post` (`site_id`,`id`);--> statement-breakpoint
INSERT INTO `__new_post`("rowid", "id", "site_id", "format", "status", "visibility", "pinned_at", "featured_at", "title", "url", "body", "body_html", "body_html_version", "body_text", "word_count", "quote_text", "summary", "rating", "preview_image_key", "preview_kind", "preview_provider", "preview_icon_key", "reply_to_id", "thread_id", "language", "translation_group_id", "quiet_reply", "published_at", "last_activity_at", "thread_updated_at", "created_at", "updated_at") SELECT "rowid", "id", "site_id", "format", "status", "visibility", "pinned_at", "featured_at", "title", "url", "body", "body_html", "body_html_version", "body_text", "word_count", "quote_text", "summary", "rating", "preview_image_key", "preview_kind", "preview_provider", "preview_icon_key", "reply_to_id", "thread_id", "language", "translation_group_id", "quiet_reply", "published_at", "last_activity_at", "thread_updated_at", "created_at", "updated_at" FROM `post` ORDER BY CASE WHEN "reply_to_id" IS NULL THEN 0 ELSE 1 END, "rowid";--> statement-breakpoint
DROP TABLE `post`;--> statement-breakpoint
ALTER TABLE `__new_post` RENAME TO `post`;--> statement-breakpoint
CREATE TRIGGER post_ai AFTER INSERT ON post BEGIN
  INSERT INTO post_fts(rowid, title, body_text, quote_text, url)
  VALUES (new.rowid, new.title, new.body_text, new.quote_text, new.url);
END;--> statement-breakpoint
CREATE TRIGGER post_ad AFTER DELETE ON post BEGIN
  INSERT INTO post_fts(post_fts, rowid, title, body_text, quote_text, url)
  VALUES ('delete', old.rowid, old.title, old.body_text, old.quote_text, old.url);
END;--> statement-breakpoint
CREATE TRIGGER post_au AFTER UPDATE ON post BEGIN
  INSERT INTO post_fts(post_fts, rowid, title, body_text, quote_text, url)
  VALUES ('delete', old.rowid, old.title, old.body_text, old.quote_text, old.url);
  INSERT INTO post_fts(rowid, title, body_text, quote_text, url)
  VALUES (new.rowid, new.title, new.body_text, new.quote_text, new.url);
END;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_post_site_id_id` ON `post` (`site_id`,`id`);--> statement-breakpoint
CREATE INDEX `idx_post_site_thread_id` ON `post` (`site_id`,`thread_id`);--> statement-breakpoint
CREATE INDEX `idx_post_site_thread_created` ON `post` (`site_id`,`thread_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `idx_post_site_status_published` ON `post` (`site_id`,`status`,`published_at`);--> statement-breakpoint
CREATE INDEX `idx_post_site_status_activity` ON `post` (`site_id`,`status`,`last_activity_at`);--> statement-breakpoint
CREATE INDEX `idx_post_site_root_published_activity` ON `post` (`site_id`,`last_activity_at`,`id`) WHERE "post"."reply_to_id" IS NULL AND "post"."status" = 'published';--> statement-breakpoint
CREATE INDEX `idx_post_site_root_thread_updated` ON `post` (`site_id`,`thread_updated_at`,`id`) WHERE "post"."reply_to_id" IS NULL AND "post"."status" = 'published';--> statement-breakpoint
CREATE INDEX `idx_post_site_root_draft_updated` ON `post` (`site_id`,`updated_at`,`id`) WHERE "post"."reply_to_id" IS NULL AND "post"."status" = 'draft';--> statement-breakpoint
CREATE INDEX `idx_post_site_reply_thread_created` ON `post` (`site_id`,`thread_id`,`created_at`,`id`) WHERE "post"."reply_to_id" IS NOT NULL AND "post"."status" = 'published';--> statement-breakpoint
CREATE INDEX `idx_post_site_featured_thread_published` ON `post` (`site_id`,`thread_id`,`published_at`,`id`) WHERE "post"."status" = 'published' AND "post"."featured_at" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_post_site_translation_group_language` ON `post` (`site_id`,`translation_group_id`,`language`) WHERE "post"."translation_group_id" IS NOT NULL;--> statement-breakpoint
DROP INDEX `__new_uq_post_site_id_id`;--> statement-breakpoint
INSERT INTO `media` ("id", "site_id", "post_id", "filename", "original_name", "mime_type", "size", "storage_key", "provider", "width", "height", "duration_seconds", "alt", "position", "blurhash", "waveform", "poster_key", "summary", "chars", "media_kind", "created_at", "updated_at") SELECT `id`, `site_id`, `post_id`, `filename`, `original_name`, `mime_type`, `size`, `storage_key`, `provider`, `width`, `height`, `duration_seconds`, `alt`, `position`, `blurhash`, `waveform`, `poster_key`, `summary`, `chars`, `media_kind`, `created_at`, `updated_at` FROM `__keep_media`;--> statement-breakpoint
INSERT INTO `nav_item` ("id", "site_id", "type", "system_key", "collection_id", "smart_collection_id", "post_id", "label", "url", "placement", "position", "created_at", "updated_at") SELECT `id`, `site_id`, `type`, `system_key`, `collection_id`, `smart_collection_id`, `post_id`, `label`, `url`, `placement`, `position`, `created_at`, `updated_at` FROM `__keep_nav_item`;--> statement-breakpoint
INSERT INTO `path_registry` ("id", "site_id", "path", "kind", "post_id", "collection_id", "smart_collection_id", "redirect_to_path", "redirect_type", "archive_query", "created_at", "updated_at") SELECT `id`, `site_id`, `path`, `kind`, `post_id`, `collection_id`, `smart_collection_id`, `redirect_to_path`, `redirect_type`, `archive_query`, `created_at`, `updated_at` FROM `__keep_path_registry`;--> statement-breakpoint
INSERT INTO `thread_collection` ("site_id", "thread_id", "collection_id", "created_at", "position", "pinned_at") SELECT `site_id`, `thread_id`, `collection_id`, `created_at`, `position`, `pinned_at` FROM `__keep_thread_collection`;--> statement-breakpoint
DROP TABLE `__keep_media`;--> statement-breakpoint
DROP TABLE `__keep_nav_item`;--> statement-breakpoint
DROP TABLE `__keep_path_registry`;--> statement-breakpoint
DROP TABLE `__keep_thread_collection`;
