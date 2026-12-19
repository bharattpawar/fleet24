import React from 'react';
import { FlatList, useWindowDimensions } from 'react-native';
import type { GroceryProduct } from '../../api/grocery';
import { appStyles } from '../../theme/appStyles';
import { spacing } from '../../theme/tokens';
import { GroceryProductCard } from './GroceryProductCard';

const GAP = spacing.md;

export function GroceryProductGrid({ products, header, empty, onOpenProduct, onRequireAuth }: {
  products: GroceryProduct[];
  header: React.ReactElement;
  empty: React.ReactElement;
  onOpenProduct: (id: string) => void;
  onRequireAuth: () => void;
}) {
  const { width } = useWindowDimensions();
  const columns = Math.max(2, Math.floor(width / 220));
  const cardWidth = Math.floor((width - spacing.lg * 2 - GAP * (columns - 1)) / columns);
  return (
    <FlatList
      key={columns}
      numColumns={columns}
      data={products}
      keyExtractor={item => item.id}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      keyboardShouldPersistTaps="handled"
      columnWrapperStyle={styles.row}
      contentContainerStyle={styles.content}
      renderItem={({ item }) => <GroceryProductCard product={item} width={cardWidth} onOpen={() => onOpenProduct(item.id)} onRequireAuth={onRequireAuth} />}
    />
  );
}

const styles = appStyles({
  content: { flexGrow: 1, padding: spacing.lg, paddingBottom: spacing.xxxl },
  row: { gap: GAP, marginBottom: GAP },
});
