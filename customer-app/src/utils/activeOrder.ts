import type { OrderVertical } from './orderWording';

export interface ActiveOrderSummary {
  id: string;
  orderNumber: string;
  /** Missing on older servers, which only have restaurant orders. */
  vertical?: OrderVertical;
  status: string;
  placedAt?: string;
  totalPayable?: string;
  restaurantName?: string;
  outletName?: string;
  itemCount?: number;
}
