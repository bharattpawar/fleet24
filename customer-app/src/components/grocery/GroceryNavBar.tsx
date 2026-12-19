import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../../theme/appStyles';
import { colors, spacing } from '../../theme/tokens';
import { useGroceryCart } from '../../context/GroceryCartContext';

/** Top bar of grocery screens below Home; same look as the restaurant menu's bar. */
export function GroceryNavBar({ title, onBack, onViewCart }: { title: string; onBack: () => void; onViewCart: () => void }) {
  const { cart } = useGroceryCart();
  return (
    <View style={styles.bar}>
      <TouchableOpacity onPress={onBack} style={styles.button} accessibilityRole="button" accessibilityLabel="Go back" activeOpacity={0.7}>
        <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
      </TouchableOpacity>
      <Text style={styles.title} numberOfLines={1} accessibilityRole="header">{title}</Text>
      <TouchableOpacity onPress={onViewCart} style={styles.button} accessibilityRole="button" accessibilityLabel={`View grocery cart, ${cart.itemCount} items`} activeOpacity={0.7}>
        <Ionicons name="cart-outline" size={20} color={colors.textPrimary} />
        {cart.itemCount > 0 && <View style={styles.badge}><Text style={styles.badgeText}>{Math.min(cart.itemCount, 99)}</Text></View>}
      </TouchableOpacity>
    </View>
  );
}

const styles = appStyles({
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  button: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, fontSize: 16, fontWeight: '700', color: colors.textPrimary, textAlign: 'center' },
  badge: { position: 'absolute', top: -4, right: -4, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
});
