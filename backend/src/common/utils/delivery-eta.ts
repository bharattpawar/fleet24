/**
 * Customer-facing delivery time: prep + pickup handling plus the outlet-to-customer travel time,
 * never less than the platform minimum. Values come from admin delivery settings.
 */
export const DEFAULT_MIN_DELIVERY_MINUTES = 15;
export const DEFAULT_HANDLING_MINUTES = 10;
/** Owner decision: how long a rider takes to buy a grocery order in the shop. */
export const DEFAULT_GROCERY_SHOPPING_MINUTES = 10;
/** Used only when no road route is available: average two-wheeler speed and road/straight-line ratio. */
const FALLBACK_SPEED_KMPH = 20;
const ROAD_FACTOR = 1.3;
/** Shown as a range: e.g. 15–20 min. */
const RANGE_SPREAD_MINUTES = 5;

export interface DeliveryEtaSettings {
  minDeliveryMinutes?: number;
  handlingMinutes?: number;
}

export interface DeliveryEta {
  minMinutes: number;
  maxMinutes: number;
  /** 'route' when based on a road route, 'estimate' when based on straight-line distance. */
  source: 'route' | 'estimate';
}

/** One trip: the road route's time, else the straight-line distance to estimate it from. */
export interface TravelLeg {
  travelSeconds?: number | null;
  straightLineMeters?: number | null;
}

export function estimateDeliveryEta(
  input: TravelLeg & { settings?: DeliveryEtaSettings | null },
): DeliveryEta | null {
  const minimum = positiveOr(input.settings?.minDeliveryMinutes, DEFAULT_MIN_DELIVERY_MINUTES);
  const handling = positiveOr(input.settings?.handlingMinutes, DEFAULT_HANDLING_MINUTES, true);

  const travel = travelTime(input);
  if (!travel) return null;

  const minMinutes = Math.max(minimum, handling + Math.ceil(travel.minutes));
  return { minMinutes, maxMinutes: minMinutes + RANGE_SPREAD_MINUTES, source: travel.source };
}

/**
 * Grocery: rider to shop, shopping, then shop to customer. null unless both trips are known.
 * The food minimum and handling time do not apply; shopping time takes their place.
 */
export function estimateGroceryEta(input: {
  riderToShop: TravelLeg | null;
  shopToCustomer: TravelLeg | null;
  shoppingMinutes?: number | null;
}): DeliveryEta | null {
  const toShop = input.riderToShop && travelTime(input.riderToShop);
  const toCustomer = input.shopToCustomer && travelTime(input.shopToCustomer);
  if (!toShop || !toCustomer) return null;

  const shopping = positiveOr(
    input.shoppingMinutes ?? undefined,
    DEFAULT_GROCERY_SHOPPING_MINUTES,
    true,
  );
  const minMinutes = Math.ceil(toShop.minutes + shopping + toCustomer.minutes);
  return {
    minMinutes,
    maxMinutes: minMinutes + RANGE_SPREAD_MINUTES,
    source: toShop.source === 'route' && toCustomer.source === 'route' ? 'route' : 'estimate',
  };
}

function travelTime(leg: TravelLeg): { minutes: number; source: DeliveryEta['source'] } | null {
  const isKnown = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0;
  if (isKnown(leg.travelSeconds)) return { minutes: leg.travelSeconds / 60, source: 'route' };
  if (isKnown(leg.straightLineMeters)) {
    const roadKm = (leg.straightLineMeters / 1000) * ROAD_FACTOR;
    return { minutes: (roadKm / FALLBACK_SPEED_KMPH) * 60, source: 'estimate' };
  }
  return null;
}

function positiveOr(value: unknown, fallback: number, allowZero = false): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return allowZero ? (n >= 0 ? n : fallback) : n > 0 ? n : fallback;
}
