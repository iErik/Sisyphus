CREATE TYPE "public"."project_color" AS ENUM('gray', 'blue', 'green', 'orange', 'pink', 'purple');--> statement-breakpoint
CREATE TYPE "public"."status_category" AS ENUM('not_started', 'active', 'done', 'canceled');--> statement-breakpoint
CREATE TYPE "public"."status_color" AS ENUM('gray', 'blue', 'green', 'yellow', 'orange', 'pink', 'purple', 'clay');--> statement-breakpoint
CREATE TABLE "project" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"color" "project_color" NOT NULL,
	"prefix" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "project_prefix_unique" UNIQUE("prefix"),
	CONSTRAINT "project_prefix_is_valid" CHECK ("project"."prefix" ~ '^[A-Z][A-Z0-9]{1,5}$')
);
--> statement-breakpoint
CREATE TABLE "status" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"name" text NOT NULL,
	"category" "status_category" NOT NULL,
	"color" "status_color" NOT NULL,
	"position" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "status" ADD CONSTRAINT "status_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "status_project_id_index" ON "status" USING btree ("project_id");