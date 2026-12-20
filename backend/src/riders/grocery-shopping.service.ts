import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { and, count, eq, ne } from 'drizzle-orm';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { calculateDistanceKm } from '../common/utils/geo';
import { DRIZZLE_CONNECTION } from '../database/database.constants';
import * as schema from '../database/schema';
import type { GroceryPurchaseItem } from '../database/schema/grocery';
import { validateImage } from '../media/image-info';
import { GroceryPurchaseLineDto, SaveGroceryPurchaseDto } from './dto/grocery-shopping.dto';
import { groceryStage, loadGroceryProgress } from './grocery-progress';
import { RiderAssignmentService } from './rider-assignment.service';

const MAX_SHOPS = 20;
const MAX_PHOTOS_PER_ORDER = 20;

/**
 * What only a grocery delivery needs: the shopping list, shops, bills and bill photos. Assignment,
 * start (arrived), finish (pickup) and delivery are the same steps as food, in RiderOffersService.
 */
@Injectable()
export class GroceryShoppingService {
  constructor(
    @Inject(DRIZZLE_CONNECTION) private readonly db: NodePgDatabase<typeof schema>,
    private readonly riderAssignment: RiderAssignmentService,
  ) {}

  async getShopping(userId: string, orderId: string) {
    const riderId = await this.riderIdOf(userId);
    const { order, delivery } = await this.assignedGrocery(this.db, riderId, orderId);
    return this.shoppingView(this.db, order, delivery);
  }

  /** Active shops near the rider (or near the customer before the rider has a location). */
  async listShops(userId: string, orderId: string) {
    const riderId = await this.riderIdOf(userId);
    const { order } = await this.assignedGrocery(this.db, riderId, orderId);
    const location = await this.db.query.riderLocations.findFirst({
      where: eq(schema.riderLocations.riderId, riderId),
    });
    const latitude = location?.latitude ?? order.deliveryLatitude;
    const longitude = location?.longitude ?? order.deliveryLongitude;
    if (latitude === null || longitude === null) return [];

    const radiusMeters = await this.riderAssignment.getRiderPickupRadiusMeters();
    const shops = await this.db.query.kiranaShops.findMany({
      where: eq(schema.kiranaShops.isActive, true),
    });
    return shops
      .map((shop) => ({
        id: shop.id,
        name: shop.name,
        address: shop.address,
        latitude: Number(shop.latitude),
        longitude: Number(shop.longitude),
        distanceMeters: Math.round(
          calculateDistanceKm(shop.latitude, shop.longitude, latitude, longitude) * 1000,
        ),
      }))
      .filter((shop) => shop.distanceMeters <= radiusMeters)
      .sort((a, b) => a.distanceMeters - b.distanceMeters || a.id.localeCompare(b.id))
      .slice(0, MAX_SHOPS);
  }

  /**
   * Creates the bill, or replaces it when the same id is sent again. The app picks the id, so a
   * retry never books a bill twice and a mistake can be corrected until pickup.
   */
  async savePurchase(
    userId: string,
    orderId: string,
    purchaseId: string,
    dto: SaveGroceryPurchaseDto,
  ) {
    const riderId = await this.riderIdOf(userId);
    return this.db.transaction(async (tx) => {
      const { order, delivery } = await this.assignedGrocery(tx, riderId, orderId, true);
      this.assertShopping(order, delivery);

      const [existing] = await tx
        .select()
        .from(schema.groceryPurchases)
        .where(eq(schema.groceryPurchases.id, purchaseId));
      if (existing && (existing.orderId !== orderId || existing.riderId !== riderId)) {
        throw new ConflictException('This purchase id is already used. Use a new one.');
      }
      if (existing && existing.reimbursementStatus !== 'pending') {
        throw new ConflictException('This bill is already being reimbursed and cannot change.');
      }

      const itemsFound = toLines(dto.itemsFound);
      const itemsMissing = toLines(dto.itemsMissing);
      await this.assertQuantities(tx, orderId, purchaseId, itemsFound, itemsMissing);
      const bill = await this.resolveBill(
        tx,
        riderId,
        orderId,
        purchaseId,
        dto,
        itemsFound.length > 0,
      );
      const shop = await this.resolveShop(tx, dto, existing?.kiranaShopId ?? null);

      const values = { ...shop, ...bill, itemsFound, itemsMissing };
      if (existing) {
        await tx
          .update(schema.groceryPurchases)
          .set({ ...values, updatedAt: new Date() })
          .where(eq(schema.groceryPurchases.id, purchaseId));
      } else {
        const inserted = await tx
          .insert(schema.groceryPurchases)
          .values({ id: purchaseId, orderId, riderId, ...values })
          .onConflictDoNothing({ target: schema.groceryPurchases.id })
          .returning({ id: schema.groceryPurchases.id });
        // Another order took the id at the same moment (this order is locked).
        if (inserted.length === 0) {
          throw new ConflictException('This purchase id is already used. Use a new one.');
        }
      }
      return this.shoppingView(tx, order, delivery);
    });
  }

  /** The same photo for the same order returns the same id, so an upload can be retried. */
  async uploadBillPhoto(userId: string, orderId: string, file: Buffer | undefined) {
    if (!file) throw new BadRequestException('Choose a photo of the bill.');
    let info: ReturnType<typeof validateImage>;
    try {
      info = validateImage(file);
    } catch (err) {
      throw new BadRequestException((err as Error).message);
    }
    const riderId = await this.riderIdOf(userId);
    const sha256 = createHash('sha256').update(file).digest('hex');
    return this.db.transaction(async (tx) => {
      const { order, delivery } = await this.assignedGrocery(tx, riderId, orderId, true);
      this.assertShopping(order, delivery);

      const photos = schema.groceryBillPhotos;
      const [same] = await tx
        .select({ id: photos.id })
        .from(photos)
        .where(
          and(eq(photos.orderId, orderId), eq(photos.riderId, riderId), eq(photos.sha256, sha256)),
        );
      if (same) return { id: same.id };

      const [{ total }] = await tx
        .select({ total: count() })
        .from(photos)
        .where(eq(photos.orderId, orderId));
      if (total >= MAX_PHOTOS_PER_ORDER) {
        throw new ConflictException(
          `An order can have at most ${MAX_PHOTOS_PER_ORDER} bill photos.`,
        );
      }
      const [created] = await tx
        .insert(photos)
        .values({ orderId, riderId, sha256, sizeBytes: file.length, data: file, ...info })
        .returning({ id: photos.id });
      return created;
    });
  }

  /** Only the rider who uploaded it, or an admin. Everyone else gets the same 404 as a wrong id. */
  async getBillPhoto(user: { userId: string; roles: string[] }, photoId: string) {
    const [photo] = await this.db
      .select({
        data: schema.groceryBillPhotos.data,
        mimeType: schema.groceryBillPhotos.mimeType,
        uploaderUserId: schema.riders.userId,
      })
      .from(schema.groceryBillPhotos)
      .leftJoin(schema.riders, eq(schema.riders.id, schema.groceryBillPhotos.riderId))
      .where(eq(schema.groceryBillPhotos.id, photoId));
    if (!photo || (photo.uploaderUserId !== user.userId && !user.roles.includes('admin'))) {
      throw new NotFoundException('Bill photo not found.');
    }
    return { data: photo.data, mimeType: photo.mimeType };
  }

  private async riderIdOf(userId: string): Promise<string> {
    const rider = await this.db.query.riders.findFirst({
      where: eq(schema.riders.userId, userId),
      columns: { id: true },
    });
    if (!rider) throw new NotFoundException('Rider profile not found for authenticated user');
    return rider.id;
  }

  /** Locks order then delivery, the order every other flow uses. */
  private async assignedGrocery(client: any, riderId: string, orderId: string, lock = false) {
    const orderQuery = client.select().from(schema.orders).where(eq(schema.orders.id, orderId));
    const [order]: (typeof schema.orders.$inferSelect)[] = await (lock
      ? orderQuery.for('update')
      : orderQuery);
    const deliveryQuery = client
      .select()
      .from(schema.deliveries)
      .where(eq(schema.deliveries.orderId, orderId));
    const [delivery]: (typeof schema.deliveries.$inferSelect)[] = await (lock
      ? deliveryQuery.for('update')
      : deliveryQuery);

    if (!order || !delivery) throw new NotFoundException('Delivery not found');
    if (delivery.riderId !== riderId) {
      throw new ForbiddenException('Delivery does not belong to you');
    }
    if (order.vertical !== 'grocery') {
      throw new BadRequestException('This is not a grocery delivery.');
    }
    return { order, delivery };
  }

  private assertShopping(order: { status: string }, delivery: { status: string }) {
    if (groceryStage(order.status, delivery.status) === 'shopping') return;
    throw new ConflictException(
      delivery.status === 'accepted'
        ? 'Start shopping before you add a bill.'
        : 'Shopping for this order is over, so its bills cannot change.',
    );
  }

  private async assertQuantities(
    client: any,
    orderId: string,
    purchaseId: string,
    found: GroceryPurchaseItem[],
    missing: GroceryPurchaseItem[],
  ) {
    if (found.length === 0 && missing.length === 0) {
      throw new BadRequestException('Say which items this shop had or did not have.');
    }
    const { items, purchases } = await loadGroceryProgress(client, orderId);
    const replaced = purchases.find((purchase) => purchase.id === purchaseId)?.itemsFound ?? [];
    const quantityOf = (lines: GroceryPurchaseItem[], id: string) =>
      lines.find((line) => line.orderItemId === id)?.quantity ?? 0;

    for (const id of new Set([...found, ...missing].map((line) => line.orderItemId))) {
      const item = items.find((candidate) => candidate.orderItemId === id);
      if (!item) throw new BadRequestException('An item is not part of this order.');
      const stillNeeded = item.remainingQuantity + quantityOf(replaced, id);
      if (quantityOf(found, id) + quantityOf(missing, id) > stillNeeded) {
        throw new BadRequestException(
          `Only ${stillNeeded} of '${item.name}' ${stillNeeded === 1 ? 'is' : 'are'} still needed.`,
        );
      }
    }
  }

  private async resolveBill(
    client: any,
    riderId: string,
    orderId: string,
    purchaseId: string,
    dto: SaveGroceryPurchaseDto,
    boughtSomething: boolean,
  ) {
    if (!boughtSomething) {
      if (dto.billTotal !== undefined || dto.billPhotoId || dto.upiReference) {
        throw new BadRequestException('A shop where nothing was bought has no bill.');
      }
      return { billTotal: null, billPhotoId: null, upiReference: null };
    }
    if (dto.billTotal === undefined || !dto.billPhotoId || !dto.upiReference) {
      throw new BadRequestException('Add the bill total, the bill photo and the UPI reference.');
    }
    const [photo] = await client
      .select({ id: schema.groceryBillPhotos.id })
      .from(schema.groceryBillPhotos)
      .where(
        and(
          eq(schema.groceryBillPhotos.id, dto.billPhotoId),
          eq(schema.groceryBillPhotos.orderId, orderId),
          eq(schema.groceryBillPhotos.riderId, riderId),
        ),
      );
    if (!photo) throw new BadRequestException('Upload the bill photo for this order first.');
    const [other] = await client
      .select({ id: schema.groceryPurchases.id })
      .from(schema.groceryPurchases)
      .where(
        and(
          eq(schema.groceryPurchases.billPhotoId, dto.billPhotoId),
          ne(schema.groceryPurchases.id, purchaseId),
        ),
      );
    if (other) throw new ConflictException('This bill photo is already used for another purchase.');
    return {
      billTotal: dto.billTotal.toFixed(2),
      billPhotoId: photo.id as string,
      upiReference: dto.upiReference,
    };
  }

  /** The name and address are copied, so the record survives later changes to the shop. */
  private async resolveShop(
    client: any,
    dto: SaveGroceryPurchaseDto,
    currentShopId: string | null,
  ) {
    if (dto.kiranaShopId) {
      const [shop]: (typeof schema.kiranaShops.$inferSelect)[] = await client
        .select()
        .from(schema.kiranaShops)
        .where(eq(schema.kiranaShops.id, dto.kiranaShopId));
      if (!shop || (!shop.isActive && shop.id !== currentShopId)) {
        throw new BadRequestException(
          'This shop is not available. Pick another or enter its name.',
        );
      }
      return {
        kiranaShopId: shop.id,
        shopName: shop.name,
        shopAddress: shop.address,
        shopLatitude: shop.latitude,
        shopLongitude: shop.longitude,
      };
    }
    if (!dto.shopName) throw new BadRequestException('Pick a shop or enter its name.');
    if ((dto.shopLatitude === undefined) !== (dto.shopLongitude === undefined)) {
      throw new BadRequestException('Send both shopLatitude and shopLongitude, or neither.');
    }
    return {
      kiranaShopId: null,
      shopName: dto.shopName,
      shopAddress: dto.shopAddress || null,
      shopLatitude: dto.shopLatitude?.toFixed(7) ?? null,
      shopLongitude: dto.shopLongitude?.toFixed(7) ?? null,
    };
  }

  private async shoppingView(
    client: any,
    order: typeof schema.orders.$inferSelect,
    delivery: typeof schema.deliveries.$inferSelect,
  ) {
    const { items, purchases } = await loadGroceryProgress(client, order.id);
    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      stage: groceryStage(order.status, delivery.status),
      customerInstructions: order.customerInstructions,
      items,
      allItemsBought: items.every((item) => item.remainingQuantity === 0),
      purchases: purchases.map((purchase) => ({
        id: purchase.id,
        kiranaShopId: purchase.kiranaShopId,
        shopName: purchase.shopName,
        shopAddress: purchase.shopAddress,
        itemsFound: purchase.itemsFound,
        itemsMissing: purchase.itemsMissing,
        billTotal: purchase.billTotal === null ? null : Number(purchase.billTotal),
        billPhotoId: purchase.billPhotoId,
        upiReference: purchase.upiReference,
        createdAt: purchase.createdAt,
      })),
    };
  }
}

function toLines(lines: GroceryPurchaseLineDto[]): GroceryPurchaseItem[] {
  if (new Set(lines.map((line) => line.orderItemId)).size !== lines.length) {
    throw new BadRequestException('List each item only once.');
  }
  return lines.map(({ orderItemId, quantity }) => ({ orderItemId, quantity }));
}
