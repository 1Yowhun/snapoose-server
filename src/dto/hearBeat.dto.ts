import { IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export enum StatusType {
  TAKING_PHOTOS = 'TAKING_PHOTOS',
  EDITING = 'EDITING',
  SCANNING = 'SCANNING',
}

export class CreateActivityDto {
  @IsEnum(StatusType, {
    message: `Activity must be one of the following: ${Object.values(StatusType).join(', ')}`,
  })
  status: StatusType;
}
