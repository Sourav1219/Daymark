CREATE TABLE "attachment_erasures" (
	"storage_key" varchar(512) PRIMARY KEY NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "privacy_requests" ADD COLUMN "browser_receipt_hash" varchar(64);--> statement-breakpoint
CREATE INDEX "attachment_erasures_due_idx" ON "attachment_erasures" USING btree ("next_attempt_at");--> statement-breakpoint
CREATE INDEX "privacy_requests_browser_receipt_created_idx" ON "privacy_requests" USING btree ("browser_receipt_hash","created_at");