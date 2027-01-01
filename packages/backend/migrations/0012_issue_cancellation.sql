ALTER TABLE "issue" ADD COLUMN "last_open_status_id" text;--> statement-breakpoint
ALTER TABLE "issue" ADD COLUMN "cancellation_reason" text;--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_last_open_status_id_status_id_fk" FOREIGN KEY ("last_open_status_id") REFERENCES "public"."status"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Issues that are currently open remember their status; done and canceled ones stay empty and reopen into Backlog.
UPDATE "issue" SET "last_open_status_id" = "issue"."status_id"
FROM "status"
WHERE "status"."id" = "issue"."status_id" AND "status"."category" IN ('not_started', 'active');--> statement-breakpoint
CREATE INDEX "issue_last_open_status_id_index" ON "issue" USING btree ("last_open_status_id");