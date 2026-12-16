import {
  Body,
  Controller,
  Header,
  Post,
  Headers,
  Get,
  HttpCode,
  HttpStatus,
  Req,
  Param,
  ParseUUIDPipe,
} from '@nestjs/common';
import { PaymentService } from './payment.service.js';
import { ResponseMessage } from '../../common/decorators/metadata.decorator.js';
import { PaymentDto } from '../../dto/payment.dto.js';
import { DeviceOnly } from '../../common/decorators/device.decorator.js';
import { CurrentUser } from '../../common/decorators/currentUser.decorator.js';
import { RequestDevice } from '../../entity/requestUser.entity.js';
import { Public } from '../../common/decorators/public.decorator.js';
import type { MidtransNotification } from '../../shared/infra/midtrans/midtrans.client.js';
import type { Request } from 'express';

@Controller('payment')
export class PaymentController {
  constructor(private readonly paymentService: PaymentService) {}

  @DeviceOnly()
  @Post()
  @ResponseMessage('Payment request processed')
  @Header('content-type', 'application/json')
  async payment(
    @Headers('idempotency-key') idempotencyKey: string,
    @Body() dto: PaymentDto,
    @CurrentUser() device: RequestDevice,
  ) {
    return await this.paymentService.createPayment(device, idempotencyKey, dto);
  }

  @DeviceOnly()
  @Get(':id/status')
  @ResponseMessage('Payment status retrieved successfully')
  @Header('content-type', 'application/json')
  async paymentGetStatus(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() device: RequestDevice,
  ) {
    return await this.paymentService.getStatusMidtrans(
      id,
      device
    );
  }

  @Public()
  @Post('webhook')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Webhook successfully')
  async getWebhook(
    @Body() notification: MidtransNotification,
  ) {
    await this.paymentService.handleNotification(notification);
    return { received: true };
  }

  @DeviceOnly()
  @Get(':id/status')
  @ResponseMessage('Test get status')
  @Header('content-type', 'application/json')
  async Test(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() device: RequestDevice,
  ) {
    return await this.paymentService.getStatusMidtrans(
      id,
      device
    );
  }
}
