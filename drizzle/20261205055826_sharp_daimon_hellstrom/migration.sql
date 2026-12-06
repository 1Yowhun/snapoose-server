CREATE TABLE "product_frames" (
	"product_id" uuid,
	"frame_id" uuid,
	CONSTRAINT "product_frames_pkey" PRIMARY KEY("product_id","frame_id")
);
--> statement-breakpoint
DROP TABLE "frame_booths";--> statement-breakpoint
ALTER TABLE "vouchers" ADD COLUMN "image_justification" text;--> statement-breakpoint
ALTER TABLE "vouchers" ALTER COLUMN "voucherType" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "voucher_type";--> statement-breakpoint
CREATE TYPE "voucher_type" AS ENUM('EVENT', 'SYSTEM_ERROR', 'MIDTRANS_ERROR');--> statement-breakpoint
ALTER TABLE "vouchers" ALTER COLUMN "voucherType" SET DATA TYPE "voucher_type" USING "voucherType"::"voucher_type";--> statement-breakpoint
CREATE INDEX "product_frames_frame_id_idx" ON "product_frames" ("frame_id");--> statement-breakpoint
ALTER TABLE "product_frames" ADD CONSTRAINT "product_frames_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "product_frames" ADD CONSTRAINT "product_frames_frame_id_frames_id_fkey" FOREIGN KEY ("frame_id") REFERENCES "frames"("id") ON DELETE CASCADE;