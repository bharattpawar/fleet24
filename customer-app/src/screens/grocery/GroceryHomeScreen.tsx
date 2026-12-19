import React from 'react';
import { ScrollView, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GROCERY_USE_SAMPLE_DATA, groceryApi } from '../../api/grocery';
import { GroceryImage } from '../../components/grocery/GroceryImage';
import { GroceryProductCard } from '../../components/grocery/GroceryProductCard';
import { EstimateNote, GroceryLoading, GroceryMessage } from '../../components/grocery/GroceryStatus';
import { useGroceryData } from '../../hooks/useGroceryData';
import { appStyles } from '../../theme/appStyles';
import { headerGradient, home } from '../../theme/homeTheme';
import { colors, spacing } from '../../theme/tokens';

export function GroceryHomeScreen({ onOpenCategory, onOpenProduct, onOpenSearch, onRequireAuth }: {
  onOpenCategory: (id: string) => void;
  onOpenProduct: (id: string) => void;
  onOpenSearch: () => void;
  onRequireAuth: () => void;
}) {
  const { width } = useWindowDimensions();
  const { data, isLoading, hasError, retry } = useGroceryData('home', groceryApi.getHome);
  const columns = width >= 600 ? 8 : 4;
  const tileWidth = Math.floor((width - spacing.lg * 2 - 10 * (columns - 1)) / columns);

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.hero}>
        <Text style={styles.heroTitle} accessibilityRole="header">Groceries from shops near you</Text>
        <TouchableOpacity style={styles.search} onPress={onOpenSearch} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Search groceries">
          <Ionicons name="search" size={20} color={home.muted} />
          <Text style={styles.searchText}>Search for groceries</Text>
        </TouchableOpacity>
      </View>

      {isLoading ? <GroceryLoading /> : hasError || !data ? (
        <GroceryMessage title="Couldn’t load groceries" text="Please try again in a moment." onRetry={retry} />
      ) : (
        <>
          <View style={styles.notes}>
            {GROCERY_USE_SAMPLE_DATA && <Text style={styles.sample}>Preview with sample products. You can’t order these yet.</Text>}
            <EstimateNote />
          </View>

          <Text style={styles.blockTitle} accessibilityRole="header">Shop by category</Text>
          <View style={styles.categories}>
            {data.categories.map(category => (
              <TouchableOpacity key={category.id} style={[styles.category, { width: tileWidth }]} onPress={() => onOpenCategory(category.id)} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={category.name}>
                <View style={styles.categoryPhoto}><GroceryImage source={category.imageUrl} name={category.name} iconSize={28} /></View>
                <Text style={styles.categoryName} numberOfLines={2}>{category.name}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {data.sections.filter(section => section.products.length > 0).map(section => (
            <View key={section.id}>
              <Text style={styles.blockTitle} accessibilityRole="header">{section.title}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail}>
                {section.products.map(product => (
                  <GroceryProductCard key={product.id} product={product} width={160} onOpen={() => onOpenProduct(product.id)} onRequireAuth={onRequireAuth} />
                ))}
              </ScrollView>
            </View>
          ))}
        </>
      )}
    </ScrollView>
  );
}

const styles = appStyles({
  container: { flex: 1, backgroundColor: home.page },
  content: { flexGrow: 1, paddingBottom: spacing.xxxl },
  hero: { backgroundColor: home.headerMid, backgroundImage: headerGradient, borderBottomLeftRadius: 20, borderBottomRightRadius: 20, paddingHorizontal: spacing.lg, paddingTop: 10, paddingBottom: 18, gap: 14 },
  heroTitle: { color: home.onHeader, fontSize: 23, lineHeight: 30, fontWeight: '800', letterSpacing: -0.6 },
  search: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, borderRadius: home.radius, backgroundColor: home.sheet },
  searchText: { color: home.muted, fontSize: 14 },
  notes: { gap: 8, marginHorizontal: spacing.lg, marginTop: 16 },
  sample: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.accentLight, color: '#8C3A1C', fontSize: 12, lineHeight: 17, fontWeight: '600' },
  blockTitle: { color: home.ink, fontSize: 17, fontWeight: '800', letterSpacing: -0.3, marginHorizontal: spacing.lg, marginTop: 24, marginBottom: 12 },
  categories: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, rowGap: 16, paddingHorizontal: spacing.lg },
  category: { alignItems: 'center' },
  categoryPhoto: { width: '100%', height: 72, borderRadius: home.radius, overflow: 'hidden', backgroundColor: home.accentSoft },
  categoryName: { color: home.ink, fontSize: 12, lineHeight: 16, fontWeight: '600', textAlign: 'center', marginTop: 6 },
  rail: { gap: 12, paddingHorizontal: spacing.lg, paddingBottom: 6 },
});
