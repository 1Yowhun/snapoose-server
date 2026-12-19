import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MidtransClient } from '../../shared/infra/midtrans/midtrans.client.js';
import { AppLogger } from '../../common/logger.service.js';
import { SessionRepository } from './session.repository.js';
import { RequestDevice } from '../../entity/requestUser.entity.js';
import { isUUID } from 'class-validator';
import type {
  SessionDto,
  SessionFiles,
  SessionStage,
  UploadItem,
} from '../../dto/session.dto.js';
import { createHash, randomBytes } from 'node:crypto';
import { StorageService } from '../../shared/infra/cloudflare/storage.service.js';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class SessionService {
  constructor(
    private readonly midtrans: MidtransClient,
    private readonly logger: AppLogger,
    private readonly sessionRepository: SessionRepository,
    private readonly storage: StorageService,
    private readonly config: ConfigService,
  ) {}

  async createSession(dto: SessionDto, id: string, device: RequestDevice) {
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

  async updateSession(id: string, device: RequestDevice, files: SessionFiles) {
    const { tenantId, boothId } = device;
    const dataSession = await this.sessionRepository.getSessionById(
      id,
      tenantId,
      boothId,
    );

    if (!dataSession) throw new NotFoundException('Session not found');
    if (dataSession.status !== 'IN_PROGRESS')
      throw new ConflictException(`Session already ${dataSession.status}`);

    const prefix = dataSession.consentPublish ? 'public' : 'private';

    const items = this.buildItems(prefix, id, files, tenantId);

    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');

    try {
      await Promise.all(
        items.map((i) =>
          this.storage.upload(i.key, i.file.buffer, i.file.mimetype),
        ),
      );
      await this.sessionRepository.finishSession(
        id,
        tenantId,
        boothId,
        tokenHash,
        items,
      );
    } catch (e) {
      if (!(e instanceof ConflictException)) {
        await this.storage
          .deleteMany(items.map((i) => i.key))
          .catch((err) =>
            this.logger.error(
              `Cleanup failed for session ${id}`,
              String(err),
              SessionService.name,
            ),
          );
      }
      throw e;
    }

    const base = this.config.getOrThrow<string>('DOWNLOAD_PAGE_URL');
    return { url: `${base}s/${token}` };
  }

  private buildItems(
    prefix: string,
    sessionId: string,
    files: SessionFiles,
    tenantId: string,
  ) {
    const base = `${prefix}/tenants/${tenantId}/${sessionId}`;
    const items: UploadItem[] = [];
  
    // TODO: restore validation jika file wajib sudah dipastikan selalu terkirim
    const framed = files?.framed?.[0];
    if (framed) {
      items.push({
        kind: 'FRAMED',
        key: `${base}/framed.${this.ext(framed)}`,
        file: framed,
        position: items.length + 1,
      });
    }
  
    (files?.photos ?? []).forEach((file, index) => {
      items.push({
        kind: 'PHOTO',
        key: `${base}/photo-${index + 1}.${this.ext(file)}`,
        file,
        position: items.length + 1,
      });
    });
  
    const gif = files?.gif?.[0];
    if (gif) {
      items.push({
        kind: 'GIF',
        key: `${base}/gif-combine.${this.ext(gif)}`,
        file: gif,
        position: items.length + 1,
      });
    }
  
    const livePhoto = files?.livePhoto?.[0];
    if (livePhoto) {
      items.push({
        kind: 'LIVE_VIDEO',
        key: `${base}/live-photo.${this.ext(livePhoto)}`,
        file: livePhoto,
        position: items.length + 1,
      });
    }
  
    return items;
  }
  

  private ext(file: Express.Multer.File) {
    const map: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'video/mp4': 'mp4',
      'image/gif': 'gif',
    };
    return map[file.mimetype];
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
