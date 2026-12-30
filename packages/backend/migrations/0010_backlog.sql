ALTER TABLE "status" ADD COLUMN "is_backlog" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Until now, new issues started in the first status, so that one is the Backlog.
UPDATE "status" SET "is_backlog" = true WHERE "id" IN (
  SELECT DISTINCT ON ("project_id") "id" FROM "status" ORDER BY "project_id", "position", "id"
);--> statement-breakpoint
CREATE UNIQUE INDEX "status_backlog_unique" ON "status" USING btree ("project_id") WHERE "status"."is_backlog";
