import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { VoucherService } from './voucher.service.js';
import { CurrentUser } from '../../../common/decorators/currentUser.decorator.js';
import {
  RequestDevice,
  RequestUser,
} from '../../../entity/requestUser.entity.js';
import {
  CreateVoucherDto,
  UpdateVoucherDto,
  VoucherFilterDto,
  validateVouhcerDto,
} from '../../../dto/voucher.dto.js';
import { ResponseMessage } from '../../../common/decorators/metadata.decorator.js';
import { SetActiveDto } from '../../../dto/setActive.dto.js';
import { DeviceOnly } from '../../../common/decorators/device.decorator.js';

@Controller('voucher')
export class VoucherController {
  constructor(private readonly voucherService: VoucherService) {}

  @Post()
  @ResponseMessage('Voucher created successfully')
  @Header('content-type', 'application/json')
  async createVoucher(
    @Body() dto: CreateVoucherDto,
    @CurrentUser()
    user: RequestUser,
  ) {
    const { newVoucher, csvBuffer } = await this.voucherService.postVoucher(
      user.tenantId,
      dto,
      user.sub,
    );
    if (csvBuffer) {
      return new StreamableFile(csvBuffer, {
        type: 'text/csv; charset=utf-8',
        disposition: `attachment; filename="vouchers-${dto.voucherCode.toUpperCase()}.csv"`,
      });
    }
    return newVoucher;
  }

  @ResponseMessage('Voucher updated successfully')
  @Patch(':id')
  async updateVoucher(
    @CurrentUser() user: RequestUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateVoucherDto,
  ) {
    return await this.voucherService.patchVoucherData(
      user.tenantId,
      id,
      dto,
      user.sub,
    );
  }

  @Get()
  @ResponseMessage('Vouchers retrieved successfully')
  async getVoucherList(
    @CurrentUser()
    user: RequestUser,
    @Query() filter: VoucherFilterDto,
  ) {
    return await this.voucherService.getVoucherList(user.tenantId, filter);
  }

  @DeviceOnly()
  @Post('validate')
  @ResponseMessage('Voucher is valid')
  async validateVouhcer(
    @Body() dto: validateVouhcerDto,
    @CurrentUser() user: RequestDevice,
  ) {
    return await this.voucherService.voucherValidation(user, dto);
  }
}
