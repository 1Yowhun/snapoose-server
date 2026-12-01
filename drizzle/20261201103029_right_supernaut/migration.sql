ALTER TABLE "payment" DROP CONSTRAINT "payment_voucher_id_vouchers_id_fkey";--> statement-breakpoint
ALTER TABLE "payment" RENAME COLUMN "voucher_id" TO "voucher_code";--> statement-breakpoint
ALTER TABLE "payment" ALTER COLUMN "voucher_code" SET DATA TYPE varchar(50) USING "voucher_code"::varchar(50);