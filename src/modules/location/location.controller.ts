import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  CreateLocationDto,
  FilterLocationDto,
  PatchLocationDto,
} from '../../dto/location.dto.js';
import { CurrentUser } from '../../common/decorators/currentUser.decorator.js';
import { RequestUser } from '../../entity/requestUser.entity.js';
import { LocationService } from './location.service.js';
import { ResponseMessage } from '../../common/decorators/metadata.decorator.js';
import { SetActiveDto } from '../../dto/setActive.dto.js';

@Controller('location')
export class LocationController {
  constructor(private readonly locationService: LocationService) {}

  @Post()
  @ResponseMessage('Location created successfully')
  @Header('content-type', 'application/json')
  async createLocation(
    @Body() dto: CreateLocationDto,
    @CurrentUser()
    user: RequestUser,
  ) {
    await this.locationService.createLocation(dto, user);
  }

  @Get()
  @ResponseMessage('Locations retrieved successfully')
  @Header('content-type', 'application/json')
  async getDataLocation(
    @CurrentUser()
    user: RequestUser,
    @Query() filter: FilterLocationDto,
  ) {
    return await this.locationService.getLocationList(user.tenantId, filter);
  }

  @ResponseMessage('Location status updated successfully')
  @Patch(':id')
  async setActive(
    @CurrentUser() user: RequestUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: PatchLocationDto,
  ) {
    return await this.locationService.updateLocationData(
      user.tenantId,
      id,
      dto,
      user.sub,
    );
  }

  @Get('/dropdown')
  @ResponseMessage('Location options retrieved successfully')
  async getLocationDataDropdown(
    @CurrentUser()
    user: RequestUser,
  ) {
    return await this.locationService.getNameId(user.tenantId);
  }
}
