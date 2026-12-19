import { useCallback } from 'react';
import { Alert } from 'react-native';
import type { GroceryProduct } from '../api/grocery';
import { GroceryCartProduct, GrocerySignInRequiredError, useGroceryCart } from '../context/GroceryCartContext';

export const toCartProduct = (product: GroceryProduct): GroceryCartProduct => ({
  productId: product.id,
  name: product.name,
  unitLabel: product.unitLabel,
  imageUrl: product.imageUrl,
  estimatedUnitPrice: product.estimatedPrice,
  isAvailable: product.isAvailable,
});

/** Cart changes for screens: asks a guest to sign in, and says so when a change was not saved. */
export function useGroceryCartActions(onRequireAuth: () => void) {
  const { changeQuantity, clearCart } = useGroceryCart();
  const report = useCallback((error: unknown) => {
    if (error instanceof GrocerySignInRequiredError) onRequireAuth();
    else Alert.alert('Couldn’t update your cart', 'Please check your connection and try again.');
  }, [onRequireAuth]);
  return {
    change: useCallback((product: GroceryCartProduct, delta: number) => { changeQuantity(product, delta).catch(report); }, [changeQuantity, report]),
    clear: useCallback(() => { clearCart().catch(report); }, [clearCart, report]),
  };
}
