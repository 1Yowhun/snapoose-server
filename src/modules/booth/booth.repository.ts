import { ConflictException, Inject, NotFoundException } from '@nestjs/common';
import { DRIZZLE } from '../../shared/infra/database/drizzle.factory.js';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import {
  Booth,
  NewBooth,
  booths,
} from '../../shared/infra/database/schema/booth.schema.js';
import {
  and,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  or,
  sql,
} from 'drizzle-orm';
import { locations } from '../../shared/infra/database/schema/location.schema.js';
import { FilterBoothDto, PatchBoothDto } from '../../dto/booth.dto.js';
import { PaginatedResult } from '../../common/interface/pagination.interface.js';
import { payments } from '../../shared/infra/database/schema/payment.schema.js';
import { sessions } from '../../shared/infra/database/schema/session.schema.js';

export class BoothRepository {
  constructor(@Inject(DRIZZLE) private readonly db: NodePgDatabase) {}

  async findLocationById(id: string, tenantId: string) {
    const [data] = await this.db
      .select()
      .from(locations)
      .where(
        and(
          eq(locations.id, id),
          eq(locations.tenantId, tenantId),
          eq(locations.isActive, true),
        ),
      )
      .limit(1);

    return data ?? null;
  }

  async create(data: NewBooth) {
    return await this.db.insert(booths).values(data);
  }

  async updateBooth(
    tenantId: string,
    id: string,
    data: PatchBoothDto,
    userId: string,
  ) {
    // kunci dlu booth row yang bersangkutan
    return await this.db.transaction(async (tx) => {
      const [current] = await tx
        .select({ locationId: booths.locationId })
        .from(booths)
        .where(and(eq(booths.tenantId, tenantId), eq(booths.id, id)))
        .for('update')
        .limit(1);
      if (!current) return null;

      // check kalau user update location id maka eksekusi dibawah nya kalau tidak maka langsung loncat ke update
      const locationChanged =
        data.locationId !== undefined && data.locationId !== current.locationId;

      // kalau ada pertama tama
      if (locationChanged) {
        /**
         * check payment yang ada dibooth bersangkutan, setelah itu lihat dari payment 30 menit belakang dan
          salah satu dari ketiga kondisi, dimana kalau ada payment pending berarti busy, kalau ada sudah bayar namun
          sesi nya kosong berarti lagi foto berarti sibuk
          dan kalau session id nya baru dimulai berarti lagi foto sibuk
         */

        const [busy] = await tx
          .select({ id: payments.id })
          .from(payments)
          .leftJoin(sessions, eq(sessions.paymentId, payments.id))
          .where(
            and(
              eq(payments.boothId, id),
              gt(payments.createdAt, sql`now() - interval '30 minutes'`),
              or(
                eq(payments.paymentStatus, 'PENDING'),
                and(eq(payments.paymentStatus, 'PAID'), isNull(sessions.id)),
                eq(sessions.status, 'IN_PROGRESS'),
              ),
            ),
          )
          .limit(1);
        if (busy)
          throw new ConflictException(
            'Booth is currently in use; try again after the session finishes',
          );
        /**
         * check apakah location yang mau diubah active atau engga?
         * kalau engga throw error
         */
        const [activeLocation] = await tx
          .select({ id: locations.id })
          .from(locations)
          .where(
            and(
              eq(locations.id, data.locationId!),
              eq(locations.tenantId, tenantId),
              eq(locations.isActive, true),
            ),
          )
          .limit(1);

        if (!activeLocation)
          throw new NotFoundException(
            'Location was not found, is inactive, or does not belong to this tenant',
          );
      }
      const [row] = await tx
        .update(booths)
        .set({
          ...data,
          ...(locationChanged && { serialNumber: null, deviceTokenId: null }),
          updatedBy: userId,
        })
        .where(and(eq(booths.tenantId, tenantId), eq(booths.id, id)))
        .returning({ id: booths.id, isActive: booths.isActive })

      return row ?? null;
    });
  }

  async getBoothList(
    tenantId: string,
    filter: FilterBoothDto,
  ): Promise<PaginatedResult<Booth>> {
    const page = filter.page ?? 1;
    const limit = filter.limit ?? 20;
    const offset = (page - 1) * limit;
    const conditions = [eq(booths.tenantId, tenantId)];

    if (filter.locationIds?.length) {
      conditions.push(inArray(booths.locationId, filter.locationIds));
    }
    if (filter.statuses?.length) {
      conditions.push(
        inArray(
          booths.isActive,
          filter.statuses.map((s) => s === 'active'),
        ),
      );
    }

    const [items, countRows] = await Promise.all([
      this.db
        .select()
        .from(booths)
        .where(and(...conditions))
        .orderBy(desc(booths.createdAt), desc(booths.id))
        .limit(limit)
        .offset(offset),
      this.db
        .select({ total: count() })
        .from(booths)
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
}
