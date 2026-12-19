/** Every grocery price is an estimate: the rider buys from a nearby shop and its bill decides. */
export function formatEstimate(rupees: number): string {
  return `approx. ₹${rupees.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export const ESTIMATE_NOTE = 'Prices are estimates. The final amount follows the shop bill.';
