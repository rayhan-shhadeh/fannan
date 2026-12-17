import {
  Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req, Res, UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth, ApiCreatedResponse, ApiHeader, ApiOkResponse, ApiProperty, ApiTags,
} from '@nestjs/swagger';
import { IsInt, IsString, Matches, Max, Min } from 'class-validator';
import type { Response } from 'express';
import { actor, commandKey, etag, expectedVersion } from '../artist/onboarding.js';
import { PRODUCT_ID } from '../catalog/catalog.dto.js';
import { IdentityAccessGuard, IdentityRate, type IdentityRequest } from '../identity/access.guard.js';
import { CartService } from './cart.service.js';

class QuantityInput {
  @ApiProperty({ type: Number, minimum: 1, maximum: 1_000_000 })
  @IsInt() @Min(1) @Max(1_000_000)
  quantity!: number;
}

class AddCartItemInput extends QuantityInput {
  @ApiProperty({ type: String, pattern: PRODUCT_ID.source })
  @IsString() @Matches(PRODUCT_ID)
  productId!: string;
}

class CartItemParam {
  @ApiProperty({ type: String })
  @IsString() @Matches(/^cti_[A-Za-z0-9_-]{22}$/)
  itemId!: string;
}

class Money {
  @ApiProperty({ type: Number, description: 'Integer minor-unit amount; 100 minor units equal ₪1.00' }) amountMinor!: number;
  @ApiProperty({ enum: ['ILS'] }) currency!: 'ILS';
}

class CartItemResponse {
  @ApiProperty({ type: String }) itemId!: string;
  @ApiProperty({ type: String }) productId!: string;
  @ApiProperty({ type: Number }) quantity!: number;
  @ApiProperty({ type: Money }) unitPrice!: Money;
}

class CartResponse {
  @ApiProperty({ type: String }) id!: string;
  @ApiProperty({ type: [CartItemResponse] }) items!: CartItemResponse[];
  @ApiProperty({ type: Money }) subtotal!: Money;
  @ApiProperty({ type: Money }) discounts!: Money;
  @ApiProperty({ type: Money }) total!: Money;
  @ApiProperty({ enum: ['ILS'] }) currency!: 'ILS';
  @ApiProperty({ type: Number }) version!: number;
}

class CartWarning {
  @ApiProperty({ type: String }) itemId!: string;
  @ApiProperty({ enum: ['PRODUCT_UNAVAILABLE', 'INSUFFICIENT_STOCK', 'PRICE_CHANGED'] }) code!: string;
}

class CartValidationResponse {
  @ApiProperty({ type: CartResponse }) cart!: CartResponse;
  @ApiProperty({ type: [CartWarning] }) warnings!: CartWarning[];
}

const versionHeader = () => ApiHeader({ name: 'If-Match', required: true, example: '"1"' });
const keyHeader = () => ApiHeader({ name: 'Idempotency-Key', required: true });

@ApiTags('cart')
@ApiBearerAuth()
@UseGuards(IdentityAccessGuard)
@Controller('cart')
export class CartController {
  constructor(private readonly carts: CartService) {}

  @Get()
  @IdentityRate('cart_read')
  @ApiOkResponse({ type: CartResponse })
  async get(@Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    const { cart } = await this.carts.validate(actor(req, res, true).publicId);
    etag(res, cart);
    return cart;
  }

  @Post('validate')
  @HttpCode(200)
  @IdentityRate('cart_read')
  @ApiOkResponse({ type: CartValidationResponse })
  async validate(@Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    const result = await this.carts.validate(actor(req, res, true).publicId);
    etag(res, result.cart);
    return result;
  }

  @Post('items')
  @IdentityRate('cart_write')
  @versionHeader()
  @keyHeader()
  @ApiCreatedResponse({ type: CartResponse })
  add(@Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response, @Body() body: AddCartItemInput) {
    return this.change(req, res, { action: 'add', productId: body.productId, quantity: body.quantity });
  }

  @Patch('items/:itemId')
  @IdentityRate('cart_write')
  @versionHeader()
  @keyHeader()
  @ApiOkResponse({ type: CartResponse })
  update(@Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response,
    @Param() { itemId }: CartItemParam, @Body() body: QuantityInput) {
    return this.change(req, res, { action: 'update', itemId, quantity: body.quantity });
  }

  @Delete('items/:itemId')
  @IdentityRate('cart_write')
  @versionHeader()
  @keyHeader()
  @ApiOkResponse({ type: CartResponse })
  remove(@Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response, @Param() { itemId }: CartItemParam) {
    return this.change(req, res, { action: 'remove', itemId });
  }

  @Delete()
  @IdentityRate('cart_write')
  @versionHeader()
  @keyHeader()
  @ApiOkResponse({ type: CartResponse })
  clear(@Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    return this.change(req, res, { action: 'clear' });
  }

  private async change(req: IdentityRequest, res: Response, action: Parameters<CartService['change']>[3]) {
    const cart = await this.carts.change(actor(req, res, true).publicId, commandKey(req), expectedVersion(req), action);
    etag(res, cart);
    return cart;
  }
}
