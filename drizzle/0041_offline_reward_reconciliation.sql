ALTER TABLE "tasks" ADD COLUMN "schedule_timezone" varchar(64);--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "offline_created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "xp_ledger" ADD COLUMN "penalty_reversed_at" timestamp with time zone;