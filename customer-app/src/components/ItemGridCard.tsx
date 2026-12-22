import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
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
    <View style={[styles.card, { width }, !isAvailable && styles.disabledCard]}>
      <View style={styles.photo}>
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
      <View style={styles.action}>
        {!isAvailable ? (
          <View style={styles.unavailable}><Text style={styles.unavailableText}>{isOutletOpen ? 'Out of stock' : 'Shop closed'}</Text></View>
        ) : quantityInCart > 0 ? (
          <QuantityStepper itemName={item.name} quantity={quantityInCart} onIncrement={onIncrement} onDecrement={onDecrement} />
        ) : (
          <TouchableOpacity style={styles.add} activeOpacity={0.85} onPress={onAdd} accessibilityRole="button" accessibilityLabel={`Add ${item.name} to cart`}>
            <Text style={styles.addText}>Add</Text>
            <Ionicons name="add" size={14} color={colors.primary} />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const styles = appStyles({
  card: { backgroundColor: colors.surface, padding: 12, gap: 10, borderRadius: 20, borderWidth: 1, borderColor: colors.border, boxShadow: '0px 4px 16px rgba(25,59,44,0.04)' },
  disabledCard: { opacity: 0.65 },
  photo: { width: '100%', height: 104, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.surfaceGreen },
  discount: { position: 'absolute', top: 6, left: 6, backgroundColor: '#EAF5ED', color: colors.primary, fontSize: 11, fontWeight: '700', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: 'hidden' },
  details: { flexGrow: 1 },
  name: { fontSize: 14, lineHeight: 19, fontWeight: '700', color: colors.textPrimary },
  packSize: { fontSize: 12, lineHeight: 17, color: colors.textSecondary, marginTop: 2 },
  priceRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: 6, marginTop: 4 },
  price: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: colors.textPrimary },
  strikePrice: { fontSize: 12, color: colors.textSecondary, textDecorationLine: 'line-through' },
  action: { minHeight: 44, justifyContent: 'center' },
  add: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: '#D8E5DC', backgroundColor: colors.surface, boxShadow: '0px 3px 10px rgba(20, 55, 30, 0.09)' },
  addText: { fontSize: 16, fontWeight: '800', color: colors.primary },
  unavailable: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: '#F0F1EE' },
  unavailableText: { fontSize: 12, color: '#5F6561' },
});
