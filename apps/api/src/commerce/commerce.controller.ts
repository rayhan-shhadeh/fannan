import { BadRequestException, Body, Controller, Get, HttpCode, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { actor, commandKey, etag } from './commerce.shared.js';
import { CheckoutInput, ORDER_ID, PAYMENT_ID, PaymentCollectInput, ShipmentEventInput, ShippingInput } from './commerce.dto.js';
import { IdentityAccessGuard, IdentityRate, RequirePermissions, type IdentityRequest } from '../identity/access.guard.js';
import { CommerceService } from './commerce.service.js';
import { expectedVersion } from '../artist/onboarding.js';

@ApiTags('checkout', 'orders', 'payments')
@ApiBearerAuth()
@UseGuards(IdentityAccessGuard)
@Controller()
export class CommerceController {
  constructor(private readonly commerce: CommerceService) {}

  @Post('checkout/quote')
  @HttpCode(200)
  @IdentityRate('commerce_read')
  @ApiOkResponse()
  quote(@Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response, @Body() body: ShippingInput) {
    return this.commerce.quote(actor(req, res, true), body);
  }

  @Post('checkout')
  @IdentityRate('commerce_write')
  @ApiCreatedResponse()
  async checkout(@Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response, @Body() body: CheckoutInput) {
    const result = await this.commerce.checkout(actor(req, res, true), commandKey(req), body);
    etag(res, result);
    return result;
  }

  @Get('orders')
  @IdentityRate('commerce_read')
  @ApiOkResponse()
  list(@Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    return this.commerce.list(actor(req, res, true));
  }

  @Get('orders/:id')
  @IdentityRate('commerce_read')
  @ApiOkResponse()
  get(@Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response, @Param('id') id: string) {
    if (!ORDER_ID.test(id)) throw new BadRequestException('Invalid order id');
    return this.commerce.get(actor(req, res, true), id);
  }

  @Post('orders/:id/cancel')
  @HttpCode(200)
  @IdentityRate('commerce_write')
  @ApiOkResponse()
  async cancel(@Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response, @Param('id') id: string) {
    if (!ORDER_ID.test(id)) throw new BadRequestException('Invalid order id');
    const result = await this.commerce.cancel(actor(req, res, true), id, commandKey(req), expectedVersion(req));
    etag(res, result);
    return result;
  }

  @Get('payments/:id')
  @IdentityRate('commerce_read')
  @ApiOkResponse()
  payment(@Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response, @Param('id') id: string) {
    if (!PAYMENT_ID.test(id)) throw new BadRequestException('Invalid payment id');
    return this.commerce.payment(actor(req, res, true), id);
  }

  @Post('payments/:id/collect')
  @HttpCode(200)
  @IdentityRate('commerce_staff')
  @RequirePermissions('payments.collect')
  @ApiOkResponse()
  collect(@Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response, @Param('id') id: string, @Body() body: PaymentCollectInput) {
    if (!PAYMENT_ID.test(id)) throw new BadRequestException('Invalid payment id');
    return this.commerce.collect(actor(req, res), id, body.evidence);
  }

  @Get('shipping/methods')
  @IdentityRate('commerce_read')
  @ApiOkResponse()
  methods() { return this.commerce.shippingMethods(); }

  @Post('shipping/quotes')
  @HttpCode(200)
  @IdentityRate('commerce_read')
  @ApiOkResponse()
  quoteShipping(@Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response, @Body() body: ShippingInput) {
    return this.commerce.quote(actor(req, res, true), body);
  }

  @Post('shipments/:id/events')
  @HttpCode(200)
  @IdentityRate('commerce_staff')
  @RequirePermissions('shipping.events')
  @ApiOkResponse()
  event(@Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response, @Param('id') id: string, @Body() body: ShipmentEventInput) {
    return this.commerce.shipmentEvent(actor(req, res), id, commandKey(req), body);
  }
}
