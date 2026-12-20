import React from 'react';
import { ScrollView, Text, View } from 'react-native';
import { ApiError } from '../../api/client';
import { groceryApi } from '../../api/grocery';
import { GroceryAddControl } from '../../components/grocery/GroceryAddControl';
import { GroceryImage } from '../../components/grocery/GroceryImage';
import { GroceryNavBar } from '../../components/grocery/GroceryNavBar';
import { GroceryLoading, GroceryMessage } from '../../components/grocery/GroceryStatus';
import { useGroceryData } from '../../hooks/useGroceryData';
import { appStyles } from '../../theme/appStyles';
import { colors, spacing } from '../../theme/tokens';
import { formatPrice } from '../../utils/groceryPrice';

export function GroceryProductScreen({ productId, onBack, onViewCart, onRequireAuth }: {
  productId: string;
  onBack: () => void;
  onViewCart: () => void;
  onRequireAuth: () => void;
}) {
  const { data: product, error, isLoading, retry } = useGroceryData(`product-${productId}`, () => groceryApi.getProduct(productId));

  // The server answers 404 for an unknown product and 400 for an id it cannot read.
  const isMissing = error instanceof ApiError && (error.statusCode === 404 || error.statusCode === 400);

  return (
    <View style={styles.container}>
      <GroceryNavBar title="Product details" onBack={onBack} onViewCart={onViewCart} />
      {isLoading ? <GroceryLoading /> : isMissing ? (
        <GroceryMessage title="Product not found" text="It may no longer be sold here." />
      ) : !product ? (
        <GroceryMessage title="Couldn’t load this product" text="Please try again in a moment." onRetry={retry} />
      ) : (
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.card}>
            <View style={styles.photo}><GroceryImage source={product.imageUrl} name={product.name} iconSize={72} /></View>
            <View style={styles.info}>
              <Text style={styles.name} accessibilityRole="header">{product.name}</Text>
              <Text style={styles.unit}>{product.unitLabel}</Text>
              <View style={styles.buyRow}>
                <Text style={styles.price}>{formatPrice(product.price)}</Text>
                <View style={styles.control}><GroceryAddControl product={product} onRequireAuth={onRequireAuth} /></View>
              </View>
            </View>
          </View>
          {product.description ? (
            <View style={styles.about}>
              <Text style={styles.aboutTitle} accessibilityRole="header">About this product</Text>
              <Text style={styles.aboutText}>{product.description}</Text>
            </View>
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

const styles = appStyles({
  container: { flex: 1, backgroundColor: colors.background },
  content: { width: '100%', maxWidth: 720, alignSelf: 'center', padding: spacing.lg, paddingBottom: spacing.xxxl, gap: 14 },
  card: { backgroundColor: colors.surface, borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: colors.borderLight },
  photo: { width: '100%', height: 240, backgroundColor: colors.surfaceGreen },
  info: { padding: 20 },
  name: { fontSize: 23, lineHeight: 30, fontWeight: '800', letterSpacing: -0.4, color: colors.textPrimary },
  unit: { fontSize: 14, lineHeight: 20, color: colors.textSecondary, marginTop: 4 },
  buyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 16 },
  price: { fontSize: 19, lineHeight: 26, fontWeight: '800', color: colors.textPrimary },
  control: { width: 120 },
  about: { backgroundColor: colors.surface, borderRadius: 20, padding: 18, borderWidth: 1, borderColor: colors.borderLight, gap: 6 },
  aboutTitle: { fontSize: 16, fontWeight: '800', color: colors.textPrimary },
  aboutText: { fontSize: 14, lineHeight: 21, color: colors.textSecondary },
});
