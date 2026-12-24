/** On cards: ₹249, and ₹52.50 when there are paise, so it always agrees with the bill. */
export const cardPrice = (value: number) => `₹${Number.isInteger(Math.round(value * 100) / 100) ? value.toFixed(0) : value.toFixed(2)}`;
/** In a bill: always two decimals. */
export const billPrice = (value: number) => `₹${value.toFixed(2)}`;
