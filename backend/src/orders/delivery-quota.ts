import { and, eq, inArray, sql } from 'drizzle-orm';
import * as schema from '../database/schema';
import type { FinancialSettingsPayload } from '../database/schema/financial-settings';

/**
 * Orders that count towards the customer's free-delivery quota, across food and grocery.
 * Orders with pending_payment do not consume it.
 */
export async function countPriorEligibleOrders(
  client: any,
  customerId: string,
  cfg: FinancialSettingsPayload['customerDeliveryFee'],
): Promise<number> {
  const eligibleStatuses: (typeof schema.orderStatusEnum.enumValues)[number][] = [
    'delivered',
    'confirmed',
    'preparing',
    'ready_for_pickup',
    'out_for_delivery',
  ];
  if (cfg.cancelledOrdersConsumeFreeQuota) eligibleStatuses.push('cancelled');

  const [row] = await client
    .select({ count: sql<number>`count(*)::int` })
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.customerId, customerId),
        inArray(schema.orders.status, eligibleStatuses),
      ),
    );
  return row?.count ?? 0;
}
