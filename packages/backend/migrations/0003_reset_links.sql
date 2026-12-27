CREATE TABLE "reset_link" (
	"id" text PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"account_id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "reset_link_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "reset_link_not_used_and_revoked" CHECK ("reset_link"."used_at" is null or "reset_link"."revoked_at" is null)
);
--> statement-breakpoint
ALTER TABLE "reset_link" ADD CONSTRAINT "reset_link_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reset_link_account_id_index" ON "reset_link" USING btree ("account_id");