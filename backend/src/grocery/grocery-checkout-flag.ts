import { ServiceUnavailableException } from '@nestjs/common';

export const GROCERY_CHECKOUT_UNAVAILABLE_MESSAGE = 'Grocery ordering is not available yet.';

/**
 * Off unless GROCERY_CHECKOUT_ENABLED is exactly 'true'. Riders cannot shop in their app yet, and
 * finance still treats Fleet24 Grocery as a partner restaurant, so a customer must not be able to
 * pay for an order. Browsing and the grocery cart do not depend on this flag.
 */
export function assertGroceryCheckoutEnabled(flag: string | undefined): void {
  if (flag !== 'true') {
    throw new ServiceUnavailableException(GROCERY_CHECKOUT_UNAVAILABLE_MESSAGE);
  }
}
