/** Date and time in Indian Standard Time, or a dash when there is none. */
export const ist = (date: string | null | undefined) => date ? new Date(date).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '—';

export const money = (amount: string | number, currency = 'INR') => new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(Number(amount));

/** `partially_refunded` → `Partially refunded`. */
export const sentence = (value: string) => {
  const text = value.replaceAll('_', ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};
