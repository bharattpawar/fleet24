import { ServiceUnavailableException } from '@nestjs/common';

export const PAYMENTS_UNAVAILABLE_MESSAGE = 'Payments temporarily unavailable';

/**
 * ONLINE_PAYMENTS_ENABLED=false stops new online payments (checkout, payment session, hosted page).
 * Verification, webhooks and refunds keep working, so money already taken is still handled.
 * In production it is off unless explicitly 'true'.
 */
export function onlinePaymentsEnabled(flag: string | undefined, nodeEnv: string | undefined): boolean {
  if (flag === 'true') return true;
  if (flag === 'false') return false;
  return nodeEnv !== 'production';
}

export function assertOnlinePaymentsEnabled(flag: string | undefined, nodeEnv: string | undefined): void {
  if (!onlinePaymentsEnabled(flag, nodeEnv)) {
    throw new ServiceUnavailableException(PAYMENTS_UNAVAILABLE_MESSAGE);
  }
}
