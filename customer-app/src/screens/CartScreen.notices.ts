// Payment notice text owned by CartScreen.
import type { CheckoutResult } from '../api/dodoCheckout';

/** What to tell the customer when checkout ended without a placed order. */
export function checkoutNoticeFor(outcome: CheckoutResult['outcome'], orderNumber: string) {
  switch (outcome) {
    case 'failed':
      return { title: 'Payment Failed', message: `The payment for order #${orderNumber} did not go through. You can try again from Orders.` };
    case 'cancelled':
      return { title: 'Checkout Cancelled', message: `Order #${orderNumber} is saved in your orders. You can complete payment whenever you are ready.` };
    case 'expired':
      return { title: 'Checkout Expired', message: `The checkout for order #${orderNumber} timed out. You can pay again from Orders.` };
    case 'review':
      return { title: 'Payment Under Review', message: `We are checking the payment for order #${orderNumber}. Support will contact you if anything is needed.` };
    case 'dismissed':
      return { title: 'Checkout Dismissed', message: `Order #${orderNumber} is pending payment. You can pay from the Orders tab whenever you're ready.` };
    default:
      return { title: 'Verifying Payment', message: `We are confirming the payment for order #${orderNumber}. If money was debited, the order updates automatically. Check Orders for the latest status.` };
  }
}
