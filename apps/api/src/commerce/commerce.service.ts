import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { ApiProblem } from '../http/api-error.js';
import { lock, publicId, type Actor } from '../artist/onboarding.js';
import type { CheckoutInput, ShippingInput, ShippingZone, ShipmentEventInput } from './commerce.dto.js';

const rates: Record<ShippingZone, Prisma.Decimal> = {
  west_bank: new Prisma.Decimal(25), jerusalem: new Prisma.Decimal(50), lands_48: new Prisma.Decimal(70),
};
const orderInclude = { items: true, payment: true, shipment: true } as const;
type OrderRecord = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

function fingerprint(value: object) { return createHash('sha256').update(JSON.stringify(value)).digest('hex'); }
function money(value: Prisma.Decimal) { return { amountMinor: value.mul(100).toNumber(), currency: 'ILS' }; }
function clean(value: string) { return value.trim(); }

function view(order: OrderRecord) {
  return {
    id: order.publicId, status: order.status, currency: 'ILS',
    totals: { subtotal: money(order.subtotal), shipping: money(order.shippingAmount), total: money(order.totalAmount) },
    shipping: { zone: order.shippingZone, recipientName: order.recipientName, phone: order.phone,
      city: order.city, addressLine1: order.addressLine1, ...(order.addressLine2 ? { addressLine2: order.addressLine2 } : {}) },
    items: order.items.map((item) => ({ id: item.id, productId: item.artworkId, title: item.titleSnapshot,
      quantity: item.quantity, unitPrice: money(item.unitPrice), total: money(item.totalPrice) })),
    payment: order.payment ? { id: order.payment.publicId, status: order.payment.status, method: order.payment.method } : null,
    shipment: order.shipment ? { id: order.shipment.publicId, status: order.shipment.status, zone: order.shipment.zone } : null,
    version: order.version, createdAt: order.createdAt.toISOString(),
  };
}

@Injectable()
export class CommerceService {
  constructor(private readonly db: PrismaService) {}

  async quote(actor: Actor, input: ShippingInput) {
    const user = await this.db.user.findUnique({ where: { publicId: actor.publicId }, select: { id: true, cart: { include: { items: { include: { artwork: { include: { inventory: true, artistProfile: true } } } } } } } });
    if (!user?.cart?.items.length) throw new ApiProblem(422, 'CART_EMPTY', 'Cart has no purchasable items');
    const details = this.validateLines(user.cart.items);
    const shipping = rates[input.zone];
    return { currency: 'ILS', subtotal: money(details.subtotal), shipping: money(shipping), total: money(details.subtotal.plus(shipping)), zone: input.zone, expiresInSeconds: 1800 };
  }

  shippingMethods() {
    return { currency: 'ILS', international: false, methods: Object.entries(rates).map(([zone, cost]) => ({ zone, amountMinor: money(cost), expiresInSeconds: 1800 })) };
  }

  async checkout(actor: Actor, key: string, input: CheckoutInput) {
    return this.db.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { publicId: actor.publicId }, select: { id: true, cart: { include: { items: { include: { artwork: { include: { inventory: true, artistProfile: true } } } } } } } });
      if (!user) throw new NotFoundException();
      await lock(tx, 'checkout:' + user.id);
      const replayKey = fingerprint({ key });
      const existing = await tx.orderCommandReplay.findUnique({ where: { actorId_operation_keyDigest: { actorId: user.id, operation: 'checkout', keyDigest: replayKey } } });
      const requestFingerprint = fingerprint(input);
      if (existing) {
        if (existing.fingerprint !== requestFingerprint) throw new ApiProblem(409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency key cannot be reused for this request');
        return existing.response as { version: number };
      }
      if (!user.cart?.items.length) throw new ApiProblem(422, 'CART_EMPTY', 'Cart has no purchasable items');
      const details = this.validateLines(user.cart.items);
      const shipping = rates[input.zone];
      const total = details.subtotal.plus(shipping);
      if (total.greaterThan(999)) throw new ApiProblem(422, 'COD_LIMIT_EXCEEDED', 'Order exceeds the COD limit');
      for (const line of user.cart.items) {
        await lock(tx, 'artwork-inventory:' + line.artworkId);
        const changed = await tx.inventory.updateMany({ where: { artworkId: line.artworkId, quantityAvailable: { gte: line.quantity } }, data: { quantityAvailable: { decrement: line.quantity } } });
        if (changed.count !== 1) throw new ApiProblem(409, 'INSUFFICIENT_STOCK', 'Quantity is no longer available');
      }
      const order = await tx.order.create({ data: {
        publicId: publicId('ord'), buyerId: user.id, artistProfileId: details.artistProfileId, subtotal: details.subtotal,
        shippingAmount: shipping, totalAmount: total, shippingZone: input.zone, recipientName: clean(input.recipientName), phone: clean(input.phone), city: clean(input.city), addressLine1: clean(input.addressLine1), addressLine2: input.addressLine2 ? clean(input.addressLine2) : null,
        items: { create: user.cart.items.map((line) => ({ artworkId: line.artworkId, artistProfileId: line.artwork.artistProfileId, titleSnapshot: line.artwork.title, quantity: line.quantity, unitPrice: line.artwork.basePrice!, totalPrice: line.artwork.basePrice!.mul(line.quantity) })) },
        payment: { create: { publicId: publicId('pay'), amount: total, currency: 'ILS', status: 'pending_collection', method: 'cash_on_delivery' } },
        shipment: { create: { publicId: publicId('shp'), zone: input.zone, cost: shipping, status: 'pending' } },
      }, include: orderInclude });
      await tx.cartItem.deleteMany({ where: { cartId: user.cart.id } });
      await tx.cart.update({ where: { id: user.cart.id }, data: { version: { increment: 1 } } });
      const response = view(order);
      await tx.orderCommandReplay.create({ data: { actorId: user.id, operation: 'checkout', keyDigest: replayKey, fingerprint: requestFingerprint, response } });
      return response;
    });
  }

  async list(actor: Actor) {
    const user = await this.db.user.findUniqueOrThrow({ where: { publicId: actor.publicId }, select: { id: true } });
    const rows = await this.db.order.findMany({ where: { buyerId: user.id }, include: orderInclude, orderBy: [{ createdAt: 'desc' }, { publicId: 'desc' }], take: 100 });
    return { data: rows.map(view), pagination: { hasMore: false, nextCursor: null } };
  }

  async cancel(actor: Actor, id: string, key: string, version: number) {
    return this.db.$transaction(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { publicId: actor.publicId }, select: { id: true } });
      await lock(tx, 'order-cancel:' + id);
      const row = await tx.order.findFirst({ where: { publicId: id, buyerId: user.id }, include: orderInclude });
      if (!row) throw new NotFoundException();
      const keyDigest = fingerprint({ key });
      const requestFingerprint = fingerprint({ id, version });
      const existing = await tx.orderCommandReplay.findUnique({ where: { actorId_operation_keyDigest: { actorId: user.id, operation: 'order-cancel', keyDigest } } });
      if (existing) {
        if (existing.fingerprint !== requestFingerprint) throw new ApiProblem(409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency key cannot be reused for this request');
        return existing.response as { version: number };
      }
      if (row.version !== version) throw new ApiProblem(409, 'VERSION_CONFLICT', 'Resource version does not match');
      if (row.status !== 'pending_collection' || row.shipment?.status !== 'pending') throw new ApiProblem(409, 'ORDER_STATE_CONFLICT', 'Order cannot be cancelled at this stage');
      for (const item of row.items) {
        await tx.inventory.update({ where: { artworkId: item.artworkId }, data: { quantityAvailable: { increment: item.quantity } } });
      }
      const updated = await tx.order.update({ where: { id: row.id }, data: { status: 'cancelled', version: { increment: 1 }, cancelledAt: new Date(), shipment: { update: { status: 'cancelled' } } }, include: orderInclude });
      const response = view(updated);
      await tx.orderCommandReplay.create({ data: { actorId: user.id, operation: 'order-cancel', keyDigest, fingerprint: requestFingerprint, response } });
      return response;
    });
  }

  async get(actor: Actor, id: string) {
    const user = await this.db.user.findUniqueOrThrow({ where: { publicId: actor.publicId }, select: { id: true } });
    const row = await this.db.order.findFirst({ where: { publicId: id, buyerId: user.id }, include: orderInclude });
    if (!row) throw new NotFoundException();
    return view(row);
  }

  async payment(actor: Actor, id: string) {
    const user = await this.db.user.findUniqueOrThrow({ where: { publicId: actor.publicId }, select: { id: true } });
    const payment = await this.db.payment.findFirst({ where: { publicId: id, order: { buyerId: user.id } }, include: { order: true } });
    if (!payment) throw new NotFoundException();
    return { id: payment.publicId, orderId: payment.order.publicId, status: payment.status, method: payment.method, amount: money(payment.amount), version: payment.version };
  }

  async collect(actor: Actor, id: string, evidence: string) {
    const reviewer = await this.db.user.findUniqueOrThrow({ where: { publicId: actor.publicId }, select: { id: true } });
    return this.db.$transaction(async (tx) => {
      await lock(tx, 'payment:' + id);
      const payment = await tx.payment.findFirst({ where: { publicId: id }, include: { order: true } });
      if (!payment) throw new NotFoundException();
      if (payment.status === 'collected') return { id: payment.publicId, status: payment.status };
      if (!evidence.trim()) throw new ApiProblem(422, 'COLLECTION_EVIDENCE_REQUIRED', 'Collection evidence is required');
      const permission = await tx.userPermission.findFirst({ where: { userId: reviewer.id, permission: 'payments.collect' } });
      const admin = await tx.userCapability.findFirst({ where: { userId: reviewer.id, capability: 'admin' } });
      if (!permission || !admin) throw new ForbiddenException();
      const updated = await tx.payment.update({ where: { id: payment.id }, data: { status: 'collected', collectedAt: new Date(), version: { increment: 1 } } });
      return { id: updated.publicId, status: updated.status };
    });
  }

  async shipmentEvent(actor: Actor, id: string, key: string, input: ShipmentEventInput) {
    const user = await this.db.user.findUniqueOrThrow({ where: { publicId: actor.publicId }, select: { id: true } });
    return this.db.$transaction(async (tx) => {
      await lock(tx, 'shipment-event:' + id);
      const shipment = await tx.shipment.findUnique({ where: { publicId: id }, include: { order: true } });
      if (!shipment) throw new NotFoundException();
      const eventKey = id + ':' + key;
      const previous = await tx.shipmentEvent.findUnique({ where: { eventKey } });
      if (previous) return { id: shipment.publicId, status: previous.status, trackingNumber: previous.trackingNumber };
      const allowed: Record<string, string[]> = {
        in_transit: ['pending', 'created', 'in_transit'], delivered: ['pending', 'created', 'in_transit'],
        exception: ['pending', 'created', 'in_transit'], cancelled: ['pending', 'created'],
      };
      if (!allowed[input.status]?.includes(shipment.status)) throw new ApiProblem(409, 'SHIPMENT_STATE_CONFLICT', 'Shipment transition is not allowed');
      const status = input.status;
      const updated = await tx.shipment.update({ where: { id: shipment.id }, data: { status, trackingNumber: input.trackingNumber?.trim() ?? shipment.trackingNumber } });
      await tx.shipmentEvent.create({ data: { shipmentId: shipment.id, eventKey, status, trackingNumber: updated.trackingNumber, actorId: user.id } });
      if (status === 'delivered') await tx.order.update({ where: { id: shipment.orderId }, data: { status: 'delivered', version: { increment: 1 } } });
      else if (status === 'in_transit') await tx.order.updateMany({ where: { id: shipment.orderId, status: 'pending_collection' }, data: { status: 'fulfilling', version: { increment: 1 } } });
      return { id: updated.publicId, status: updated.status, trackingNumber: updated.trackingNumber };
    });
  }

  private validateLines(lines: Array<{ quantity: number; artwork: { status: string; type: string; currency: string; basePrice: Prisma.Decimal | null; artistProfileId: string; inventory: { quantityAvailable: number } | null; title: string } }>) {
    const artist = lines[0]?.artwork.artistProfileId;
    if (!artist || lines.some((line) => line.artwork.artistProfileId !== artist)) throw new ApiProblem(422, 'MULTI_ARTIST_CART', 'Checkout supports one artist per order');
    if (lines.some((line) => line.artwork.status !== 'published' || line.artwork.type !== 'physical' || line.artwork.currency !== 'ILS' || !line.artwork.basePrice || !line.artwork.inventory || line.quantity > line.artwork.inventory.quantityAvailable)) throw new ApiProblem(409, 'CART_REQUIRES_UPDATE', 'Cart is no longer purchasable');
    const subtotal = lines.reduce((sum, line) => sum.plus(line.artwork.basePrice!.mul(line.quantity)), new Prisma.Decimal(0));
    return { subtotal, artistProfileId: artist };
  }
}
