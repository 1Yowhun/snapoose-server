import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import {
  CreateCustomFrameDto,
  CreateFrameDto,
  FilterFrameDto,
  PatchCustomFrameDto,
  PatchFrameDto,
} from '../../../dto/frame.dto.js';
import { FrameRepository } from './frame.repository.js';
import { RequestUser } from '../../../entity/requestUser.entity.js';
import { AppLogger } from '../../../common/logger.service.js';
import sharp from 'sharp';
import { NewFrame } from '../../../shared/infra/database/schema/frame.schema.js';
import { StorageService } from '../../../shared/infra/cloudflare/storage.service.js';
import { extname } from 'path';

@Injectable()
export class FrameService {
  constructor(
    private readonly frameRepository: FrameRepository,
    private readonly logger: AppLogger,
    private readonly storage: StorageService,
  ) {}

  private async readImageSize(buffer: Buffer) {
    const metadata = await sharp(buffer)
      .metadata()
      .catch(() => {
        throw new BadRequestException('Invalid image file');
      });

    const { width, height } = metadata;

    if (!width || !height) {
      throw new BadRequestException(
        'Image width and height could not be determined',
      );
    }

    return { width, height };
  }

  async postNormalFrame(
    file: Express.Multer.File,
    data: CreateFrameDto,
    userId: string,
    tenantId: string,
  ) {
    const id = randomUUID();
    const { productIds, slots, ...frameDetails } = data;
    const ext = extname(file.originalname).toLowerCase() || '.png';
    const { width, height } = await this.readImageSize(file.buffer);
    if (!width || !height || width <= 0 || height <= 0) {
      throw new BadRequestException('Invalid image dimensions');
    }

    // validasi slot terhadap frame, jikalau x + width melebihi width maka error
    // dan kalau engga error maka akan disimpan value tersebut di maxRight dengan pakai juga
    // Math.max untuk sebagai checkpoint terhadap batas yang mendekati dengan width dan height frame
    this.validateSlotsBounds(slots, width, height);

    const key = `tenants/${tenantId}/frames/${id}${ext}`;
    await this.storage.upload(key, file.buffer, file.mimetype);
    const payload: NewFrame = {
      ...frameDetails,
      slots,
      id,
      tenantId,
      canvasHeight: height,
      canvasWidth: width,
      overlayUrl: key,
      createdBy: userId,
      updatedBy: userId,
    };

    try {
      const frame = await this.frameRepository.createFrameDB(
        payload,
        productIds,
      );
      this.logger.log(
        `Frame created: frameId=${frame.id} tenantId=${tenantId} userId=${userId}`,
        FrameService.name,
      );
      return frame;
    } catch (error) {
      await this.storage.delete(key).catch((err) => {
        this.logger.error(
          `Cleanup failed for frame key=${key}`,
          String(err),
          FrameService.name,
        );
      });
      throw error;
    }
  }

  async postCustomFrame(
    file: Express.Multer.File,
    data: CreateCustomFrameDto,
    user: RequestUser,
  ) {
    const id = randomUUID();
    const { productIds, slots, ...frameDetails } = data;
    const ext = extname(file.originalname).toLowerCase() || '.png';
    const { width, height } = await this.readImageSize(file.buffer);
    if (!width || !height || width <= 0 || height <= 0) {
      throw new BadRequestException('Invalid image dimensions');
    }

    this.validateSlotsBounds(slots, width, height);

    const key = `tenants/${user.tenantId}/frames/${id}${ext}`;
    await this.storage.upload(key, file.buffer, file.mimetype);

    const payload = {
      ...frameDetails,
      slots,
      tenantId: user.tenantId,
      overlayUrl: key,
      frameType: 'CUSTOM',
      canvasHeight: height,
      canvasWidth: width,
      validFrom: data.validFrom ? new Date(data.validFrom) : null,
      validUntil: data.validUntil ? new Date(data.validUntil) : null,
      createdBy: user.sub,
      updatedBy: user.sub,
    };

    try {
      const frame = await this.frameRepository.createFrameDB(
        payload,
        productIds,
      );
      this.logger.log(
        `Frame created: frameId=${frame.id} tenantId=${user.tenantId} userId=${user.sub}`,
        FrameService.name,
      );
      return frame;
    } catch (error) {
      await this.storage.delete(key).catch((err) => {
        this.logger.error(
          `Cleanup failed for frame key=${key}`,
          String(err),
          FrameService.name,
        );
      });
      throw error;
    }
  }

  async getFrame(tenantId: string, userId: string, filter: FilterFrameDto) {
    const getAllPhoto = await this.frameRepository.getAllFrame(
      tenantId,
      filter,
    );
    this.logger.debug(
      `Frames retrieved: tenantId=${tenantId} userId=${userId} count=${getAllPhoto.items.length}`,
      FrameService.name,
    );
    return getAllPhoto;
  }

  async getCustomFrame(
    tenantId: string,
    userId: string,
    filter: FilterFrameDto,
  ) {
    const getAllPhoto = await this.frameRepository.getAllCustomFrame(
      tenantId,
      filter,
    );
    this.logger.debug(
      `Custom frames retrieved: tenantId=${tenantId} userId=${userId} count=${getAllPhoto.items.length}`,
      FrameService.name,
    );
    return getAllPhoto;
  }

  async updateData(
    tenantId: string,
    id: string,
    data: PatchFrameDto | PatchCustomFrameDto,
    userId: string,
    expectedFrameType: 'BASIC' | 'CUSTOM',
  ) {
    const existing = await this.frameRepository.getFrameById(tenantId, id);
    if (!existing) throw new NotFoundException('Frame not found');

    // frame biasa = apa pun selain CUSTOM (STANDARD, BASIC, dll.)
    const isCustom = existing.frameType === 'CUSTOM';
    if (isCustom !== (expectedFrameType === 'CUSTOM')) {
      throw new BadRequestException(
        isCustom ? 'This is a custom frame' : 'This is not a custom frame',
      );
    }

    if (data.slots) {
      this.validateSlotsBounds(
        data.slots,
        existing.canvasWidth,
        existing.canvasHeight,
      );
    }

    // kalau hanya satu tanggal dikirim, bandingkan dengan yang tersimpan
    const { validFrom, validUntil } = data as Partial<PatchCustomFrameDto>;
    if (validFrom || validUntil) {
      const from = validFrom ? new Date(validFrom) : existing.validFrom;
      const until = validUntil
        ? new Date(validUntil)
        : existing.validUntil;
      if (from && until && until < from) {
        throw new BadRequestException(
          'Valid until must be on or after valid from',
        );
      }
    }

    const frame = await this.frameRepository.updateFrame(
      tenantId,
      id,
      data,
      userId,
    );
    this.logger.log(
      `Frame updated: frameId=${id} tenantId=${tenantId} userId=${userId}`,
      FrameService.name,
    );
    return frame;
  }

  private validateSlotsBounds(
    slots: Array<{ x: number; y: number; width: number; height: number }>,
    frameWidth: number,
    frameHeight: number,
    expectedCount?: number,
  ): void {
    const MAX_SLOTS = 10;
    if (slots.length > MAX_SLOTS) {
      throw new BadRequestException(
        `Maximum ${MAX_SLOTS} slots allowed per frame`,
      );
    }
    if (expectedCount !== undefined && slots.length !== expectedCount) {
      throw new BadRequestException(
        `Slots must contain exactly ${expectedCount} items`,
      );
    }
    slots.reduce(
      (acc, slot) => {
        if (slot.x < 0 || slot.y < 0) {
          throw new BadRequestException('Slot coordinates cannot be negative');
        }

        const rightEdge = slot.x + slot.width;
        const bottomEdge = slot.y + slot.height;

        if (rightEdge > frameWidth || bottomEdge > frameHeight) {
          throw new BadRequestException('Slot exceeds frame boundaries');
        }

        return {
          maxRight: Math.max(acc.maxRight, rightEdge),
          maxBottom: Math.max(acc.maxBottom, bottomEdge),
        };
      },
      { maxRight: 0, maxBottom: 0 },
    );
  }
}
