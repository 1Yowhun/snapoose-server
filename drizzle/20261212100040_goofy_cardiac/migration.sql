ALTER TABLE "vouchers" ALTER COLUMN "mode" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "voucher_mode";--> statement-breakpoint
CREATE TYPE "voucher_mode" AS ENUM('BULK', 'SINGLE');--> statement-breakpoint
ALTER TABLE "vouchers" ALTER COLUMN "mode" SET DATA TYPE "voucher_mode" USING "mode"::"voucher_mode";