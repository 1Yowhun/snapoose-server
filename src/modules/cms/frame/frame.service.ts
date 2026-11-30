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
    const { boothIds, ...frameDetails } = data;
    const ext = extname(file.originalname).toLowerCase() || '.png';
    const size = await this.readImageSize(file.buffer);
    if (!size?.width || !size?.height) {
      throw new BadRequestException('Invalid image dimensions');
    }
    const key = `tenants/${tenantId}/frames/${id}${ext}`;
    await this.storage.upload(key, file.buffer, file.mimetype);
    const payload: NewFrame = {
      ...frameDetails,
      id,
      tenantId,
      canvasHeight: size.height,
      canvasWidth: size.width,
      overlayUrl: key,
      createdBy: userId,
      updatedBy: userId,
    };

    try {
      const frame = await this.frameRepository.createFrameDB(payload, boothIds);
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
    const { boothIds, ...frameDetails } = data;
    const ext = extname(file.originalname).toLowerCase() || '.png';
    const size = await this.readImageSize(file.buffer);
    if (!size?.width || !size?.height) {
      throw new BadRequestException('Invalid image dimensions');
    }
    const key = `tenants/${user.tenantId}/frames/${id}${ext}`;
    await this.storage.upload(key, file.buffer, file.mimetype);

    const payload = {
      ...frameDetails,
      tenantId: user.tenantId,
      overlayUrl: key,
      frameType: 'CUSTOM',
      canvasHeight: size.height,
      canvasWidth: size.width,
      validFrom: data.validFrom ? new Date(data.validFrom) : null,
      validUntil: data.validUntil ? new Date(data.validUntil) : null,
      createdBy: user.sub,
      updatedBy: user.sub,
    };

    try {
      const frame = await this.frameRepository.createFrameDB(payload, boothIds);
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

  async patchVoucherActive(
    tenantId: string,
    id: string,
    isActive: boolean,
    userId: string,
  ) {
    const voucher = await this.frameRepository.getFrameById(tenantId, id);
    if (!voucher) throw new NotFoundException('Voucher not found');

    const voucherUpdate = await this.frameRepository.updateActive(
      tenantId,
      id,
      isActive,
      userId,
    );
    this.logger.log(
      `Frame status updated: voucherId=${id} tenantId=${tenantId} userId=${userId} isActive=${isActive}`,
      FrameService.name,
    );
    return voucherUpdate;
  }
}
