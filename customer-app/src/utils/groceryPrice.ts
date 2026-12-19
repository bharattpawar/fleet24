/** Grocery prices are fixed: the customer pays exactly what is shown. */
export function formatPrice(rupees: number): string {
  return `₹${rupees.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}
