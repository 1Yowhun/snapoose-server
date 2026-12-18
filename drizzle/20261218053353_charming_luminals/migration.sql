ALTER TABLE "session" DROP CONSTRAINT "session_idempotency_key_key";--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN "last_heartbeat_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "session" DROP COLUMN "idempotency_key";