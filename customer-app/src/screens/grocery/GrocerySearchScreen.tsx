import React, { useEffect, useState } from 'react';
import { TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { groceryApi } from '../../api/grocery';
import { GroceryNavBar } from '../../components/grocery/GroceryNavBar';
import { GroceryProductGrid } from '../../components/grocery/GroceryProductGrid';
import { EstimateNote, GroceryLoading, GroceryMessage } from '../../components/grocery/GroceryStatus';
import { useGroceryData } from '../../hooks/useGroceryData';
import { appStyles } from '../../theme/appStyles';
import { colors, spacing } from '../../theme/tokens';

const DEBOUNCE_MS = 300;

/** The text lives with the caller so it is still there after opening a product and going back. */
export function GrocerySearchScreen({ query, onQuery, onOpenProduct, onBack, onViewCart, onRequireAuth }: {
  query: string;
  onQuery: (text: string) => void;
  onOpenProduct: (id: string) => void;
  onBack: () => void;
  onViewCart: () => void;
  onRequireAuth: () => void;
}) {
  const text = query.trim();
  const [focused, setFocused] = useState(false);
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const { data: products, isLoading, hasError, retry } = useGroceryData(`search-${settled}`, async () => settled ? groceryApi.getProducts({ q: settled }) : []);

  return (
    <View style={styles.container}>
      <GroceryNavBar title="Search groceries" onBack={onBack} onViewCart={onViewCart} />
      <View style={[styles.searchRow, focused && styles.searchRowFocused]}>
        <Ionicons name="search" size={20} color={colors.textSecondary} />
        <TextInput
          autoFocus
          style={styles.input}
          value={query}
          onChangeText={onQuery}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder="Search for groceries"
          placeholderTextColor={colors.textSecondary}
          accessibilityLabel="Search groceries"
          returnKeyType="search"
          autoCorrect={false}
        />
        {query ? (
          <TouchableOpacity onPress={() => onQuery('')} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityRole="button" accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={20} color={colors.textSecondary} />
          </TouchableOpacity>
        ) : null}
      </View>
      {!text ? <GroceryMessage title="What do you need?" text="Type a product name, like milk or atta." />
        : isLoading || settled !== text ? <GroceryLoading /> : (
          <GroceryProductGrid
            products={products ?? []}
            header={<View style={styles.note}><EstimateNote /></View>}
            empty={hasError
              ? <GroceryMessage title="Couldn’t search groceries" text="Please try again in a moment." onRetry={retry} />
              : <GroceryMessage title="No matching products" text="Try another product name." />}
            onOpenProduct={onOpenProduct}
            onRequireAuth={onRequireAuth}
          />
        )}
    </View>
  );
}

const styles = appStyles({
  container: { flex: 1, backgroundColor: colors.background },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 48, marginHorizontal: spacing.lg, marginTop: spacing.md, paddingHorizontal: 16, borderRadius: 22, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  searchRowFocused: { borderWidth: 2, borderColor: colors.primary, paddingHorizontal: 15 },
  // The whole row shows focus, so the browser's own outline is not needed.
  input: { flex: 1, minWidth: 0, height: '100%', fontSize: 14, fontFamily: 'HomeRegular', color: colors.charcoal, outlineStyle: 'none' } as object,
  note: { marginBottom: spacing.md },
});
