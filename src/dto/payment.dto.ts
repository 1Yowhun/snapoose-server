import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';

export class PaymentDto {
  @IsUUID('4', { message: 'Product ID must be a valid UUID v4' })
  @IsNotEmpty({ message: 'Product ID is required' })
  productId: string;

  @IsUUID('4', { message: 'Frame ID must be a valid UUID v4' })
  @IsNotEmpty({ message: 'Frame ID is required' })
  frameId: string;

  @IsOptional()
  @IsString({ message: 'Voucher code must be a string' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Length(3, 50, { message: 'Voucher code must be between 3 and 50 characters' })
  @Matches(/^[A-Z0-9_-]+$/, {
    message: 'Voucher code can only contain uppercase letters, numbers, underscores, and hyphens',
  })
  voucherCode?: string;

  @IsUUID('4', { message: 'Booth ID must be a valid UUID v4' })
  @IsOptional()
  boothId?: string;
}
