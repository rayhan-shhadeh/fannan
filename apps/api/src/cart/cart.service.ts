import { Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { lock, versionConflict } from '../artist/onboarding.js';
import { eligibleArtwork } from '../catalog/catalog.shared.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma, type Cart } from '../generated/prisma/client.js';
import { ApiProblem } from '../http/api-error.js';

const purchasable = {
  ...eligibleArtwork, type: 'physical', currency: 'ILS', basePrice: { gt: 0 },
} as const satisfies Prisma.ArtworkWhereInput;

const priceAndStock = {
  id: true, publicId: true, basePrice: true, supplyType: true,
  inventory: { select: { quantityAvailable: true } },
} as const satisfies Prisma.ArtworkSelect;

type Listing = Prisma.ArtworkGetPayload<{ select: typeof priceAndStock }>;
type Change = { action: 'add'; productId: string; quantity: number } |
  { action: 'update'; itemId: string; quantity: number } |
  { action: 'remove'; itemId: string } | { action: 'clear' };
type Warning = 'PRODUCT_UNAVAILABLE' | 'INSUFFICIENT_STOCK' | 'PRICE_CHANGED';

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function minorUnits(value: Prisma.Decimal): number {
  const amountMinor = value.mul(100).toNumber();
  if (!Number.isSafeInteger(amountMinor)) {
    throw new ApiProblem(422, 'INVALID_CART_TOTAL', 'Cart total exceeds the supported amount');
  }
  return amountMinor;
}

function money(value: Prisma.Decimal) {
  return { amountMinor: minorUnits(value), currency: 'ILS' };
}

function cartId(userId: string): string {
  return 'crt_' + createHash('sha256').update(userId).digest().subarray(0, 16).toString('base64url');
}

function stockWarning(listing: Listing, quantity: number): Warning | undefined {
  if (quantity > (listing.inventory?.quantityAvailable ?? 0)) return 'INSUFFICIENT_STOCK';
  return undefined;
}

@Injectable()
export class CartService {
  constructor(private readonly db: PrismaService) {}

  private async readCart(tx: Prisma.TransactionClient, userId: string, cart: Cart | null) {
    const lines = cart ? await tx.cartItem.findMany({
      where: { cartId: cart.id }, orderBy: [{ createdAt: 'asc' }, { publicId: 'asc' }],
      include: { artwork: { select: { publicId: true } } },
    }) : [];
    const listings = lines.length ? await tx.artwork.findMany({
      where: { ...purchasable, id: { in: lines.map((line) => line.artworkId) } }, select: priceAndStock,
    }) : [];
    const byId = new Map(listings.map((listing) => [listing.id, listing]));
    const warnings: { itemId: string; code: Warning }[] = [];
    let subtotal = new Prisma.Decimal(0);
    const items = lines.map((line) => {
      const listing = byId.get(line.artworkId);
      const price = listing?.basePrice ?? line.unitPriceSnapshot;
      const warning = listing ? stockWarning(listing, line.quantity) : 'PRODUCT_UNAVAILABLE';
      if (warning) warnings.push({ itemId: line.publicId, code: warning });
      else subtotal = subtotal.plus(price.mul(line.quantity));
      if (listing && !price.equals(line.unitPriceSnapshot)) {
        warnings.push({ itemId: line.publicId, code: 'PRICE_CHANGED' });
      }
      return { itemId: line.publicId, productId: line.artwork.publicId, quantity: line.quantity, unitPrice: money(price) };
    });
    const representation = {
      id: cartId(userId), items, subtotal: money(subtotal), discounts: money(new Prisma.Decimal(0)),
      total: money(subtotal), currency: 'ILS', version: cart?.version ?? 1,
    };
    return { cart: representation, warnings };
  }

  async validate(publicUserId: string) {
    return this.db.$transaction(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { publicId: publicUserId }, select: { id: true, cart: true } });
      return this.readCart(tx, user.id, user.cart);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  async change(publicUserId: string, key: string, version: number, change: Change) {
    return this.db.$transaction(async (tx) => {
      await lock(tx, 'cart:' + publicUserId);
      const user = await tx.user.findUniqueOrThrow({ where: { publicId: publicUserId }, select: { id: true, cart: true } });
      const cart = user.cart ?? await tx.cart.create({ data: { userId: user.id } });
      const keyDigest = digest(key);
      const fingerprint = digest(JSON.stringify({ version, ...change }));
      const command = { cartId: cart.id, operation: change.action, keyDigest };
      const existing = await tx.cartCommandReplay.findUnique({ where: { cartId_operation_keyDigest: command } });
      if (existing) {
        if (existing.fingerprint !== fingerprint) {
          throw new ApiProblem(409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency key cannot be reused for this request');
        }
        return existing.response as Awaited<ReturnType<CartService['readCart']>>['cart'];
      }
      if (version !== cart.version) versionConflict();
      await this.applyChange(tx, cart.id, change);
      const updated = await tx.cart.update({ where: { id: cart.id }, data: { version: { increment: 1 } } });
      const { cart: result } = await this.readCart(tx, user.id, updated);
      await tx.cartCommandReplay.create({ data: { ...command, fingerprint, response: result } });
      return result;
    });
  }

  private async applyChange(tx: Prisma.TransactionClient, cartId: string, change: Change) {
    if (change.action === 'clear') {
      await tx.cartItem.deleteMany({ where: { cartId } });
      return;
    }
    const item = change.action === 'add' ? null : await tx.cartItem.findFirst({
      where: { cartId, publicId: change.itemId },
    });
    if (change.action === 'remove') {
      if (!item) throw new NotFoundException();
      await tx.cartItem.delete({ where: { id: item.id } });
      return;
    }
    if (change.action === 'update' && !item) throw new NotFoundException();
    const listing = await tx.artwork.findFirst({
      where: {
        ...purchasable,
        ...(change.action === 'add' ? { publicId: change.productId } : { id: item?.artworkId }),
      },
      select: priceAndStock,
    });
    if (!listing?.basePrice) throw new NotFoundException();
    const existing = change.action === 'add'
      ? await tx.cartItem.findUnique({ where: { cartId_artworkId: { cartId, artworkId: listing.id } } })
      : item;
    const quantity = change.quantity + (change.action === 'add' ? existing?.quantity ?? 0 : 0);
    if (listing.supplyType === 'unique' && quantity !== 1) {
      throw new ApiProblem(422, 'INVALID_QUANTITY', 'Unique artwork requires a quantity of one');
    }
    if (stockWarning(listing, quantity)) {
      throw new ApiProblem(409, 'INSUFFICIENT_STOCK', 'Quantity is unavailable');
    }
    const data = { quantity, unitPriceSnapshot: listing.basePrice };
    if (existing) {
      await tx.cartItem.update({ where: { id: existing.id }, data });
    } else {
      await tx.cartItem.create({
        data: { ...data, cartId, artworkId: listing.id, publicId: 'cti_' + randomBytes(16).toString('base64url') },
      });
    }
  }
}
