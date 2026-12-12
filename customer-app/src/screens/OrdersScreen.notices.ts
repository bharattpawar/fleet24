// Payment notice text owned by OrdersScreen.
import type { CheckoutResult } from '../api/dodoCheckout';

/** The last checkout ended without payment, so Pay Now is available again. */
export const isPaymentAttemptOver = (paymentStatus?: string) =>
  paymentStatus === 'failed' || paymentStatus === 'cancelled' || paymentStatus === 'expired';

/** The notice shown above the list when a Pay Now attempt ends without a placed order. */
export function paymentNoticeFor(outcome: CheckoutResult['outcome']): string {
  switch (outcome) {
    case 'failed':
      return 'Payment did not go through. You can try again with Pay Now.';
    case 'cancelled':
      return 'Checkout cancelled. Check the order below for the latest payment status.';
    case 'expired':
      return 'Checkout timed out. You can pay again with Pay Now.';
    case 'review':
      return 'We are checking this payment. Support will contact you if anything is needed.';
    case 'conflict':
      return 'Payment received while another order is active. It is being reviewed for a refund.';
    case 'dismissed':
      return 'Checkout closed. Check the order below for the latest payment status.';
    default:
      return 'Verifying payment. This order will update once the payment is confirmed.';
  }
}
