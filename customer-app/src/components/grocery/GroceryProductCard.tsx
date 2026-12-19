import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { appStyles } from '../../theme/appStyles';
import { colors } from '../../theme/tokens';
import type { GroceryProduct } from '../../api/grocery';
import { formatEstimate } from '../../utils/groceryPrice';
import { GroceryAddControl } from './GroceryAddControl';
import { GroceryImage } from './GroceryImage';

export function GroceryProductCard({ product, width, onOpen, onRequireAuth }: {
  product: GroceryProduct;
  width: number;
  onOpen: () => void;
  onRequireAuth: () => void;
}) {
  return (
    <View style={[styles.card, { width }]}>
      <TouchableOpacity activeOpacity={0.85} onPress={onOpen} style={styles.details} accessibilityRole="button" accessibilityLabel={`View ${product.name}, ${product.unitLabel}, ${formatEstimate(product.estimatedPrice)}`}>
        <View style={styles.photo}><GroceryImage source={product.imageUrl} name={product.name} /></View>
        <Text style={styles.name} numberOfLines={2}>{product.name}</Text>
        <Text style={styles.unit}>{product.unitLabel}</Text>
        <Text style={styles.price}>{formatEstimate(product.estimatedPrice)}</Text>
      </TouchableOpacity>
      <GroceryAddControl product={product} onRequireAuth={onRequireAuth} />
    </View>
  );
}

const styles = appStyles({
  card: { backgroundColor: colors.surface, padding: 12, gap: 10, borderRadius: 20, borderWidth: 1, borderColor: colors.border, boxShadow: '0px 4px 16px rgba(25,59,44,0.04)' },
  details: { flexGrow: 1 },
  photo: { width: '100%', height: 104, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.surfaceGreen, marginBottom: 10 },
  name: { fontSize: 14, lineHeight: 19, minHeight: 38, fontWeight: '700', color: colors.textPrimary },
  unit: { fontSize: 12, lineHeight: 17, color: colors.textSecondary, marginTop: 2 },
  price: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: colors.textPrimary, marginTop: 4 },
});
