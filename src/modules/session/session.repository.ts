import { ConflictException, Inject } from '@nestjs/common';
import { DRIZZLE } from '../../shared/infra/database/drizzle.factory.js';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { payments } from '../../shared/infra/database/schema/payment.schema.js';
import { and, asc, eq, gt, isNull, or, sql } from 'drizzle-orm';
import {
  frames,
  productFrames,
} from '../../shared/infra/database/schema/frame.schema.js';
import { products } from '../../shared/infra/database/schema/product.schema.js';
import { vouchers } from '../../shared/infra/database/schema/voucher.schema.js';
import {
  NewSession,
  sessions,
} from '../../shared/infra/database/schema/session.schema.js';
import { medias } from '../../shared/infra/database/schema/media.schema.js';
import { withinPeriod } from '../../common/utils/withInPeriod.js';
import { STAGE_ORDER, SessionStage } from '../../dto/session.dto.js';

export type CreateSessionInput = Omit<
  NewSession,
  | 'id'
  | 'tenantId'
  | 'boothId'
  | 'consentPublish'
  | 'expiresAt'
  | 'createdAt'
  | 'frameId'
>;
export class SessionRepository {
  constructor(@Inject(DRIZZLE) private readonly db: NodePgDatabase) {}

  async findByIdempotencyKey(
    tenantId: string,
    idempotencyKey: string,
    boothId: string,
  ) {
    const [data] = await this.db
      .select()
      .from(sessions)
      .where(
        and(eq(sessions.tenantId, tenantId), eq(sessions.boothId, boothId)),
      )
      .limit(1);

    return data ?? null;
  }

  async findByPayment(tenantId: string, boothId: string, paymentId: string) {
    const [data] = await this.db
      .select()
      .from(sessions)
      .where(
        and(
          eq(sessions.paymentId, paymentId),
          eq(sessions.tenantId, tenantId),
          eq(sessions.boothId, boothId),
        ),
      )
      .limit(1);

    return data ?? null;
  }

  async getPayment(id: string, boothId: string, tenantId: string) {
    const [data] = await this.db
      .select({
        paymentId: payments.id,
        productId: payments.productId,
        voucherId: payments.voucherId,
        productNameSnapshot: products.name,
        productPriceSnapshot: payments.totalAmount,
        productDiscountSnapshot: payments.discountAmount,
        status: payments.paymentStatus,
        midtransOrderId: payments.midtransOrderId,
      })
      .from(payments)
      .innerJoin(products, eq(products.id, payments.productId))
      .where(
        and(
          eq(payments.id, id),
          eq(payments.boothId, boothId),
          eq(payments.tenantId, tenantId),
        ),
      )
      .limit(1);
    return data ?? null;
  }

  async getFrameForProduct(
    frameId: string,
    productId: string,
    tenantId: string,
  ) {
    const [data] = await this.db
      .select({ slots: frames.slots })
      .from(frames)
      .innerJoin(
        productFrames,
        and(
          eq(productFrames.frameId, frames.id),
          eq(productFrames.productId, productId),
        ),
      )
      .where(
        and(
          eq(frames.id, frameId),
          eq(frames.tenantId, tenantId),
          eq(frames.isActive, true),
          withinPeriod(frames.validFrom, frames.validUntil),
        ),
      )
      .limit(1);
    return data ?? null;
  }

  async createSession(
    tenantId: string,
    boothId: string,
    consentPublish: boolean,
    data: CreateSessionInput,
    frameId: string,
  ) {
    const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
    const expiresAt = consentPublish
      ? null
      : new Date(Date.now() + SEVEN_DAYS_MS);
    const [created] = await this.db
      .insert(sessions)
      .values({
        ...data,
        frameId,
        tenantId,
        boothId,
        consentPublish,
        expiresAt,
      })
      .returning();

    return created;
  }

  async getSessionById(id: string, tenantId: string, boothId: string) {
    const [data] = await this.db
      .select({
        id: sessions.id,
        status: sessions.status,
        consentPublish: sessions.consentPublish,
        captureCount: frames.captureCount,
      })
      .from(sessions)
      .innerJoin(frames, eq(frames.id, sessions.frameId))
      .where(
        and(
          eq(sessions.id, id),
          eq(sessions.tenantId, tenantId),
          eq(sessions.boothId, boothId),
        ),
      );

    return data ?? null;
  }

  async setDownloadToken(
    id: string,
    tenantId: string,
    boothId: string,
    tokenHash: string,
  ) {
    const [row] = await this.db
      .update(sessions)
      .set({ downloadTokenHash: tokenHash })
      .where(
        and(
          eq(sessions.id, id),
          eq(sessions.tenantId, tenantId),
          eq(sessions.boothId, boothId),
          eq(sessions.status, 'IN_PROGRESS'),
        ),
      )
      .returning({ id: sessions.id });
    return !!row;
  }

  async finishSession(
    id: string,
    tenantId: string,
    boothId: string,
    items: {
      kind: string;
      key: string;
      contentType: string;
      sizeBytes: number;
      position: number;
    }[],
  ) {
    return await this.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(sessions)
        .set({
          status: 'COMPLETED',
          completedAt: new Date(),
        })
        .where(
          and(
            eq(sessions.id, id),
            eq(sessions.tenantId, tenantId),
            eq(sessions.boothId, boothId),
            eq(sessions.status, 'IN_PROGRESS'),
          ),
        )
        .returning({ id: sessions.id });

      if (!updated) throw new ConflictException('Session already finished');

      await tx.insert(medias).values(
        items.map((item) => ({
          sessionId: updated.id,
          kind: item.kind,
          r2Key: item.key,
          contentType: item.contentType,
          sizeBytes: item.sizeBytes,
          position: item.position,
        })),
      );
    });
  }

  // Dipakai endpoint publik: token valid, sesi selesai, dan belum kedaluwarsa.
  async findFinishedByTokenHash(tokenHash: string) {
    const [data] = await this.db
      .select({ id: sessions.id, expiresAt: sessions.expiresAt })
      .from(sessions)
      .where(
        and(
          eq(sessions.downloadTokenHash, tokenHash),
          eq(sessions.status, 'COMPLETED'),
          or(isNull(sessions.expiresAt), gt(sessions.expiresAt, new Date())),
        ),
      )
      .limit(1);

    return data ?? null;
  }

  async listMedia(sessionId: string) {
    return await this.db
      .select()
      .from(medias)
      .where(eq(medias.sessionId, sessionId))
      .orderBy(asc(medias.position));
  }

  // Wajib memfilter sessionId supaya token sesi A tidak bisa mengambil media sesi B.
  async findMedia(mediaId: string, sessionId: string) {
    const [data] = await this.db
      .select()
      .from(medias)
      .where(and(eq(medias.id, mediaId), eq(medias.sessionId, sessionId)))
      .limit(1);

    return data ?? null;
  }

  async updateStage(
    id: string,
    tenantId: string,
    boothId: string,
    stage: SessionStage,
  ) {
    const isScanning = stage === SessionStage.SCANNING;
    const now = new Date();
    const [updated] = await this.db
      .update(sessions)
      .set({
        stage,
        lastHeartbeatAt: now,
        ...(isScanning && {
          completedAt: now,
        }),
      })
      .where(
        and(
          eq(sessions.id, id),
          eq(sessions.tenantId, tenantId),
          eq(sessions.boothId, boothId),
          eq(sessions.status, 'IN_PROGRESS'),
          sql`CASE ${sessions.stage}
          WHEN 'TAKING_PHOTOS' THEN 1
          WHEN 'EDITING' THEN 2
          WHEN 'SCANNING' THEN 3
        END <= ${STAGE_ORDER[stage]}::int`,
        ),
      )
      .returning();

    return updated ?? null;
  }
}
