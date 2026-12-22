import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsNotEmpty, IsUUID } from 'class-validator';

export class SessionDto {
  @Transform(({ value }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean({ message: 'Consentpublish must be a boolean (true or false)' })
  consentPublish: boolean;

  @IsUUID('4', { message: 'Frame ID must be a valid UUID v4' })
  @IsNotEmpty({ message: 'Frame ID is required' })
  frameId: string;
}

export enum SessionStage {
  TAKING_PHOTOS = 'TAKING_PHOTOS',
  EDITING = 'EDITING',
  SCANNING = 'SCANNING',
}

export const STAGE_ORDER: Record<SessionStage, number> = {
  [SessionStage.TAKING_PHOTOS]: 1,
  [SessionStage.EDITING]: 2,
  [SessionStage.SCANNING]: 3,
};

export class UpdateHeartbeatDto {
  @IsEnum(SessionStage, {
    message: `Invalid stage. Allowed values: ${Object.values(SessionStage).join(', ')}`,
  })
  stage: SessionStage;
}
