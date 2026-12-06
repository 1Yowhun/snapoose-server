import {
  BadRequestException,
  HttpException,
  Inject,
  NotFoundException,
} from '@nestjs/common';
import { R2_CLIENT } from '../../../shared/infra/cloudflare/r2.factory.js';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { ConfigService } from '@nestjs/config';
import {
  Frame,
  NewFrame,
  frames,
  productFrames,
} from '../../../shared/infra/database/schema/frame.schema.js';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { DRIZZLE } from '../../../shared/infra/database/drizzle.factory.js';
import { and, count, desc, eq, inArray, isNotNull, ne, sql } from 'drizzle-orm';
import { FilterFrameDto, PatchFrameDto } from '../../../dto/frame.dto.js';
import { PaginatedResult } from '../../../common/interface/pagination.interface.js';
import { catalogues } from '../../../shared/infra/database/schema/catalogue.schema.js';
import { products } from '../../../shared/infra/database/schema/product.schema.js';
import {
  markFrameSync,
  markProductSync,
} from '../../../shared/infra/database/catalogue-sync.js';

export class FrameRepository {
  constructor(
    @Inject(R2_CLIENT) private readonly r2: S3Client,
    @Inject(DRIZZLE) private readonly db: NodePgDatabase,
    private readonly configService: ConfigService,
  ) {}

  async createFrameDB(data: NewFrame, productIds: string[]) {
    const uniqueProductIds = [...new Set(productIds)];
    try {
      return await this.db.transaction(async (tx) => {
        if (uniqueProductIds.length > 0) {
          const found = await tx
            .select({ id: products.id })
            .from(products)
            .where(
              and(
                inArray(products.id, uniqueProductIds),
                eq(products.tenantId, data.tenantId),
              ),
            );
          if (found.length !== uniqueProductIds.length) {
            throw new NotFoundException('Products not found');
          }
        }
        const [newFrame] = await tx.insert(frames).values(data).returning();
        await tx.insert(productFrames).values(
          uniqueProductIds.map((productId) => ({
            productId,
            frameId: newFrame.id,
          })),
        );
        await this.markFrameSync(tx, data.tenantId);

        return newFrame;
      });
    } catch (e: any) {
      if (e instanceof HttpException) throw e;
      const err = e.cause ?? e;
      if (err.code === '23503') throw new NotFoundException();
      throw e;
    }
  }

  async createFrameObject(
    key: string,
    buffer: Buffer,
    contentType: string,
  ): Promise<{ key: string; etag?: string; url: string }> {
    const command = new PutObjectCommand({
      Bucket: this.configService.get('R2_BUCKET_NAME'),
      Key: key,
      Body: buffer,
      ContentType: contentType,
    });

    const response = await this.r2.send(command);

    return {
      key,
      etag: response.ETag,
      url: `${this.configService.get('R2_PUBLIC_URL').trim()}${key}`,
    };
  }

  async getAllFrame(
    tenantId: string,
    filter: FilterFrameDto,
  ): Promise<PaginatedResult<Frame>> {
    const page = filter.page ?? 1;
    const limit = filter.limit ?? 20;
    const offset = (page - 1) * limit;

    const [items, countRows] = await Promise.all([
      this.db
        .select()
        .from(frames)
        .where(
          and(eq(frames.tenantId, tenantId), ne(frames.frameType, 'CUSTOM')),
        )
        .orderBy(desc(frames.createdAt), desc(frames.id))
        .limit(limit)
        .offset(offset),

      this.db
        .select({ total: count() })
        .from(frames)
        .where(
          and(eq(frames.tenantId, tenantId), ne(frames.frameType, 'CUSTOM')),
        ),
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

  async getAllCustomFrame(
    tenantId: string,
    filter: FilterFrameDto,
  ): Promise<PaginatedResult<Frame>> {
    const page = filter.page ?? 1;
    const limit = filter.limit ?? 20;
    const offset = (page - 1) * limit;
    const [items, countRows] = await Promise.all([
      this.db
        .select()
        .from(frames)
        .where(
          and(
            eq(frames.tenantId, tenantId),
            eq(frames.frameType, 'CUSTOM'),
            isNotNull(frames.validUntil),
            isNotNull(frames.validFrom),
          ),
        )
        .orderBy(desc(frames.createdAt), desc(frames.id))
        .limit(limit)
        .offset(offset),

      this.db
        .select({ total: count() })
        .from(frames)
        .where(
          and(
            eq(frames.tenantId, tenantId),
            eq(frames.frameType, 'CUSTOM'),
            isNotNull(frames.validUntil),
            isNotNull(frames.validFrom),
          ),
        ),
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

  async getFrameById(tenantId: string, id: string) {
    const [row] = await this.db
      .select()
      .from(frames)
      .leftJoin(productFrames, eq(frames.id, productFrames.frameId))
      .where(and(eq(frames.tenantId, tenantId), eq(frames.id, id)));
    return row ?? null;
  }

  async updateFrame(
    tenantId: string,
    id: string,
    data: PatchFrameDto,
    userId: string,
  ) {
    const { productIds, ...framesData } = data;
    const uniqueProductIds = productIds ? [...new Set(productIds)] : undefined;
    const hasFrameChanges = Object.keys(framesData).length > 0;

    return this.db.transaction(async (tx) => {
      if (uniqueProductIds?.length) {
        const validProducts = await tx
          .select({ id: products.id })
          .from(products)
          .where(
            and(
              eq(products.tenantId, tenantId),
              inArray(products.id, uniqueProductIds),
            ),
          );
        if (validProducts.length !== uniqueProductIds.length) {
          throw new BadRequestException(
            'One or more Products were not found or do not belong to this tenant',
          );
        }
      }

      const [updateFrame] = await tx
        .update(frames)
        .set({ ...framesData, updatedBy: userId })
        .where(and(eq(frames.tenantId, tenantId), eq(frames.id, id)))
        .returning();
      if (!updateFrame) throw new NotFoundException('Frame not found');

      if (uniqueProductIds !== undefined) {
        await tx.delete(productFrames).where(eq(productFrames.frameId, id));
        if (uniqueProductIds.length > 0) {
          await tx
            .insert(productFrames)
            .values(
              uniqueProductIds.map((productId) => ({ frameId: id, productId })),
            );
        }
      }

      if (hasFrameChanges || uniqueProductIds !== undefined) {
        await markProductSync(tx, tenantId);
      }
      if (uniqueProductIds !== undefined || framesData.isActive !== undefined) {
        await markFrameSync(tx, tenantId);
      }

      return updateFrame;
    });
  }

  private async markFrameSync(
    db: Pick<NodePgDatabase, 'insert'>,
    tenantId: string,
  ) {
    await db
      .insert(catalogues)
      .values({ tenantId, frameSync: sql`now()`, frameSyncAt: true })
      .onConflictDoUpdate({
        target: catalogues.tenantId,
        set: { frameSync: sql`now()`, frameSyncAt: true },
      });
  }
}
