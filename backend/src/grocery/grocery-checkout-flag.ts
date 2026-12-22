import { ServiceUnavailableException } from '@nestjs/common';

export const GROCERY_CHECKOUT_UNAVAILABLE_MESSAGE = 'Grocery ordering is not available yet.';

/**
 * Off unless GROCERY_CHECKOUT_ENABLED is exactly 'true'. Payments and finance for grocery shops are
 * the last step of the plan, so customers must not be able to pay for an order before that.
 * Browsing and the grocery cart do not depend on this flag.
 */
export function assertGroceryCheckoutEnabled(flag: string | undefined): void {
  if (flag !== 'true') {
    throw new ServiceUnavailableException(GROCERY_CHECKOUT_UNAVAILABLE_MESSAGE);
  }
}
