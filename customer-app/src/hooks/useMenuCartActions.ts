import { Alert } from 'react-native';
import type { CartData } from '../context/CartContext';
import { CartMutationFailed, type AddItemDetails } from '../context/cartSync';
import type { MenuItemData } from '../components/MenuItemCard';
import { promptUnconfirmedAdd } from './promptUnconfirmedAdd';
import { UnconfirmedAddError } from '../context/unconfirmedAdds';
import { confirm } from '../components/ui/ConfirmSheet';
import { showToast } from '../components/ui/Toast';

interface MenuOutlet {
  id: string;
  outletName: string;
  restaurantName: string;
}

interface CartActions {
  cart: CartData | null;
  addItem: (
    outletId: string,
    menuItemId: string,
    quantity?: number,
    itemDetails?: AddItemDetails,
    options?: { separate?: boolean },
  ) => Promise<void>;
  retryConfirmation: (mutationId: string) => Promise<void>;
  updateQuantity: (cartItemId: string, quantity: number) => Promise<void>;
  removeItem: (cartItemId: string) => Promise<void>;
  clearCart: () => Promise<void>;
}

/**
 * The menu's ADD button and quantity stepper. Changes appear at once (the cart is optimistic) and
 * are confirmed in order by the cart context; if one fails only that change is undone and the
 * customer is told why. Nothing here awaits the server before the next tap is accepted.
 */
export function useMenuCartActions(outlet: MenuOutlet, { cart, addItem, updateQuantity, removeItem, clearCart, retryConfirmation }: CartActions) {
  const reportCartFailure = (err: unknown) => {
    showToast({ title: 'Could not update your cart', message: err instanceof Error && err.message ? err.message : 'Please try again.' });
  };

  /** Offers retry (same id) or an explicitly separate extra one; never a silent second add. */
  const askAboutUnconfirmed = (error: UnconfirmedAddError, menuItemId: string) =>
    promptUnconfirmedAdd(error, {
      retry: () => retryConfirmation(error.unconfirmed.mutationId).catch(reportCartFailure),
      addSeparately: () => addItem(outlet.id, menuItemId, 1, undefined, { separate: true }).catch(reportCartFailure),
    });

  const handleAddItem = async (item: MenuItemData) => {
    const itemDetails = {
      name: item.name,
      unitPrice: parseFloat(item.finalPrice ?? item.effectivePrice),
      imageUrl: item.imageUrl,
      outletName: outlet.outletName,
      restaurantName: outlet.restaurantName,
      ...(item.packSize ? { packSize: item.packSize } : {}),
    };

    try {
      await addItem(outlet.id, item.id, 1, itemDetails);
    } catch (err: unknown) {
      if (err instanceof UnconfirmedAddError) {
        askAboutUnconfirmed(err, item.id);
        return;
      }
      const msg = err instanceof Error ? err.message : '';
      if ((err as { code?: string })?.code === 'CART_OUTLET_CONFLICT' || msg.includes('another outlet')) {
        confirm({
          title: 'Replace Cart?',
          message: 'Your cart has items from another outlet. Do you want to clear your cart and add this item?',
          confirmLabel: 'Clear & Add',
          destructive: true,
          onConfirm: async () => {
            try {
              await clearCart();
              await addItem(outlet.id, item.id, 1, itemDetails);
            } catch (replaceErr) {
              reportCartFailure(replaceErr);
            }
          },
        });
      } else if (err instanceof CartMutationFailed && err.outcomeWasUnknown) {
        // It may still be in the cart, so this one has to be read, not just glimpsed.
        Alert.alert('Unable to add item', msg);
      } else {
        showToast({ title: 'Unable to add item', message: msg || 'Please try again.' });
      }
    }
  };

  const getQuantityForMenu = (menuItemId: string): number => {
    if (!cart || cart.outletId !== outlet.id) return 0;
    const found = cart.items.find((i) => i.menuItemId === menuItemId);
    return found ? found.quantity : 0;
  };

  const handleIncrement = (menuItemId: string) => {
    if (!cart) return;
    const cartItem = cart.items.find((i) => i.menuItemId === menuItemId);
    if (cartItem) {
      updateQuantity(cartItem.id, cartItem.quantity + 1).catch((err) =>
        err instanceof UnconfirmedAddError ? askAboutUnconfirmed(err, menuItemId) : reportCartFailure(err),
      );
    }
  };

  const handleDecrement = (menuItemId: string) => {
    if (!cart) return;
    const cartItem = cart.items.find((i) => i.menuItemId === menuItemId);
    if (cartItem) {
      if (cartItem.quantity <= 1) {
        removeItem(cartItem.id).catch(reportCartFailure);
      } else {
        updateQuantity(cartItem.id, cartItem.quantity - 1).catch(reportCartFailure);
      }
    }
  };

  return { handleAddItem, getQuantityForMenu, handleIncrement, handleDecrement };
}
