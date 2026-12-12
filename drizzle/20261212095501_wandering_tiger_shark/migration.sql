CREATE TYPE "voucher_mode" AS ENUM('BULK', 'NORMAL');--> statement-breakpoint
ALTER TABLE "vouchers" ADD COLUMN "mode" "voucher_mode";