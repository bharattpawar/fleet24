import React from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { groceryApi } from '../../api/grocery';
import { GroceryNavBar } from '../../components/grocery/GroceryNavBar';
import { GroceryProductGrid } from '../../components/grocery/GroceryProductGrid';
import { EstimateNote, GroceryLoading, GroceryMessage } from '../../components/grocery/GroceryStatus';
import { useGroceryData } from '../../hooks/useGroceryData';
import { appStyles } from '../../theme/appStyles';
import { colors, spacing } from '../../theme/tokens';

export function GroceryCategoryScreen({ categoryId, onSelectCategory, onOpenProduct, onBack, onViewCart, onRequireAuth }: {
  categoryId: string;
  onSelectCategory: (id: string) => void;
  onOpenProduct: (id: string) => void;
  onBack: () => void;
  onViewCart: () => void;
  onRequireAuth: () => void;
}) {
  const { data: categories = [] } = useGroceryData('categories', groceryApi.getCategories);
  const { data: products, isLoading, hasError, retry } = useGroceryData(`category-${categoryId}`, () => groceryApi.getProducts({ category: categoryId }));

  return (
    <View style={styles.container}>
      <GroceryNavBar title={categories.find(category => category.id === categoryId)?.name ?? 'Groceries'} onBack={onBack} onViewCart={onViewCart} />
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {categories.map(category => {
            const selected = category.id === categoryId;
            return (
              <TouchableOpacity key={category.id} style={[styles.chip, selected && styles.chipOn]} onPress={() => onSelectCategory(category.id)} accessibilityRole="button" accessibilityLabel={category.name} accessibilityState={{ selected }}>
                <Text style={[styles.chipText, selected && styles.chipTextOn]}>{category.name}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>
      {isLoading ? <GroceryLoading /> : (
        <GroceryProductGrid
          products={products ?? []}
          header={<View style={styles.note}><EstimateNote /></View>}
          empty={hasError
            ? <GroceryMessage title="Couldn’t load products" text="Please try again in a moment." onRetry={retry} />
            : <GroceryMessage title="No products here yet" text="Try another category." />}
          onOpenProduct={onOpenProduct}
          onRequireAuth={onRequireAuth}
        />
      )}
    </View>
  );
}

const styles = appStyles({
  container: { flex: 1, backgroundColor: colors.background },
  chips: { gap: 8, paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 20, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderLight },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 13, fontWeight: '700', color: colors.charcoal },
  chipTextOn: { color: '#FFFFFF' },
  note: { marginBottom: spacing.md },
});
