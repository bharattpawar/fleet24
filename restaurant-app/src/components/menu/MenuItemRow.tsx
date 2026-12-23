import React, { useState } from 'react';
import { ActivityIndicator, Image, Switch, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../../theme/appStyles';
import { borderRadius, colors, LARGE_TEXT, spacing } from '../../theme/tokens';
import { MenuItem } from '../../types';
import { discountedPrice, dishDiscountBadge } from '../../utils/dishDiscount';
import { VegMark } from './VegMark';

interface MenuItemRowProps {
  item: MenuItem;
  grocery: boolean;
  noPhotoLabel: string;
  /** Hidden from people who may not change the menu. */
  onEdit?: () => void;
  onToggle: () => void;
  toggling: boolean;
  toggleDisabled: boolean;
  error?: string;
}

const rupees = (value: number | string) => `₹${Number(value)}`;

/** Tap the row to edit; the switch on its right is its own target. */
export function MenuItemRow({ item, grocery, noPhotoLabel, onEdit, onToggle, toggling, toggleDisabled, error }: MenuItemRowProps) {
  // With very large text the name needs the room more than the photo does.
  const showPhoto = useWindowDimensions().fontScale < LARGE_TEXT;
  const saved = item.effectiveIsAvailable ?? item.isAvailable;
  // The switch moves at once. If the server says no, the lock ends and it slides back.
  const available = toggling ? !saved : saved;
  const price = item.effectivePrice ?? item.basePrice ?? item.price ?? 0;
  const badge = dishDiscountBadge(item.discountType, item.discountValue);
  const customerPays = badge ? item.finalPrice ?? discountedPrice(Number(price), item.discountType!, Number(item.discountValue)) : price;
  const outletPrice = item.isOverridden && item.basePrice != null && Number(item.effectivePrice) !== Number(item.basePrice);

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <TouchableOpacity
          style={styles.main}
          onPress={onEdit}
          disabled={!onEdit}
          activeOpacity={0.7}
          accessibilityRole={onEdit ? 'button' : 'text'}
          accessibilityLabel={`${onEdit ? 'Edit ' : ''}${item.name}, ${rupees(customerPays)}`}
        >
          {showPhoto && (
            <View style={!available && styles.soldOut}>
              <Photo key={item.imageUrl} uri={item.imageUrl} grocery={grocery} label={noPhotoLabel} />
            </View>
          )}
          <View style={styles.words}>
            <View style={styles.nameRow}>
              <View style={styles.mark}><VegMark veg={item.isVeg} /></View>
              <Text style={styles.name} numberOfLines={2}>{item.name}</Text>
            </View>
            {grocery && item.packSize ? <Text style={styles.quiet}>{item.packSize}</Text> : null}
            <View style={styles.priceRow}>
              <Text style={styles.price}>{rupees(customerPays)}</Text>
              {badge && <Text style={styles.oldPrice}>{rupees(price)}</Text>}
              {badge && <Text style={styles.discount}>{badge}</Text>}
            </View>
            {outletPrice && <Text style={styles.quiet}>{`Only at this outlet. Usual price ${rupees(item.basePrice!)}`}</Text>}
          </View>
        </TouchableOpacity>
        <View style={styles.stock}>
          <Switch
            accessibilityLabel={`${item.name} is available`}
            value={available}
            onValueChange={onToggle}
            disabled={toggleDisabled}
            trackColor={{ false: colors.offline, true: colors.primary }}
            thumbColor={colors.textWhite}
          />
          <View style={styles.stockWord}>
            {toggling && <ActivityIndicator size="small" color={colors.textSecondary} style={styles.spinner} />}
            <Text style={[styles.stockText, !available && styles.stockTextOut]} maxFontSizeMultiplier={1.3}>{available ? 'Available' : 'Sold out'}</Text>
          </View>
        </View>
      </View>
      {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    </View>
  );
}

function Photo({ uri, grocery, label }: { uri?: string | null; grocery: boolean; label: string }) {
  const [failed, setFailed] = useState(false);
  if (uri && !failed) return <Image source={{ uri }} style={styles.photo} onError={() => setFailed(true)} accessibilityIgnoresInvertColors />;
  return (
    <View style={[styles.photo, styles.noPhoto]} accessibilityLabel={label}>
      <Ionicons name={grocery ? 'basket-outline' : 'restaurant-outline'} size={24} color={colors.textSecondary} />
    </View>
  );
}

const styles = appStyles({
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: borderRadius.lg, backgroundColor: colors.surface },
  row: { flexDirection: 'row', alignItems: 'center' },
  main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md },
  soldOut: { opacity: 0.5 },
  photo: { width: 64, height: 64, borderRadius: borderRadius.md, backgroundColor: colors.surfaceMuted },
  noPhoto: { alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, minWidth: 0, gap: 2 },
  nameRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  mark: { height: 21, justifyContent: 'center' },
  name: { flex: 1, fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.textPrimary },
  quiet: { fontSize: 13, lineHeight: 18, color: colors.textSecondary },
  priceRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 6 },
  price: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.textPrimary },
  oldPrice: { fontSize: 13, lineHeight: 18, color: colors.textSecondary, textDecorationLine: 'line-through' },
  discount: { fontSize: 13, lineHeight: 18, fontWeight: '800', color: colors.accentText },
  stock: { minWidth: 84, minHeight: 64, alignItems: 'center', justifyContent: 'center', gap: 2, paddingRight: spacing.md },
  stockWord: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  spinner: { transform: [{ scale: 0.7 }] },
  stockText: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.primary },
  stockTextOut: { color: colors.textSecondary },
  error: { paddingHorizontal: spacing.md, paddingBottom: spacing.md, fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.rejectedDark },
});
