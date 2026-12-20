import type { GroceryCart } from '../api/groceryTypes';

/** Grocery prices are fixed: the customer pays exactly what is shown. */
export function formatPrice(rupees: number): string {
  return `₹${rupees.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

/** Tax in the total that the other rows do not show; exact only once the delivery fee is known. */
export function cartTaxes(cart: GroceryCart): number {
  if (cart.deliveryFee === null) return 0;
  return Math.max(0, Math.round((cart.totalPayable - cart.itemTotal - cart.deliveryFee) * 100) / 100);
}
