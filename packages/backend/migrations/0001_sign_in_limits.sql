CREATE TABLE "address_attempt" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL,
	CONSTRAINT "address_attempt_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "failed_sign_in" (
	"email_hash" text PRIMARY KEY NOT NULL,
	"count" integer NOT NULL,
	"started_at" timestamp with time zone NOT NULL
);
