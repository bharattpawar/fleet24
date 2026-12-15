import { useEffect, useState } from 'react';
import { apiRequest } from './client';

export const PAYMENTS_UNAVAILABLE_LABEL = 'Payments temporarily unavailable';

/**
 * Whether the server accepts new online payments. Assumes yes until told otherwise: the server
 * enforces the switch itself, so this only decides what the buttons say.
 */
export function usePaymentsAvailable(): boolean {
  const [available, setAvailable] = useState(true);
  useEffect(() => {
    let mounted = true;
    Promise.resolve(apiRequest<{ onlinePayments: boolean }>('/payments/availability'))
      .then((res) => {
        if (mounted && res?.onlinePayments === false) setAvailable(false);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, []);
  return available;
}
