import React from 'react';
import { Text, View } from 'react-native';
import { appStyles } from '../theme/appStyles';
import { colors } from '../theme/tokens';
import { HomeImage } from './home/HomeImage';
import { menuItemPrices, type MenuItemCardProps } from './MenuItemCard';
import { QuantityStepper } from './QuantityStepper';

const rupees = (amount: number) => `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** A grocery shop's item: the same data and actions as MenuItemCard, in a card that fits a grid. */
export function ItemGridCard({ item, quantityInCart, onAdd, onIncrement, onDecrement, isOutletOpen, width }: MenuItemCardProps & { width: number }) {
  const isAvailable = item.effectiveIsAvailable && isOutletOpen;
  const { price, strikePrice } = menuItemPrices(item);
  return (
    <View style={[styles.card, { width }]}>
      <View style={[styles.photo, !isAvailable && styles.unavailablePhoto]}>
        <HomeImage source={item.imageUrl} alt={item.name} fit="contain" />
        {strikePrice != null && <Text style={styles.discount}>{item.discountLabel || 'OFFER'}</Text>}
      </View>
      <View style={styles.details}>
        <Text style={styles.name} numberOfLines={2}>{item.name}</Text>
        {item.packSize ? <Text style={styles.packSize} numberOfLines={1}>{item.packSize}</Text> : null}
        <View style={styles.priceRow}>
          <Text style={styles.price}>{rupees(price)}</Text>
          {strikePrice != null && <Text style={styles.strikePrice}>{rupees(strikePrice)}</Text>}
        </View>
      </View>
      <QuantityStepper
        fill
        itemName={item.name}
        quantity={quantityInCart}
        onAdd={onAdd}
        onIncrement={onIncrement}
        onDecrement={onDecrement}
        unavailableLabel={isAvailable ? undefined : isOutletOpen ? 'Out of stock' : 'Closed'}
      />
    </View>
  );
}

const styles = appStyles({
  card: { backgroundColor: colors.surface, padding: 12, gap: 10, borderRadius: 20, borderWidth: 1, borderColor: colors.border, boxShadow: '0px 4px 16px rgba(25,59,44,0.04)' },
  // Only the photo fades: the words must stay readable.
  unavailablePhoto: { opacity: 0.45 },
  photo: { width: '100%', height: 104, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.surfaceGreen },
  discount: { position: 'absolute', top: 6, left: 6, backgroundColor: '#EAF5ED', color: colors.primary, fontSize: 11, fontWeight: '700', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: 'hidden' },
  details: { flexGrow: 1 },
  name: { fontSize: 14, lineHeight: 19, fontWeight: '700', color: colors.textPrimary },
  packSize: { fontSize: 12, lineHeight: 17, color: colors.textSecondary, marginTop: 2 },
  priceRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: 6, marginTop: 4 },
  price: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: colors.textPrimary },
  strikePrice: { fontSize: 12, color: colors.textSecondary, textDecorationLine: 'line-through' },
});
