/** Date and time in Indian Standard Time, or a dash when there is none. */
export const ist = (date: string | null | undefined) => date ? new Date(date).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '—';

export const money = (amount: string | number, currency = 'INR') => new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(Number(amount));

/** `partially_refunded` → `Partially refunded`. */
export const sentence = (value: string) => {
  const text = value.replaceAll('_', ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** The address saved with an order, on one line. Empty when the order has none. */
export const orderAddress = (address: unknown): string => {
  if (!address || typeof address !== 'object') return '';
  const saved = address as Record<string, unknown>;
  const text = (key: string) => typeof saved[key] === 'string' ? saved[key].trim() : '';
  return text('addressLine') || ['addressLine1', 'addressLine2', 'landmark', 'city', 'postalCode'].map(text).filter(Boolean).join(', ');
};
