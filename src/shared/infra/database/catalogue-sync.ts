import { sql } from 'drizzle-orm';
import { catalogues } from './schema/catalogue.schema.js';
import { DbOrTx } from './types.js';

export async function markFrameSync(db: DbOrTx, tenantId: string) {
  await db
    .insert(catalogues)
    .values({ tenantId, frameSync: sql`now()`, frameSyncAt: true })
    .onConflictDoUpdate({
      target: catalogues.tenantId,
      set: { frameSync: sql`now()`, frameSyncAt: true },
    });
}

export async function markProductSync(db: DbOrTx, tenantId: string) {
  await db
    .insert(catalogues)
    .values({ tenantId, productSync: sql`now()` })
    .onConflictDoUpdate({
      target: catalogues.tenantId,
      set: { productSync: sql`now()` },
    });
}
