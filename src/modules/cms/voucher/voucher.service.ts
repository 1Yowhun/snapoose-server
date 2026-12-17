import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AppLogger } from '../../../common/logger.service.js';
import { VoucherRepository } from './voucher.repository.js';
import {
  CreateVoucherDto,
  UpdateVoucherDto,
  VoucherFilterDto,
  validateVouhcerDto,
} from '../../../dto/voucher.dto.js';
import { RequestDevice } from '../../../entity/requestUser.entity.js';
import { randomBytes, randomInt } from 'crypto';
import { VoucherChildrenPoint } from '../../../shared/infra/database/schema/voucher.schema.js';
import { setWibTime } from '../../../common/utils/wibDate.js';

@Injectable()
export class VoucherService {
  constructor(
    private readonly voucherRepository: VoucherRepository,
    private readonly logger: AppLogger,
  ) {}

  async postVoucher(tenantId: string, data: CreateVoucherDto, userId: string) {
    const { boothIds, mode, ...voucherDetails } = data;
    if (mode === 'BULK') {
      if (!/^[A-Za-z]{1,44}$/.test(data.voucherCode))
        throw new BadRequestException(
          'Voucher prefix for bulk mode must be 1-44 alphabetic characters',
        );
      if (data.quota > 10000)
        throw new BadRequestException('Bulk quota must not exceed 10000');
    }

    const voucherChildren: VoucherChildrenPoint[] | null =
      mode === 'BULK'
        ? this.generateRandomCode(
            6,
            voucherDetails.quota,
            voucherDetails.voucherCode,
          ).map((code) => ({
            voucherCode: String(code),
            quota: 1,
          }))
        : null;
    const newVoucherData = {
      ...voucherDetails,
      mode,
      tenantId: tenantId,
      validFrom: new Date(data.validFrom),
      validUntil: new Date(data.validUntil),
      createdBy: userId,
      updatedBy: userId,
      voucherChildren,
    };
    const voucher = await this.voucherRepository.createVoucher(
      { ...newVoucherData },
      boothIds,
    );
    this.logger.log(
      `Voucher created:  tenantId=${tenantId} userId=${userId}`,
      VoucherService.name,
    );
    return voucher;
  }

  async getVoucherList(tenantId: string, filter: VoucherFilterDto) {
    if (
      filter.remainingMin !== undefined &&
      filter.remainingMax !== undefined &&
      filter.remainingMin > filter.remainingMax
    ) {
      throw new BadRequestException(
        'Minimum remaining quota must not exceed maximum remaining quota',
      );
    }

    const vouchers = await this.voucherRepository.getVoucher(tenantId, filter);
    this.logger.debug(
      `Vouchers retrieved: tenantId=${tenantId} count=${vouchers.items.length}`,
      VoucherService.name,
    );
    return vouchers;
  }

  async patchVoucherData(
    tenantId: string,
    id: string,
    dto: UpdateVoucherDto,
    userId: string,
  ) {
    const voucher = await this.voucherRepository.getVoucherById(tenantId, id);
    if (!voucher) throw new NotFoundException('Voucher not found');
  
    if (dto.quota !== undefined) {
      // Kode BULK sudah dibuat saat create; mengubah angka quota tidak menambah/mengurangi kode
      if (voucher.mode === 'BULK')
        throw new BadRequestException('Quota of a bulk voucher cannot be changed');
      if (dto.quota < voucher.usedCount)
        throw new BadRequestException(
          `Quota must not be less than used count (${voucher.usedCount})`,
        );
    }
  
    let validUntil: Date | undefined;
    if (dto.validUntil !== undefined) {
      validUntil = setWibTime(new Date(dto.validUntil)); 
      if (voucher.validFrom && validUntil < voucher.validFrom)
        throw new BadRequestException('Valid until must be on or after valid from');
    }
  
    const updated = await this.voucherRepository.updateVoucher(
      tenantId,
      id,
      { ...dto, validUntil },
      userId,
    );
    this.logger.log(
      `Voucher updated: voucherId=${id} tenantId=${tenantId} userId=${userId}`,
      VoucherService.name,
    );
    return updated;
  }

  async voucherValidation(data: RequestDevice, dto: validateVouhcerDto) {
    const { tenantId, boothId } = data;
    const { voucherCode } = dto;
    const voucher = await this.voucherRepository.getVoucherByCode(
      tenantId,
      boothId,
      voucherCode,
    );

    if (!voucher)
      throw new NotFoundException(
        'Voucher is not available, expired, or out of quota',
      );

    return voucher;
  }

  private generateRandomCode(length: number, quota: number, prefix: string) {
    const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    const charsetLen = charset.length;

    const maxCombinations = Math.pow(charsetLen, length);
    if (quota > maxCombinations) {
      throw new Error(
        `Maksimal kombinasi untuk panjang ${length} adalah ${maxCombinations}`,
      );
    }

    const codes = new Set();
    while (codes.size < quota) {
      const bytes = randomBytes(length);
      let code = prefix;
      for (let i = 0; i < length; i++) {
        code += charset[randomInt(charsetLen)];
      }
      codes.add(code);
    }

    return Array.from(codes);
  }
}
