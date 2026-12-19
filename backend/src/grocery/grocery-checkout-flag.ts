import { ServiceUnavailableException } from '@nestjs/common';

export const GROCERY_CHECKOUT_UNAVAILABLE_MESSAGE = 'Grocery ordering is not available yet.';

/**
 * Off unless GROCERY_CHECKOUT_ENABLED is exactly 'true'. Nothing yet moves a paid grocery order
 * past 'placed' (no restaurant accepts it and the rider shopping flow is not built), so a customer
 * must not be able to pay for one. Browsing and the grocery cart do not depend on this flag.
 */
export function assertGroceryCheckoutEnabled(flag: string | undefined): void {
  if (flag !== 'true') {
    throw new ServiceUnavailableException(GROCERY_CHECKOUT_UNAVAILABLE_MESSAGE);
  }
}
