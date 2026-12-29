ALTER TABLE "issue" ADD COLUMN "description_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "issue" ADD COLUMN "description_changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "issue" ADD COLUMN "description_changed_by" text;--> statement-breakpoint
-- Until now, a description never changed after its issue was created.
UPDATE "issue" SET "description_changed_at" = "created_at", "description_changed_by" = "created_by";--> statement-breakpoint
ALTER TABLE "issue" ALTER COLUMN "description_changed_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_description_changed_by_account_id_fk" FOREIGN KEY ("description_changed_by") REFERENCES "public"."account"("id") ON DELETE set null ON UPDATE no action;
