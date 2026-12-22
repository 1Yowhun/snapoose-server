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
} from '@nestjs/common';
import { SessionService } from './session.service.js';
import { DeviceOnly } from '../../common/decorators/device.decorator.js';
import { ResponseMessage } from '../../common/decorators/metadata.decorator.js';
import { RequestDevice } from '../../entity/requestUser.entity.js';
import { CurrentUser } from '../../common/decorators/currentUser.decorator.js';
import { SessionDto, UpdateHeartbeatDto } from '../../dto/session.dto.js';
import { Public } from '../../common/decorators/public.decorator.js';

@Controller('session')
export class SessionController {
  constructor(private readonly sessionService: SessionService) {}

  @DeviceOnly()
  @Post(':id')
  @ResponseMessage('Session Photo has been processed')
  @Header('content-type', 'application/json')
  async session(
    @Body() dto: SessionDto,
    @CurrentUser() device: RequestDevice,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return await this.sessionService.createSession(dto, id, device);
  }

  @DeviceOnly()
  @Patch(':id/complete')
  @ResponseMessage('Session Photo has completed')
  async completeSession(
    @CurrentUser() device: RequestDevice,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    await this.sessionService.completeSession(id, device);
  }

  @DeviceOnly()
  @Patch(':id/heartbeat')
  @Header('content-type', 'application/json')
  async heartBeat(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateHeartbeatDto,
    @CurrentUser() device: RequestDevice,
  ) {
    await this.sessionService.updateHeartbeat(id, dto.stage, device);
  }
}
