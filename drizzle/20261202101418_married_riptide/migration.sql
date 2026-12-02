CREATE TYPE "voucher_type" AS ENUM('EVENT', 'COMPENSATION');--> statement-breakpoint
ALTER TABLE "vouchers" ADD COLUMN "voucherType" "voucher_type";