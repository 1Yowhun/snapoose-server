import { Inject } from '@nestjs/common';
import { DRIZZLE } from '../../shared/infra/database/drizzle.factory.js';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import {
  NewPayment,
  Payment,
  payments,
} from '../../shared/infra/database/schema/payment.schema.js';
import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import {
  productBooths,
  products,
} from '../../shared/infra/database/schema/product.schema.js';
import {
  voucherBooths,
  vouchers,
} from '../../shared/infra/database/schema/voucher.schema.js';
import { withinPeriod } from '../../common/utils/withInPeriod.js';

const paymentResponse = {
  id: payments.id,
  tenantId: payments.tenantId,
  midtransOrderId: payments.midtransOrderId,
  productId: payments.productId,
  voucherId: payments.voucherId,
  voucherCode: payments.voucherCode,
  subtotal: payments.subtotal,
  discountAmount: payments.discountAmount,
  totalAmount: payments.totalAmount,
  paymentStatus: payments.paymentStatus,
  qrString: payments.qrString,
  expiresAt: payments.expiresAt,
};

export type PaymentResponse = Pick<
  Payment,
  | 'id'
  | 'midtransOrderId'
  | 'voucherCode'
  | 'subtotal'
  | 'discountAmount'
  | 'totalAmount'
  | 'paymentStatus'
  | 'qrString'
  | 'expiresAt'
> & {
  productId: Payment['productId'];
};

export class PaymentRepository {
  constructor(@Inject(DRIZZLE) private readonly db: NodePgDatabase) {}

  async findByIdempotencyKey(
    tenantId: string,
    idempotencyKey: string,
    boothId: string,
  ) {
    const [data] = await this.db
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.tenantId, tenantId),
          eq(payments.idempotencyKey, idempotencyKey),
          eq(payments.boothId, boothId),
        ),
      )
      .limit(1);

    return data ?? null;
  }

  async findProduct(tenantId: string, boothId: string, productId: string) {
    const [data] = await this.db
      .select({ id: products.id, name: products.name, price: products.price })
      .from(products)
      .innerJoin(
        productBooths,
        and(
          eq(productBooths.productId, products.id),
          eq(productBooths.boothId, boothId),
        ),
      )
      .where(
        and(
          eq(products.id, productId),
          eq(products.tenantId, tenantId),
          eq(products.isActive, true),
        ),
      )
      .limit(1);

    return data ?? null;
  }

  async findVoucher(tenantId: string, boothId: string, voucherCode: string) {
    const normalizedCode = voucherCode.trim().toUpperCase();

    const [data] = await this.db
      .select({
        id: vouchers.id,
        discountPercent: vouchers.discountPercent,
        mode: vouchers.mode,
      })
      .from(vouchers)
      .innerJoin(
        voucherBooths,
        and(
          eq(voucherBooths.voucherId, vouchers.id),
          eq(voucherBooths.boothId, boothId),
        ),
      )
      .where(
        and(
          eq(vouchers.tenantId, tenantId),
          eq(vouchers.isActive, true),
          withinPeriod(vouchers.validFrom, vouchers.validUntil),
          or(
            and(
              eq(vouchers.mode, 'SINGLE'),
              eq(vouchers.voucherCode, normalizedCode),
              or(
                isNull(vouchers.quota),
                lt(vouchers.usedCount, vouchers.quota),
              ),
            ),
            and(
              eq(vouchers.mode, 'BULK'),
              sql`EXISTS (
                SELECT 1
                FROM jsonb_array_elements(${vouchers.voucherChildren}) AS elem
                WHERE elem->>'voucherCode' = ${normalizedCode}
                  AND (elem->>'quota')::int > 0
              )`,
            ),
          ),
        ),
      )
      .limit(1);

    if (!data) return null;

    return {
      ...data,
      voucherCode: normalizedCode,
    };
  }

  async createPending(
    data: Omit<
      NewPayment,
      | 'subtotal'
      | 'discountAmount'
      | 'totalAmount'
      | 'paymentStatus'
      | 'settlementAt'
    >,
    subtotal: number,
    mode?: string | null,
  ) {
    return this.db.transaction(async (tx) => {
      let discount = 0;

      if (data.voucherId) {
        let reserved: { discountPercent: number } | undefined;

        if (mode === 'BULK' && data.voucherCode) {
          [reserved] = await tx
            .update(vouchers)
            .set({
              usedCount: sql`${vouchers.usedCount} + 1`,
              voucherChildren: sql`(
                SELECT jsonb_agg(
                  CASE
                    WHEN elem->>'voucherCode' = ${data.voucherCode}
                      AND (elem->>'quota')::int > 0
                    THEN jsonb_set(
                      elem,
                      '{quota}',
                      to_jsonb((elem->>'quota')::int - 1)
                    )
                    ELSE elem
                  END
                )
                FROM jsonb_array_elements(${vouchers.voucherChildren}) AS elem
              )`,
            })
            .where(
              and(
                eq(vouchers.mode, 'BULK'),
                eq(vouchers.id, data.voucherId),
                eq(vouchers.tenantId, data.tenantId),
                eq(vouchers.isActive, true),
                withinPeriod(vouchers.validFrom, vouchers.validUntil),
                sql`EXISTS (
                  SELECT 1
                  FROM jsonb_array_elements(${vouchers.voucherChildren}) AS elem
                  WHERE elem->>'voucherCode' = ${data.voucherCode}
                    AND (elem->>'quota')::int > 0
                )`,
              ),
            )
            .returning({ discountPercent: vouchers.discountPercent });
        } else {
          [reserved] = await tx
            .update(vouchers)
            .set({ usedCount: sql`${vouchers.usedCount} + 1` })
            .where(
              and(
                eq(vouchers.mode, 'SINGLE'),
                eq(vouchers.id, data.voucherId),
                eq(vouchers.tenantId, data.tenantId),
                eq(vouchers.isActive, true),
                withinPeriod(vouchers.validFrom, vouchers.validUntil),
                or(
                  isNull(vouchers.quota),
                  lt(vouchers.usedCount, vouchers.quota),
                ),
              ),
            )
            .returning({ discountPercent: vouchers.discountPercent });
        }

        if (!reserved) return null;
        discount = Math.floor((subtotal * reserved.discountPercent) / 100);
      }

      const total = subtotal - discount;

      const [payment] = await tx
        .insert(payments)
        .values({
          ...data,
          subtotal: subtotal.toString(),
          discountAmount: discount.toString(),
          totalAmount: total.toString(),
          // Voucher 100% tidak perlu ke Midtrans
          paymentStatus: total === 0 ? 'PAID' : 'PENDING',
          settlementAt: total === 0 ? new Date() : null,
        })
        .returning(paymentResponse);

      return payment;
    });
  }

  async findByMidtransOrderId(orderId: string) {
    const [payment] = await this.db
      .select()
      .from(payments)
      .where(eq(payments.midtransOrderId, orderId))
      .limit(1);

    return payment ?? null;
  }

  async saveQr(id: string, qrString: string, expiresAt: Date) {
    const [data] = await this.db
      .update(payments)
      .set({ qrString, expiresAt })
      .where(and(eq(payments.id, id), eq(payments.paymentStatus, 'PENDING')))
      .returning(paymentResponse);

    return data ?? null;
  }
  async markPaid(id: string) {
    const [data] = await this.db
      .update(payments)
      .set({ paymentStatus: 'PAID', settlementAt: new Date() })
      .where(and(eq(payments.id, id), eq(payments.paymentStatus, 'PENDING')))
      .returning(paymentResponse);

    return data ?? null;
  }
  async markFailed(id: string, status: 'EXPIRED' | 'FAILED') {
    return this.db.transaction(async (tx) => {
      const [data] = await tx
        .update(payments)
        .set({ paymentStatus: status })
        .where(and(eq(payments.id, id), eq(payments.paymentStatus, 'PENDING')))
        .returning({ ...paymentResponse });
      if (!data) return null; // sudah diproses sebelumnya

      if (data.voucherId) {
        await tx
          .update(vouchers)
          .set({
            usedCount: sql`GREATEST(${vouchers.usedCount} - 1, 0)`,
            voucherChildren: sql`CASE WHEN ${vouchers.mode} = 'BULK' THEN (
              SELECT jsonb_agg(
                CASE WHEN t.elem->>'voucherCode' = ${data.voucherCode}
                  THEN jsonb_set(t.elem, '{quota}', to_jsonb((t.elem->>'quota')::int + 1))
                  ELSE t.elem END
                ORDER BY t.ord)
              FROM jsonb_array_elements(${vouchers.voucherChildren}) WITH ORDINALITY AS t(elem, ord)
            ) ELSE ${vouchers.voucherChildren} END`,
          })
          .where(
            and(
              eq(vouchers.id, data.voucherId),
              eq(vouchers.tenantId, data.tenantId),
            ),
          );
      }
      return data;
    });
  }

  async findById(id: string) {
    const [data] = await this.db
      .select(paymentResponse)
      .from(payments)
      .where(eq(payments.id, id))
      .limit(1);

    return data ?? null;
  }

  // Payment hanya bisa dibaca oleh booth yang membuatnya
  async findForDevice(id: string, tenantId: string, boothId: string) {
    const [data] = await this.db
      .select(paymentResponse)
      .from(payments)
      .where(
        and(
          eq(payments.id, id),
          eq(payments.tenantId, tenantId),
          eq(payments.boothId, boothId),
        ),
      )
      .limit(1);

    return data ?? null;
  }

  async cancelAndReleaseVoucher(
    paymentId: string,
    nextStatus: 'CANCELLED' | 'EXPIRED',
  ) {
    return this.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(payments)
        .set({
          paymentStatus: nextStatus,
        })
        .where(
          and(
            eq(payments.id, paymentId),
            eq(payments.paymentStatus, 'PENDING'),
          ),
        )
        .returning();

      if (!updated) return null;

      if (updated.voucherId) {
        if (updated.voucherCode) {
          // Jika ada voucherCode, baru update usedCount + (opsional) jsonb untuk BULK
          await tx
            .update(vouchers)
            .set({
              usedCount: sql`GREATEST(0, ${vouchers.usedCount} - 1)`,
              voucherChildren: sql`
                CASE
                  WHEN ${vouchers.mode} = 'BULK' THEN (
                    SELECT jsonb_agg(
                      CASE
                        WHEN elem->>'voucherCode' = ${updated.voucherCode}::text
                        THEN jsonb_set(elem, '{quota}', to_jsonb((elem->>'quota')::int + 1))
                        ELSE elem
                      END
                    )
                    FROM jsonb_array_elements(${vouchers.voucherChildren}) AS elem
                  )
                  ELSE ${vouchers.voucherChildren}
                END
              `,
            })
            .where(eq(vouchers.id, updated.voucherId));
        } else {
          // Kalau tidak ada voucherCode, cukup rollback usedCount
          await tx
            .update(vouchers)
            .set({
              usedCount: sql`GREATEST(0, ${vouchers.usedCount} - 1)`,
            })
            .where(eq(vouchers.id, updated.voucherId));
        }
      }

      return updated;
    });
  }
}
