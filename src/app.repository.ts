import { Inject, NotFoundException } from '@nestjs/common';
import { DRIZZLE } from './shared/infra/database/drizzle.factory.js';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { and, eq, inArray, ne, notInArray } from 'drizzle-orm';
import {
  productFrames,
  frames,
  Frame,
} from './shared/infra/database/schema/frame.schema.js';
import {
  products,
  productBooths,
} from './shared/infra/database/schema/product.schema.js';
import {
  vouchers,
  voucherBooths,
} from './shared/infra/database/schema/voucher.schema.js';
import { booths } from './shared/infra/database/schema/booth.schema.js';
import { catalogues } from './shared/infra/database/schema/catalogue.schema.js';
import { DbOrTx } from './shared/infra/database/types.js';

export class AppRepository {
  constructor(@Inject(DRIZZLE) private readonly db: NodePgDatabase) {}

  async findInstallableBooths(
    tenantId: string,
    boothId: string,
    locationId?: string,
  ) {
    const [data] = await this.db
      .select({ id: booths.id })
      .from(booths)
      .where(
        and(
          eq(booths.id, boothId),
          eq(booths.tenantId, tenantId),
          eq(booths.isActive, true),
          locationId ? eq(booths.locationId, locationId) : undefined,
        ),
      )
      .limit(1);

    return data ?? null;
  }

  async bindDevice(
    tenantId: string,
    serialNumber: string,
    boothId: string,
    tokenId: string,
    userId: string,
  ) {
    await this.db.transaction(async (tx) => {
      // Lepas mesin ini dari booth lama (jika pindah booth)
      await tx
        .update(booths)
        .set({ serialNumber: null, deviceTokenId: null, updatedBy: userId })
        .where(
          and(eq(booths.serialNumber, serialNumber), ne(booths.id, boothId)),
        );

      await tx
        .update(booths)
        .set({ serialNumber, deviceTokenId: tokenId, updatedBy: userId })
        .where(and(eq(booths.tenantId, tenantId), eq(booths.id, boothId)));
    });
  }

  async isDeviceTokenActive(
    tenantId: string,
    serialNumber: string,
    tokenId: string,
  ) {
    const [data] = await this.db
      .select({ id: booths.id })
      .from(booths)
      .where(
        and(
          eq(booths.tenantId, tenantId),
          eq(booths.serialNumber, serialNumber),
          eq(booths.deviceTokenId, tokenId),
          eq(booths.isActive, true),
        ),
      )
      .limit(1);

    return !!data;
  }

  async checkSyncFrameCatalogue(tenantId: string, boothId: string) {
    return await this.db.transaction(async (tx) => {
      // 1. Matikan flag secara atomik. Kalau tidak ada baris yang berubah, berarti tidak ada sinyal sync
      const [claimed] = await tx
        .update(catalogues)
        .set({ frameSyncAt: false })
        .where(
          and(
            eq(catalogues.tenantId, tenantId),
            eq(catalogues.frameSyncAt, true),
          ),
        )
        .returning({ id: catalogues.tenantId });

      if (!claimed) return null;

      return await tx
        .select()
        .from(frames)
        .where(
          and(
            eq(frames.tenantId, tenantId),
            eq(frames.isActive, true),
            inArray(frames.id, this.frameIdsForBooth(tx, tenantId, boothId)),
          ),
        );
    });
  }

  async getDataByBooth(tenantId: string, boothId: string) {
    const [availableProducts, frameRows] = await Promise.all([
      this.db
        .select({
          product: products,
        })
        .from(products)
        .innerJoin(
          productBooths,
          and(
            eq(productBooths.productId, products.id),
            eq(productBooths.boothId, boothId),
          ),
        )
        .where(
          and(eq(products.tenantId, tenantId), eq(products.isActive, true)),
        ),

      this.db
        .select({ productId: productFrames.productId, frame: frames })
        .from(productFrames)
        .innerJoin(frames, eq(frames.id, productFrames.frameId))
        .innerJoin(
          productBooths,
          and(
            eq(productBooths.productId, productFrames.productId),
            eq(productBooths.boothId, boothId),
          ),
        )
        .where(and(eq(frames.tenantId, tenantId), eq(frames.isActive, true))),
    ]);

    const framesByProduct = new Map<string, Frame[]>();
    for (const { productId, frame } of frameRows) {
      const list = framesByProduct.get(productId) ?? [];
      list.push(frame);
      framesByProduct.set(productId, list);
    }
    return {
      products: availableProducts.map(({ product }) => ({
        ...product,
        frames: framesByProduct.get(product.id) ?? [],
      })),
    };
  }

  private frameIdsForBooth(db: DbOrTx, tenantId: string, boothId: string) {
    return db
      .select({ frameId: productFrames.frameId })
      .from(productFrames)
      .innerJoin(products, eq(products.id, productFrames.productId))
      .innerJoin(productBooths, eq(productBooths.productId, products.id))
      .where(
        and(
          eq(productBooths.boothId, boothId),
          eq(products.tenantId, tenantId),
          eq(products.isActive, true),
        ),
      );
  }
}
