CREATE TABLE "link_email" (
	"id" text PRIMARY KEY NOT NULL,
	"invite_id" text,
	"reset_link_id" text,
	"sent_by" text,
	"started_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "link_email_invite_id_unique" UNIQUE("invite_id"),
	CONSTRAINT "link_email_reset_link_id_unique" UNIQUE("reset_link_id"),
	CONSTRAINT "link_email_for_one_link" CHECK (num_nonnulls("link_email"."invite_id", "link_email"."reset_link_id") = 1)
);
--> statement-breakpoint
ALTER TABLE "link_email" ADD CONSTRAINT "link_email_invite_id_invite_id_fk" FOREIGN KEY ("invite_id") REFERENCES "public"."invite"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_email" ADD CONSTRAINT "link_email_reset_link_id_reset_link_id_fk" FOREIGN KEY ("reset_link_id") REFERENCES "public"."reset_link"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_email" ADD CONSTRAINT "link_email_sent_by_account_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."account"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "link_email_sent_by_started_at_index" ON "link_email" USING btree ("sent_by","started_at");