import type { CartData } from './CartContext';

export type CheckoutPreflight =
  | { ok: true; cart: CartData }
  | { ok: false; title: string; message: string };

/**
 * Runs just before an order is created. It waits for every pending cart change, reads the
 * server's own cart, and only lets checkout continue if that cart is what the customer was
 * looking at. The order itself is then built by the server from the same cart with server
 * pricing, so nothing here (or on screen) decides what the customer is charged.
 *
 * A mismatch is not hidden or auto-accepted: the customer is shown the confirmed cart and taps again.
 */
export async function confirmCartForCheckout(
  flushCart: () => Promise<CartData | null>,
  displayed: CartData,
  hasUnconfirmedAdds: () => boolean | Promise<boolean> = () => false,
): Promise<CheckoutPreflight> {
  let confirmed: CartData | null;
  try {
    confirmed = await flushCart();
  } catch {
    return {
      ok: false,
      title: 'Could not confirm your cart',
      message: 'We could not reach the server to confirm your cart. Check your connection and try again.',
    };
  }

  // An add with an unknown outcome could still land after the order, so it is settled first.
  if (await hasUnconfirmedAdds()) {
    return {
      ok: false,
      title: 'Confirm your cart first',
      message: 'An item could not be confirmed. Use “Retry confirmation” or “Cancel this add” before paying.',
    };
  }

  if (!confirmed || confirmed.items.length === 0) {
    return {
      ok: false,
      title: 'Your cart changed',
      message: 'Your cart is now empty or could not be confirmed. Add your items again to continue.',
    };
  }

  if (Math.abs(confirmed.totalPayable - displayed.totalPayable) > 0.009 || confirmed.itemCount !== displayed.itemCount) {
    return {
      ok: false,
      title: 'Cart updated',
      message: `Your cart was updated to ${confirmed.itemCount} item${confirmed.itemCount === 1 ? '' : 's'}, total ₹${confirmed.totalPayable.toFixed(2)}. Review it, then tap again to continue.`,
    };
  }

  return { ok: true, cart: confirmed };
}
