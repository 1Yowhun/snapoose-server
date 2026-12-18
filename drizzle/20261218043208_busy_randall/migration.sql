DO $$ BEGIN
  CREATE TYPE "stage" AS ENUM('TAKING_PHOTOS', 'EDITING', 'SCANNING');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
  CREATE TYPE "status" AS ENUM('IN_PROGRESS', 'COMPLETED', 'INTERRUPTED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DROP INDEX IF EXISTS "session_expires_idx";--> statement-breakpoint
ALTER TABLE "session" DROP CONSTRAINT IF EXISTS "session_status_valid";--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "stage" "stage" DEFAULT 'TAKING_PHOTOS'::"stage" NOT NULL;--> statement-breakpoint
ALTER TABLE "session" ALTER COLUMN "status" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "session" ALTER COLUMN "status" SET DATA TYPE "status" USING "status"::"status";--> statement-breakpoint
ALTER TABLE "session" ALTER COLUMN "status" SET DEFAULT 'IN_PROGRESS'::"status";--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "session_expires_idx" ON "session" ("expires_at") WHERE "status" = 'COMPLETED'::"status" AND "expires_at" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_status_valid" CHECK ("status" IN ('IN_PROGRESS'::"status", 'COMPLETED'::"status", 'INTERRUPTED'::"status"));