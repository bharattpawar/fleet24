import { useCallback } from 'react';
import { Alert } from 'react-native';
import { ApiError } from '../api/client';
import type { GroceryProduct } from '../api/grocery';
import { GroceryCartProduct, GrocerySignInRequiredError, useGroceryCart } from '../context/GroceryCartContext';

/** The most of one product the server accepts. */
const MAX_QUANTITY = 50;

export const toCartProduct = (product: GroceryProduct): GroceryCartProduct => ({
  productId: product.id,
  name: product.name,
  unitLabel: product.unitLabel,
  imageUrl: product.imageUrl,
  unitPrice: product.price,
  isAvailable: product.isAvailable,
});

/** Cart changes for screens: asks a guest to sign in, and says so when a change was not saved. */
export function useGroceryCartActions(onRequireAuth: () => void) {
  const { changeQuantity, clearCart, quantityOf } = useGroceryCart();
  const report = useCallback((error: unknown) => {
    if (error instanceof GrocerySignInRequiredError) onRequireAuth();
    // The server explains refusals, e.g. a product that just became unavailable.
    else if (error instanceof ApiError && error.statusCode >= 400 && error.statusCode < 500) Alert.alert('Couldn’t update your cart', error.message);
    else Alert.alert('Couldn’t update your cart', 'Please check your connection and try again.');
  }, [onRequireAuth]);
  return {
    change: useCallback((product: GroceryCartProduct, delta: number) => {
      if (delta > 0 && quantityOf(product.productId) >= MAX_QUANTITY) Alert.alert('That’s the most you can add', `You can order up to ${MAX_QUANTITY} of one item.`);
      else changeQuantity(product, delta).catch(report);
    }, [changeQuantity, quantityOf, report]),
    clear: useCallback(() => { clearCart().catch(report); }, [clearCart, report]),
  };
}
