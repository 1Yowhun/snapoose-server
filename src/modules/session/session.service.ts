import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MidtransClient } from '../../shared/infra/midtrans/midtrans.client.js';
import { SessionRepository } from './session.repository.js';
import { RequestDevice } from '../../entity/requestUser.entity.js';
import { isUUID } from 'class-validator';
import type { SessionDto, SessionStage } from '../../dto/session.dto.js';
import { createHash, randomBytes } from 'node:crypto';
import { StorageService } from '../../shared/infra/cloudflare/storage.service.js';
import { ConfigService } from '@nestjs/config';

const UPLOAD_URL_TTL = 60 * 60; // detik

const UPLOAD_FILES = {
  FRAMED: { contentType: 'image/jpeg', ext: 'jpg' },
  PHOTO: { contentType: 'image/jpeg', ext: 'jpg' },
  GIF: { contentType: 'image/gif', ext: 'gif' },
  LIVE_VIDEO: { contentType: 'video/mp4', ext: 'mp4' },
} as const;

type UploadKind = keyof typeof UPLOAD_FILES;

@Injectable()
export class SessionService {
  constructor(
    private readonly midtrans: MidtransClient,
    private readonly sessionRepository: SessionRepository,
    private readonly storage: StorageService,
    private readonly config: ConfigService,
  ) {}

  async createSession(dto: SessionDto, id: string, device: RequestDevice) {
    const { tenantId, boothId } = device;
    const { downloadTokenHash, ...session } = await this.findOrCreateSession(
      dto,
      id,
      device,
    );
    // Replay session yang sudah selesai: perilaku lama, tanpa URL upload
    if (session.status !== 'IN_PROGRESS') return session;

    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const saved = await this.sessionRepository.setDownloadToken(
      session.id,
      tenantId,
      boothId,
      tokenHash,
    );
    if (!saved) throw new ConflictException('Session already finished');

    const { captureCount } = (await this.sessionRepository.getSessionById(
      session.id,
      tenantId,
      boothId,
    ))!;
    const prefix = session.consentPublish ? 'public' : 'private';
    const uploads = await Promise.all(
      this.planUploads(prefix, tenantId, session.id, captureCount).map(
        async (u) => ({
          kind: u.kind,
          position: u.position,
          contentType: u.contentType,
          url: await this.storage.putPresignedUrl(
            u.key,
            u.contentType,
            UPLOAD_URL_TTL,
          ),
        }),
      ),
    );

    const base = this.config.getOrThrow<string>('DOWNLOAD_PAGE_URL');
    return {
      ...session,
      downloadUrl: `${base}s/${token}`,
      uploadExpiresAt: new Date(Date.now() + UPLOAD_URL_TTL * 1000),
      uploads,
    };
  }

  private async findOrCreateSession(
    dto: SessionDto,
    id: string,
    device: RequestDevice,
  ) {
    const { tenantId, boothId } = device;
    const byPayment = await this.sessionRepository.findByPayment(
      tenantId,
      boothId,
      id,
    );
    if (byPayment) return byPayment;
    const getPayment = await this.sessionRepository.getPayment(
      id,
      device.boothId,
      device.tenantId,
    );
    if (!getPayment) throw new NotFoundException('Payment not found');
    if (getPayment.status !== 'PAID')
      throw new ConflictException('Payment is not paid');
    const isFreeOrder = Number(getPayment.productPriceSnapshot) === 0;
    if (!isFreeOrder) {
      const midtransStatus = await this.midtrans.getStatus(
        getPayment.midtransOrderId,
      );
      const validMidtransStatuses = ['settlement', 'capture'];

      if (
        !midtransStatus.transaction_status ||
        !validMidtransStatuses.includes(midtransStatus.transaction_status)
      ) {
        throw new ConflictException('Payment was not settled in Midtrans');
      }
    }

    const frame = await this.sessionRepository.getFrameForProduct(
      dto.frameId,
      getPayment.productId,
      tenantId,
    );
    if (!frame)
      throw new NotFoundException('Frame not available for this product');
    const { status, midtransOrderId, ...sessionData } = getPayment;

    try {
      return await this.sessionRepository.createSession(
        tenantId,
        boothId,
        dto.consentPublish,
        { ...sessionData, layoutMappingJson: frame.slots },
        dto.frameId,
      );
    } catch (e: any) {
      if ((e.cause ?? e).code === '23505') {
        const winner = await this.sessionRepository.findByPayment(
          tenantId,
          boothId,
          id,
        );
        if (winner) return winner;
      }
      throw e;
    }
  }

  async completeSession(id: string, device: RequestDevice) {
    const { tenantId, boothId } = device;
    const session = await this.sessionRepository.getSessionById(
      id,
      tenantId,
      boothId,
    );
    if (!session) throw new NotFoundException('Session not found');
    if (session.status !== 'IN_PROGRESS')
      throw new ConflictException(`Session already ${session.status}`);

    const prefix = session.consentPublish ? 'public' : 'private';
    const items = await Promise.all(
      this.planUploads(prefix, tenantId, id, session.captureCount).map(
        async (u) => ({ ...u, head: await this.storage.head(u.key) }),
      ),
    );

    // size 0 dianggap tidak ada: constraint media_size_positive akan menolak dengan 500
    const missing = items
      .filter((i) => !i.head?.size)
      .map((i) => i.key.split('/').pop());
    if (missing.length)
      throw new BadRequestException(
        `Missing uploaded files: ${missing.join(', ')}`,
      );

    await this.sessionRepository.finishSession(
      id,
      tenantId,
      boothId,
      items.map((i) => ({
        kind: i.kind,
        key: i.key,
        contentType: i.contentType,
        sizeBytes: i.head!.size,
        position: i.position,
      })),
    );
  }

  private planUploads(
    prefix: string,
    tenantId: string,
    sessionId: string,
    captureCount: number,
  ) {
    const base = `${prefix}/tenants/${tenantId}/${sessionId}`;
    const files: [UploadKind, string][] = [
      ['FRAMED', 'framed'],
      ...Array.from(
        { length: captureCount },
        (_, i): [UploadKind, string] => ['PHOTO', `photo-${i + 1}`],
      ),
      ['GIF', 'gif-combine'],
      ['LIVE_VIDEO', 'live-photo'],
    ];
    return files.map(([kind, name], i) => ({
      kind,
      position: i + 1,
      contentType: UPLOAD_FILES[kind].contentType,
      key: `${base}/${name}.${UPLOAD_FILES[kind].ext}`,
    }));
  }

  async updateHeartbeat(
    id: string,
    stage: SessionStage,
    device: RequestDevice,
  ) {
    const { tenantId, boothId } = device;

    const updated = await this.sessionRepository.updateStage(
      id,
      tenantId,
      boothId,
      stage,
    );

    if (!updated) {
      const dataSession = await this.sessionRepository.getSessionById(
        id,
        tenantId,
        boothId,
      );

      if (!dataSession) throw new NotFoundException('Session not found');
      if (dataSession.status !== 'IN_PROGRESS') {
        throw new ConflictException(`Session already ${dataSession.status}`);
      }

      return dataSession;
    }

    return updated;
  }
}
