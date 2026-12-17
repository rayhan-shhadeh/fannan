import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, Length, Matches, MaxLength, Min } from 'class-validator';

export const ORDER_ID = /^ord_[A-Za-z0-9_-]{22}$/;
export const PAYMENT_ID = /^pay_[A-Za-z0-9_-]{22}$/;
export const SHIPPING_ZONES = ['west_bank', 'jerusalem', 'lands_48'] as const;
export type ShippingZone = typeof SHIPPING_ZONES[number];

export class ShippingInput {
  @ApiProperty({ enum: SHIPPING_ZONES }) @IsIn(SHIPPING_ZONES) zone!: ShippingZone;
  @ApiProperty() @IsString() @Length(1, 255) recipientName!: string;
  @ApiProperty() @IsString() @Matches(/^\+?[0-9 ()-]{7,32}$/) phone!: string;
  @ApiProperty() @IsString() @Length(1, 120) city!: string;
  @ApiProperty() @IsString() @Length(1, 255) addressLine1!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) addressLine2?: string;
}

export class CheckoutInput extends ShippingInput {}

export class OrderPageInput {
  @ApiPropertyOptional({ default: 20, maximum: 100 }) @IsOptional() @IsInt() @Min(1) limit = 20;
}

export class PaymentCollectInput {
  @ApiProperty() @IsString() @Length(1, 500) evidence!: string;
}

export class ShipmentEventInput {
  @ApiProperty({ enum: ['in_transit', 'delivered', 'exception', 'cancelled'] })
  @IsIn(['in_transit', 'delivered', 'exception', 'cancelled']) status!: 'in_transit' | 'delivered' | 'exception' | 'cancelled';
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) trackingNumber?: string;
}
