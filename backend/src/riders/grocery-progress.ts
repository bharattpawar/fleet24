import { and, asc, eq, sql } from 'drizzle-orm';
import * as schema from '../database/schema';

export interface GroceryShoppingItem {
  orderItemId: string;
  name: string;
  /** "1 kg"; null only for a line that has no pack size in its name. */
  unitLabel: string | null;
  imageUrl: string | null;
  quantity: number;
  boughtQuantity: number;
  remainingQuantity: number;
}

/** What was ordered and how much of it is on this order's bills. Read it under the order lock before a write. */
export async function loadGroceryProgress(
  client: any,
  orderId: string,
): Promise<{
  items: GroceryShoppingItem[];
  purchases: (typeof schema.groceryPurchases.$inferSelect)[];
}> {
  const lines: {
    id: string;
    itemName: string;
    quantity: number;
    imageUrls: string[] | null;
  }[] = await client
    .select({
      id: schema.orderItems.id,
      itemName: schema.orderItems.itemName,
      quantity: schema.orderItems.quantity,
      imageUrls: schema.products.imageUrls,
    })
    .from(schema.orderItems)
    .leftJoin(schema.products, eq(schema.products.id, schema.orderItems.productId))
    .where(eq(schema.orderItems.orderId, orderId))
    .orderBy(asc(schema.orderItems.itemName), asc(schema.orderItems.id));
  const purchases: (typeof schema.groceryPurchases.$inferSelect)[] = await client
    .select()
    .from(schema.groceryPurchases)
    .where(eq(schema.groceryPurchases.orderId, orderId))
    .orderBy(asc(schema.groceryPurchases.createdAt), asc(schema.groceryPurchases.id));

  const bought = new Map<string, number>();
  for (const item of purchases.flatMap((purchase) => purchase.itemsFound)) {
    bought.set(item.orderItemId, (bought.get(item.orderItemId) ?? 0) + item.quantity);
  }
  return {
    purchases,
    items: lines.map((line) => {
      // Checkout stores "Onion (1 kg)": the name and pack size as they were when ordered.
      const [, name, unitLabel] = /^(.*) \(([^()]+)\)$/.exec(line.itemName) ?? [];
      const boughtQuantity = bought.get(line.id) ?? 0;
      return {
        orderItemId: line.id,
        name: name ?? line.itemName,
        unitLabel: unitLabel ?? null,
        imageUrl: line.imageUrls?.[0] ?? null,
        quantity: line.quantity,
        boughtQuantity,
        remainingQuantity: line.quantity - boughtQuantity,
      };
    }),
  };
}

/** True once a rider has paid for items: from then on the goods are with that rider. */
export async function hasBoughtGroceries(client: any, orderId: string): Promise<boolean> {
  const rows = await client
    .select({ id: schema.groceryPurchases.id })
    .from(schema.groceryPurchases)
    .where(
      and(
        eq(schema.groceryPurchases.orderId, orderId),
        sql`jsonb_array_length(${schema.groceryPurchases.itemsFound}) > 0`,
      ),
    )
    .limit(1);
  return rows.length > 0;
}

export type GroceryStage =
  'finding_rider' | 'rider_assigned' | 'shopping' | 'on_the_way' | 'arrived' | 'delivered';

/** null before payment and after a cancellation. Derived, so it can never disagree with the order. */
export function groceryStage(
  orderStatus: string,
  deliveryStatus?: string | null,
): GroceryStage | null {
  if (orderStatus === 'delivered') return 'delivered';
  if (orderStatus === 'out_for_delivery') {
    return deliveryStatus === 'arrived_customer' ? 'arrived' : 'on_the_way';
  }
  if (!['confirmed', 'preparing'].includes(orderStatus)) return null;
  if (deliveryStatus === 'accepted') return 'rider_assigned';
  if (deliveryStatus === 'at_restaurant') return 'shopping';
  return 'finding_rider';
}

/**
 * Where a rider has to go first: the shop the fee was measured from at checkout, for grocery; the
 * outlet for food. The Fleet24 Grocery outlet is not a real shop, so it is only the last resort.
 */
export function pickupPoint(
  order: { vertical?: string | null; deliveryAddressSnapshot?: unknown },
  outlet: { latitude: unknown; longitude: unknown },
): { latitude: number; longitude: number } {
  const reference = (order.deliveryAddressSnapshot as any)?.feeReference;
  const latitude = Number(reference?.latitude ?? NaN);
  const longitude = Number(reference?.longitude ?? NaN);
  if (order.vertical === 'grocery' && Number.isFinite(latitude) && Number.isFinite(longitude)) {
    return { latitude, longitude };
  }
  return { latitude: Number(outlet.latitude), longitude: Number(outlet.longitude) };
}
