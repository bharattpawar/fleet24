import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { appStyles } from '../theme/appStyles';
import { borderRadius, colors, spacing } from '../theme/tokens';
import { HomeImage } from './home/HomeImage';
import { menuItemPrices, rupees, type MenuItemCardProps } from './MenuItemCard';
import { QuantityStepper } from './QuantityStepper';

const PAD = spacing.sm;
const BORDER = 1;
const STEPPER = 44;
const PACK_LINE = 17;
const NAME_LINE = 19;
const PRICE_LINE = 20;
const MAX_TEXT_SCALE = 1.3;
const EDGE = (PAD + BORDER) * 2;

const textHeight = (fontScale: number) => Math.ceil((PACK_LINE + NAME_LINE * 2 + PRICE_LINE) * Math.min(fontScale, MAX_TEXT_SCALE)) + spacing.xs;

/** Known before a card is drawn, so that a long shop scrolls without measuring. */
export const itemCardHeight = (width: number, fontScale: number) => EDGE + (width - EDGE) + textHeight(fontScale) + STEPPER + PAD * 2;

/** A grocery shop's item: the same data and actions as MenuItemCard, in a card that fits a grid. */
export function ItemGridCard({ item, quantityInCart, onAdd, onIncrement, onDecrement, onOpen, isOutletOpen, width, fontScale = 1 }: MenuItemCardProps & { width: number; fontScale?: number }) {
  const isAvailable = item.effectiveIsAvailable && isOutletOpen;
  const { price, strikePrice } = menuItemPrices(item);
  return (
    <View style={[styles.card, { width, height: itemCardHeight(width, fontScale) }]}>
      <TouchableOpacity
        style={styles.open}
        disabled={!onOpen}
        onPress={onOpen}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={[item.name, item.packSize, rupees(price)].filter(Boolean).join(', ')}
        accessibilityHint="Opens details"
      >
        <View style={[styles.photo, { height: width - EDGE }, !isAvailable && styles.unavailablePhoto]}>
          <HomeImage source={item.imageUrl} fit="contain" />
        </View>
        {strikePrice != null && <Text style={styles.discount} maxFontSizeMultiplier={1.1} numberOfLines={1}>{item.discountLabel || 'OFFER'}</Text>}
        <View style={{ height: textHeight(fontScale) }}>
          <Text style={styles.packSize} numberOfLines={1} maxFontSizeMultiplier={MAX_TEXT_SCALE}>{item.packSize ?? ''}</Text>
          <View style={{ height: NAME_LINE * 2 * Math.min(fontScale, MAX_TEXT_SCALE) }}>
            <Text style={styles.name} numberOfLines={2} maxFontSizeMultiplier={MAX_TEXT_SCALE}>{item.name}</Text>
          </View>
          <View style={styles.priceRow}>
            <Text style={styles.price} maxFontSizeMultiplier={MAX_TEXT_SCALE}>{rupees(price)}</Text>
            {strikePrice != null && <Text style={styles.strikePrice} numberOfLines={1} maxFontSizeMultiplier={MAX_TEXT_SCALE}>{rupees(strikePrice)}</Text>}
          </View>
        </View>
      </TouchableOpacity>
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
  card: { justifyContent: 'space-between', backgroundColor: colors.surface, padding: PAD, borderRadius: borderRadius.lg, borderWidth: BORDER, borderColor: colors.border },
  open: { gap: PAD },
  // Only the photo fades: the words must stay readable.
  unavailablePhoto: { opacity: 0.45 },
  photo: { width: '100%', borderRadius: 12, overflow: 'hidden', backgroundColor: colors.surface },
  discount: { position: 'absolute', top: 0, left: 0, maxWidth: '100%', backgroundColor: colors.primary, color: colors.surface, fontSize: 11, lineHeight: 15, fontWeight: '800', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
  packSize: { fontSize: 12, lineHeight: PACK_LINE, color: colors.textSecondary },
  name: { fontSize: 14, lineHeight: NAME_LINE, fontWeight: '600', color: colors.textPrimary },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: spacing.xs },
  price: { fontSize: 14, lineHeight: PRICE_LINE, fontWeight: '800', color: colors.textPrimary },
  strikePrice: { flexShrink: 1, fontSize: 12, lineHeight: PRICE_LINE, color: colors.textSecondary, textDecorationLine: 'line-through' },
});
