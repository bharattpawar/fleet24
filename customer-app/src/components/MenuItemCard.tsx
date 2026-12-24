import { appStyles } from '../theme/appStyles';
import React, { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { motion } from '../theme/motion';
import { borderRadius, colors, spacing } from '../theme/tokens';
import { useSection } from '../context/SectionContext';
import { ExplorePhoto } from './ExplorePhoto';
import { HomeImage } from './home/HomeImage';
import { VegBadge } from './VegBadge';
import { QuantityStepper } from './QuantityStepper';
import { SaveDishButton } from './eat-list/SaveDishButton';

export interface MenuItemData {
  id: string;
  name: string;
  description: string | null;
  basePrice: string;
  effectivePrice: string;
  /** Price after the restaurant's dish discount (missing on older servers). */
  finalPrice?: string;
  discountLabel?: string | null;
  isVeg: boolean;
  /** Grocery items only, e.g. "500 g". */
  packSize?: string | null;
  imageUrl: string | null;
  effectiveIsAvailable: boolean;
  categoryName?: string;
  isOverridden?: boolean;
}

/** What the customer pays, and the higher price to strike out (if any). */
export function menuItemPrices(item: Pick<MenuItemData, 'basePrice' | 'effectivePrice' | 'finalPrice'>) {
  const price = Number(item.finalPrice ?? item.effectivePrice);
  const before = Math.max(Number(item.basePrice), Number(item.effectivePrice));
  return { price, strikePrice: before > price ? before : null };
}

export const rupees = (amount: number) => `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export const DISH_PHOTO = { width: 120, height: 112 };
/** The stepper covers this much of the photo and hangs below it with the rest. */
const STEPPER_HEIGHT = 44;
const STEPPER_OVERLAP = 18;
const GLOW = 900;
/** Web only: the keyboard skips it. */
const NOT_A_STOP = { tabIndex: -1 } as object;

export interface MenuItemCardProps {
  outletId?: string;
  restaurantName?: string;
  item: MenuItemData;
  quantityInCart: number;
  onAdd: () => void;
  onIncrement: () => void;
  onDecrement: () => void;
  /** Opens the dish's details. Left out, the words and the photo are not buttons. */
  onOpen?: () => void;
  isOutletOpen: boolean;
  /** Where it is sold, for a list that mixes restaurants. */
  place?: string;
  /** Lights the card up once, to show which dish the customer came for. */
  highlight?: boolean;
}

export const MenuItemCard: React.FC<MenuItemCardProps> = ({
  outletId,
  restaurantName,
  item,
  quantityInCart,
  onAdd,
  onIncrement,
  onDecrement,
  onOpen,
  isOutletOpen,
  place,
  highlight = false,
}) => {
  const isAvailable = item.effectiveIsAvailable && isOutletOpen;
  const isGrocery = useSection() === 'grocery';
  const { price, strikePrice } = menuItemPrices(item);

  const words = (
    <>
      {(!isGrocery || strikePrice != null) && <View style={styles.badgeRow}>
        {!isGrocery && <VegBadge isVeg={item.isVeg} size={15} />}
        {strikePrice != null && <Text style={styles.discountTag}>{item.discountLabel || 'OFFER'}</Text>}
      </View>}
      <Text style={styles.name}>{item.name}</Text>
      {item.packSize ? <Text style={styles.packSize}>{item.packSize}</Text> : null}
      <View style={styles.priceRow}>
        <Text style={styles.effectivePrice}>{rupees(price)}</Text>
        {strikePrice != null && <Text style={styles.basePrice}>{rupees(strikePrice)}</Text>}
      </View>
      {place ? <Text style={styles.description} numberOfLines={2}>{place}</Text> : null}
      {item.description ? <Text style={styles.description} numberOfLines={2}>{item.description}</Text> : null}
    </>
  );
  const photo = (
    <View style={[styles.photo, isGrocery && styles.packPhoto, !isAvailable && styles.unavailablePhoto]}>
      {isGrocery ? <HomeImage source={item.imageUrl} fit="contain" /> : <ExplorePhoto key={item.imageUrl} uri={item.imageUrl} />}
    </View>
  );

  return (
    <View style={styles.card}>
      {highlight && <Glow />}
      {onOpen ? (
        <TouchableOpacity style={styles.infoCol} onPress={onOpen} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={[item.name, isGrocery ? item.packSize : item.isVeg ? 'veg' : 'non-veg', rupees(price), place].filter(Boolean).join(', ')} accessibilityHint="Opens details">
          {words}
        </TouchableOpacity>
      ) : <View style={styles.infoCol}>{words}</View>}

      <View style={styles.actionCol}>
        {/* The words beside it already are this button for a screen reader. */}
        {onOpen ? <TouchableOpacity onPress={onOpen} activeOpacity={0.85} accessible={false} importantForAccessibility="no" {...NOT_A_STOP}>{photo}</TouchableOpacity> : photo}
        {outletId ? (
          <View style={styles.save}>
            <SaveDishButton compact target={{ outletId, menuItemId: item.id, name: item.name, restaurantName: restaurantName || '', imageUrl: item.imageUrl }} />
          </View>
        ) : null}
        <View style={styles.stepper}>
          <QuantityStepper
            itemName={item.name}
            quantity={quantityInCart}
            onAdd={onAdd}
            onIncrement={onIncrement}
            onDecrement={onDecrement}
            unavailableLabel={isAvailable ? undefined : isOutletOpen ? 'Out of stock' : 'Closed'}
          />
        </View>
      </View>
    </View>
  );
};

/** Behind the words, so that they stay readable. */
function Glow() {
  const [light] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const half = (toValue: number) => Animated.timing(light, { toValue, duration: GLOW / 2, easing: motion.easing.standard, useNativeDriver: motion.native });
    const animation = Animated.sequence([half(1), half(0)]);
    animation.start();
    return () => animation.stop();
  }, [light]);
  return <Animated.View pointerEvents="none" style={[styles.glow, { opacity: light }]} />;
}

const styles = appStyles({
  card: { flexDirection: 'row', gap: spacing.md, padding: spacing.md, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  glow: { ...StyleSheet.absoluteFill, borderRadius: borderRadius.lg, backgroundColor: colors.surfaceGreen },
  // Only the photo fades: the words must stay readable.
  unavailablePhoto: { opacity: 0.45 },
  infoCol: { flex: 1, minWidth: 0, paddingVertical: spacing.xs },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: 6 },
  discountTag: { overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: colors.surfaceGreen, color: colors.primary, fontSize: 11, lineHeight: 15, fontWeight: '700' },
  name: { fontSize: 16, lineHeight: 21, fontWeight: '800', letterSpacing: -0.2, color: colors.textPrimary },
  packSize: { fontSize: 13, lineHeight: 18, color: colors.textSecondary },
  priceRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: 7, marginTop: 4 },
  effectivePrice: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: colors.textPrimary },
  basePrice: { fontSize: 13, lineHeight: 18, color: colors.textSecondary, textDecorationLine: 'line-through' },
  description: { fontSize: 13, lineHeight: 18, color: colors.textSecondary, marginTop: 6 },
  actionCol: { width: DISH_PHOTO.width, alignItems: 'center', paddingBottom: STEPPER_HEIGHT - STEPPER_OVERLAP },
  photo: { ...DISH_PHOTO, borderRadius: borderRadius.md, overflow: 'hidden', backgroundColor: colors.surfaceMuted },
  // Pack photos have a white ground of their own.
  packPhoto: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderLight },
  save: { position: 'absolute', top: 4, right: 4 },
  stepper: { position: 'absolute', top: DISH_PHOTO.height - STEPPER_OVERLAP },
});
