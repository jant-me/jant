CREATE TABLE "thread_embedding" (
	"site_id" text NOT NULL,
	"thread_id" text NOT NULL,
	"language" text,
	"content_hash" text NOT NULL,
	"model" text NOT NULL,
	"dimensions" integer NOT NULL,
	"vector" text NOT NULL,
	"status" text DEFAULT 'ready' NOT NULL,
	"last_error" text,
	"updated_at" integer NOT NULL,
	CONSTRAINT "thread_embedding_site_id_thread_id_pk" PRIMARY KEY("site_id","thread_id"),
	CONSTRAINT "chk_thread_embedding_status" CHECK ("thread_embedding"."status" IN ('ready', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "thread_neighbor" (
	"site_id" text NOT NULL,
	"source_thread_id" text NOT NULL,
	"target_thread_id" text NOT NULL,
	"scope" text NOT NULL,
	"score" integer NOT NULL,
	"rank" integer NOT NULL,
	"updated_at" integer NOT NULL,
	CONSTRAINT "thread_neighbor_site_id_source_thread_id_scope_target_thread_id_pk" PRIMARY KEY("site_id","source_thread_id","scope","target_thread_id"),
	CONSTRAINT "chk_thread_neighbor_scope" CHECK ("thread_neighbor"."scope" IN ('public', 'author'))
);
--> statement-breakpoint
ALTER TABLE "thread_embedding" ADD CONSTRAINT "thread_embedding_site_id_site_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."site"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "thread_neighbor" ADD CONSTRAINT "thread_neighbor_site_id_site_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."site"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_thread_embedding_site_status" ON "thread_embedding" USING btree ("site_id","status");--> statement-breakpoint
CREATE INDEX "idx_thread_neighbor_source_scope_rank" ON "thread_neighbor" USING btree ("site_id","source_thread_id","scope","rank");