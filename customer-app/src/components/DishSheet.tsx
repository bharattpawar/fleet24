import React from 'react';
import { Text, View } from 'react-native';
import { appStyles } from '../theme/appStyles';
import { useSection } from '../context/SectionContext';
import { borderRadius, colors, spacing } from '../theme/tokens';
import { SaveDishButton } from './eat-list/SaveDishButton';
import { ExplorePhoto } from './ExplorePhoto';
import { HomeImage } from './home/HomeImage';
import { menuItemPrices, rupees, type MenuItemCardProps } from './MenuItemCard';
import { QuantityStepper } from './QuantityStepper';
import { BottomSheet } from './ui/BottomSheet';
import { VegBadge } from './VegBadge';

/** Everything the menu says about one dish. `item` stays set while the sheet closes. */
export function DishSheet({ visible, onClose, item, outletId, restaurantName, quantityInCart, isOutletOpen, onAdd, onIncrement, onDecrement }: Omit<MenuItemCardProps, 'item' | 'onOpen'> & {
  item: MenuItemCardProps['item'] | null;
  visible: boolean;
  onClose: () => void;
}) {
  const isGrocery = useSection() === 'grocery';
  if (!item) return null;
  const { price, strikePrice } = menuItemPrices(item);
  const isAvailable = item.effectiveIsAvailable && isOutletOpen;
  return (
    <BottomSheet
      visible={visible}
      title={item.name}
      onClose={onClose}
      footer={
        <View style={styles.footer}>
          <View style={styles.prices}>
            <Text style={styles.price}>{rupees(price)}</Text>
            {strikePrice != null && <Text style={styles.strike}>{rupees(strikePrice)}</Text>}
          </View>
          <QuantityStepper
            itemName={item.name}
            quantity={quantityInCart}
            // The sheet steps aside, so that the cart bar, and any question about the cart, can be seen.
            onAdd={() => { onClose(); onAdd(); }}
            onIncrement={onIncrement}
            onDecrement={onDecrement}
            unavailableLabel={isAvailable ? undefined : isOutletOpen ? 'Out of stock' : 'Closed'}
          />
        </View>
      }
    >
      {item.imageUrl ? (
        <View style={[styles.photo, isGrocery && styles.packPhoto]}>
          {isGrocery ? <HomeImage source={item.imageUrl} alt={item.name} fit="contain" /> : <ExplorePhoto key={item.imageUrl} uri={item.imageUrl} />}
        </View>
      ) : null}
      <View style={styles.marks}>
        {isGrocery ? (item.packSize ? <Text style={styles.mark}>{item.packSize}</Text> : null) : (
          <>
            <VegBadge isVeg={item.isVeg} />
            <Text style={styles.mark}>{item.isVeg ? 'Veg' : 'Non-veg'}</Text>
          </>
        )}
        {strikePrice != null && item.discountLabel ? <Text style={styles.discount}>{item.discountLabel}</Text> : null}
        <View style={styles.spring} />
        {outletId ? <SaveDishButton onOpen={onClose} target={{ outletId, menuItemId: item.id, name: item.name, restaurantName: restaurantName || '', imageUrl: item.imageUrl }} /> : null}
      </View>
      {item.description ? <Text style={styles.description}>{item.description}</Text> : null}
    </BottomSheet>
  );
}

const styles = appStyles({
  photo: { width: '100%', aspectRatio: 4 / 3, marginTop: spacing.sm, borderRadius: borderRadius.lg, overflow: 'hidden', backgroundColor: colors.surfaceMuted },
  // Pack photos have a white ground of their own.
  packPhoto: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderLight },
  marks: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md, minHeight: 44 },
  mark: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textSecondary },
  discount: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: borderRadius.sm, overflow: 'hidden', backgroundColor: colors.surfaceGreen, color: colors.primary, fontSize: 12, lineHeight: 17, fontWeight: '800' },
  spring: { flex: 1 },
  description: { marginTop: spacing.sm, fontSize: 14, lineHeight: 21, color: colors.textSecondary },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.lg },
  prices: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: spacing.sm },
  price: { fontSize: 20, lineHeight: 26, fontWeight: '800', color: colors.textPrimary },
  strike: { fontSize: 14, lineHeight: 20, color: colors.textSecondary, textDecorationLine: 'line-through' },
});
