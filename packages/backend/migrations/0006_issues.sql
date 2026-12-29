CREATE TYPE "public"."priority" AS ENUM('none', 'low', 'medium', 'high', 'urgent');--> statement-breakpoint
CREATE TABLE "issue" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"number" integer NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"status_id" text NOT NULL,
	"priority" "priority" NOT NULL,
	"assignee_id" text,
	"created_by" text,
	"position" bigint NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "issue_project_id_number_unique" UNIQUE("project_id","number")
);--> statement-breakpoint
DROP INDEX "status_project_id_index";--> statement-breakpoint
ALTER TABLE "status" ADD CONSTRAINT "status_project_id_id_unique" UNIQUE("project_id","id");--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "last_issue_number" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_assignee_id_account_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."account"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_created_by_account_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."account"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_project_id_status_id_status_project_id_id_fk" FOREIGN KEY ("project_id","status_id") REFERENCES "public"."status"("project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "issue_project_id_status_id_position_index" ON "issue" USING btree ("project_id","status_id","position");