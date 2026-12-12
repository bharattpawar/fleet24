import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { apiRequest } from './client';

/**
 * Where a payment stands, as the backend reports it after asking Dodo Payments itself.
 * The app never decides a payment succeeded from the browser redirect.
 */
export type PaymentOutcome = 'placed' | 'conflict' | 'pending' | 'failed' | 'cancelled' | 'expired' | 'review';

export interface PaymentSyncResult {
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  paymentStatus: string;
  outcome: PaymentOutcome;
}

export interface CheckoutResult {
  /** `dismissed`: the checkout was closed and the backend has no result yet. */
  outcome: PaymentOutcome | 'dismissed';
  sync?: PaymentSyncResult;
}

interface PaymentSession {
  provider: 'dodo';
  orderId: string;
  orderNumber: string;
  checkoutUrl: string;
  amount: number;
  currency: string;
}

export const syncOrderPayment = (orderId: string) =>
  apiRequest<PaymentSyncResult>(`/payments/orders/${orderId}/sync`, { method: 'POST' });

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Opens Dodo's hosted checkout for a pending order and then asks the backend for the result.
 * Creating the session can throw (network, order no longer payable); the caller shows that.
 * After the checkout closes, a failed status check is reported as `pending`, never as success.
 */
export async function runDodoCheckout(
  orderId: string,
  options: { attempts?: number; delayMs?: number } = {},
): Promise<CheckoutResult> {
  const returnUrl = Linking.createURL('payment-callback');
  const session = await apiRequest<PaymentSession>(`/orders/${orderId}/payment-session`, {
    method: 'POST',
    body: JSON.stringify({ returnUrl }),
  });
  if (!session?.checkoutUrl) throw new Error('Payment could not be started');

  const browser = await WebBrowser.openAuthSessionAsync(session.checkoutUrl, returnUrl);

  // The webhook may land a moment after the customer returns, so check a few times.
  const attempts = options.attempts ?? 4;
  const delayMs = options.delayMs ?? 1500;
  let sync: PaymentSyncResult | undefined;
  for (let i = 0; i < attempts; i += 1) {
    try {
      sync = await syncOrderPayment(orderId);
      if (sync.outcome !== 'pending') break;
    } catch {
      // Network trouble: keep the last known state; the order list keeps updating.
    }
    if (i < attempts - 1) await wait(delayMs);
  }

  if (!sync || sync.outcome === 'pending') {
    return { outcome: browser.type === 'success' ? 'pending' : 'dismissed', sync };
  }
  return { outcome: sync.outcome, sync };
}
