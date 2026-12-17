import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  NotFoundException,
} from '@nestjs/common';
import { DRIZZLE } from '../../../shared/infra/database/drizzle.factory.js';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import {
  NewVoucher,
  voucherBooths,
  vouchers,
} from '../../../shared/infra/database/schema/voucher.schema.js';
import {
  QuotaStatus,
  UpdateVoucherDto,
  VoucherFilterDto,
  VoucherUpdateInput,
} from '../../../dto/voucher.dto.js';
import {
  SQL,
  and,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  sql,
} from 'drizzle-orm';
import { catalogues } from '../../../shared/infra/database/schema/catalogue.schema.js';
import { booths } from '../../../shared/infra/database/schema/booth.schema.js';
import { withinPeriod } from '../../../common/utils/withInPeriod.js';
import { setWibTime } from '../../../common/utils/wibDate.js';
import { convertCSV } from '../../../common/utils/csv.js';

export class VoucherRepository {
  constructor(@Inject(DRIZZLE) private readonly db: NodePgDatabase) {}

  async createVoucher(data: NewVoucher, boothIds: string[]) {
    const uniqueBoothIds = [...new Set(boothIds)];

    const payload: NewVoucher = {
      ...data,
      validUntil: data.validUntil
        ? setWibTime(data.validUntil)
        : data.validUntil,
    };

    try {
      return await this.db.transaction(async (tx) => {
        if (uniqueBoothIds.length > 0) {
          const found = await tx
            .select({ id: booths.id })
            .from(booths)
            .where(
              and(
                inArray(booths.id, uniqueBoothIds),
                eq(booths.tenantId, data.tenantId),
              ),
            );
          if (found.length !== uniqueBoothIds.length) {
            throw new NotFoundException('Booth not found');
          }
        }

        const [newVoucher] = await tx
          .insert(vouchers)
          .values(payload)
          .returning();

        if (uniqueBoothIds.length > 0) {
          await tx.insert(voucherBooths).values(
            uniqueBoothIds.map((boothId) => ({
              voucherId: newVoucher.id,
              boothId,
            })),
          );
        }

        const csvBuffer = payload.voucherChildren?.length
          ? convertCSV(payload.voucherChildren)
          : null;

        return {
          newVoucher,
          csvBuffer,
        };
      });
    } catch (e: any) {
      if (e instanceof HttpException) throw e;

      const err = e.cause ?? e;
      if (err.code === '23505') {
        throw new ConflictException('Voucher code already exists');
      }
      if (err.code === '23503') {
        throw new NotFoundException('Booth not found');
      }

      throw e;
    }
  }

  async getVoucher(tenantId: string, filter: VoucherFilterDto) {
    const page = filter.page ?? 1;
    const limit = filter.limit ?? 20;
    const offset = (page - 1) * limit;
    const remaining = sql<number>`(${vouchers.quota} - ${vouchers.usedCount})`;
    const conditions: (SQL | undefined)[] = [eq(vouchers.tenantId, tenantId)];

    if (filter.status?.length) {
      conditions.push(
        inArray(
          vouchers.isActive,
          filter.status.map((status) => status === 'active'),
        ),
      );
    }

    const available = or(isNull(vouchers.quota), gt(remaining, 0));
    const exhausted = and(isNotNull(vouchers.quota), lte(remaining, 0));

    if (filter.quotaStatus?.length) {
      const quotaConditions = [];

      if (filter.quotaStatus.includes(QuotaStatus.AVALIABLE)) {
        quotaConditions.push(available);
      }

      if (filter.quotaStatus.includes(QuotaStatus.EXHAUSTED)) {
        quotaConditions.push(exhausted);
      }

      if (quotaConditions.length > 0) {
        conditions.push(or(...quotaConditions));
      }
    }

    if (filter.remainingMin !== undefined) {
      conditions.push(gte(remaining, filter.remainingMin));
    }

    if (filter.remainingMax !== undefined) {
      conditions.push(lte(remaining, filter.remainingMax));
    }

    const [items, countRows] = await Promise.all([
      this.db
        .select()
        .from(vouchers)
        .where(and(...conditions))
        .orderBy(desc(vouchers.createdAt), desc(vouchers.id))
        .limit(limit)
        .offset(offset),
      this.db
        .select({ total: count() })
        .from(vouchers)
        .where(and(...conditions)),
    ]);
    const total = countRows[0]?.total ?? 0;
    const totalPages = Math.ceil(total / limit);

    return {
      items,
      meta: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    };
  }

  async getVoucherById(tenantId: string, id: string) {
    const [row] = await this.db
      .select()
      .from(vouchers)
      .where(and(eq(vouchers.tenantId, tenantId), eq(vouchers.id, id)))
      .limit(1);
    return row ?? null;
  }

  async getVoucherByCode(
    tenantId: string,
    boothId: string,
    voucherCode: string,
  ) {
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

  async updateVoucher(
    tenantId: string,
    id: string,
    data: VoucherUpdateInput,
    userId: string,
  ) {
    const { boothIds, ...fields } = data;
    const uniqueBoothIds = boothIds ? [...new Set(boothIds)] : undefined;

    try {
      return await this.db.transaction(async (tx) => {
        if (uniqueBoothIds) {
          const validBooths = await tx
            .select({ id: booths.id })
            .from(booths)
            .where(
              and(
                eq(booths.tenantId, tenantId),
                inArray(booths.id, uniqueBoothIds),
              ),
            );
          if (validBooths.length !== uniqueBoothIds.length)
            throw new BadRequestException(
              'One or more booths were not found or do not belong to this tenant',
            );
        }

        const [updated] = await tx
          .update(vouchers)
          .set({ ...fields, updatedBy: userId })
          .where(and(eq(vouchers.tenantId, tenantId), eq(vouchers.id, id)))
          .returning();
        if (!updated) throw new NotFoundException('Voucher not found');

        // Ganti seluruh relasi booth dengan daftar baru
        if (uniqueBoothIds) {
          await tx.delete(voucherBooths).where(eq(voucherBooths.voucherId, id));
          await tx
            .insert(voucherBooths)
            .values(
              uniqueBoothIds.map((boothId) => ({ voucherId: id, boothId })),
            );
        }

        return updated;
      });
    } catch (err: any) {
      if (err instanceof HttpException) throw err;
      // usedCount naik di antara pengecekan service dan update ini
      if ((err.cause ?? err).code === '23514')
        throw new ConflictException('Quota must not be less than used count');
      throw err;
    }
  }
}
