import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, FlatList, Keyboard, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CartSummaryBar } from '../components/CartSummaryBar';
import { RestaurantListItem, type CardFacts } from '../components/home/HomeSections';
import { MENU_MAX_WIDTH } from '../components/menu/ShopHeader';
import { MenuSkeleton } from '../components/menu/MenuSkeleton';
import { MenuItemCard, type MenuItemData } from '../components/MenuItemCard';
import type { OutletSummary } from '../components/RestaurantCard';
import { ScreenEmptyState } from '../components/ScreenEmptyState';
import { PinnedTabs } from '../components/ui/PinnedTabs';
import { PressableScale } from '../components/ui/PressableScale';
import { SearchBar } from '../components/ui/SearchBar';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useSection } from '../context/SectionContext';
import { useFavorites } from '../hooks/useFavorites';
import { useHomeSearch, type SearchResult } from '../hooks/useHomeSearch';
import { useMenuCartActions } from '../hooks/useMenuCartActions';
import { appStyles } from '../theme/appStyles';
import { motion, useReducedMotion } from '../theme/motion';
import { borderRadius, colors, spacing } from '../theme/tokens';
import { formatEta } from '../utils/deliveryEta';
import { cuisineLine } from '../utils/homeFeed';
import { addRecent, loadRecent, saveRecent } from '../utils/recentSearches';
import { sectionWording } from '../utils/sectionWording';

const MAX_CATEGORIES = 12;
/** What the last search found, while the next one is on its way. */
const OLD_RESULTS = 0.5;
/** Android ignores a focus asked for before the screen is there. */
const FOCUS_AFTER = 60;

type Found = SearchResult['dishes'][number];
type Row = { kind: 'item'; found: Found } | { kind: 'shop'; outlet: OutletSummary };
type Tab = 'items' | 'shops';

interface SearchScreenProps {
  coordinates: string;
  hints: string[];
  categories: string[];
  vegMode: boolean;
  onToggleVeg: () => void;
  onBack: () => void;
  onSelectOutlet: (outlet: OutletSummary, dishId?: string) => void;
  onViewCart: () => void;
  onRequireAuth: () => void;
}

export function SearchScreen({ coordinates, hints, categories, vegMode, onToggleVeg, onBack, onSelectOutlet, onViewCart, onRequireAuth }: SearchScreenProps) {
  const insets = useSafeAreaInsets();
  const section = useSection();
  const words = sectionWording(section);
  const reduced = useReducedMotion();
  const { isAuthenticated } = useAuth();
  const { favoriteIds, toggleFavorite, favoritesError } = useFavorites();
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<Tab | null>(null);
  const [recent, setRecent] = useState<string[] | null>(null);
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const { search, submitSearch } = useHomeSearch(query, coordinates);

  useEffect(() => { void loadRecent(section).then(saved => setRecent(current => current ?? saved)); }, [section]);
  useEffect(() => {
    const timer = setTimeout(() => input.current?.focus(), FOCUS_AFTER);
    return () => clearTimeout(timer);
  }, []);

  const [arrival] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) { arrival.setValue(1); return; }
    const animation = Animated.timing(arrival, { toValue: 1, duration: motion.duration.micro, easing: motion.easing.out, useNativeDriver: motion.native });
    animation.start();
    return () => animation.stop();
  }, [arrival, reduced]);

  const keep = (next: string[]) => {
    setRecent(next);
    void saveRecent(section, next);
  };
  /** A search counts once something came of it, not at every letter. */
  const remember = () => { if (recent) keep(addRecent(recent, query)); };
  const searchFor = (term: string, tab: Tab | null = null) => {
    setChosen(tab);
    setQuery(term);
    Keyboard.dismiss();
  };

  const typed = query.trim().length >= 2;
  const waiting = typed && search.status !== 'done' && search.status !== 'error';
  const result = search.status === 'done' ? search.result : search.status === 'loading' ? search.previous : undefined;
  const outlets = !result ? [] : vegMode ? result.outlets.filter(outlet => result.vegByOutlet[outlet.id]?.hasVeg) : result.outlets;
  const dishes = !result ? [] : vegMode ? result.dishes.filter(({ dish }) => dish.isVeg) : result.dishes;
  // The chosen tab stays chosen while it has something to show.
  const wanted: Tab = chosen ?? (dishes.length ? 'items' : 'shops');
  const tab: Tab = (wanted === 'items' ? dishes : outlets).length ? wanted : wanted === 'items' ? 'shops' : 'items';
  const rows: Row[] = tab === 'items' ? dishes.map(found => ({ kind: 'item', found })) : outlets.map(outlet => ({ kind: 'shop', outlet }));

  const [fade] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const animation = Animated.timing(fade, { toValue: waiting ? OLD_RESULTS : 1, duration: motion.duration.micro, useNativeDriver: motion.native });
    animation.start();
    return () => animation.stop();
  }, [fade, waiting]);

  const cuisines = result?.cuisinesByOutlet;
  const menuCategories = result?.categoriesByOutlet;
  const facts = useMemo<CardFacts>(() => ({
    cuisine: id => cuisineLine(id, cuisines ?? {}, menuCategories ?? {}),
    isFavorite: id => favoriteIds.has(id),
    onToggleFavorite: id => (isAuthenticated ? void toggleFavorite(id) : onRequireAuth()),
  }), [cuisines, menuCategories, favoriteIds, isAuthenticated, toggleFavorite, onRequireAuth]);

  const open = (outlet: OutletSummary, dishId?: string) => {
    remember();
    Keyboard.dismiss();
    onSelectOutlet(outlet, dishId);
  };

  const renderResults = () => {
    if (search.status === 'error') {
      return (
        <ScreenEmptyState
          compact
          tone="error"
          icon={search.offline ? 'cloud-offline-outline' : 'alert-circle-outline'}
          title={search.offline ? 'No internet connection' : 'Search isn’t working right now'}
          subtitle={search.offline ? 'Check your network and try again.' : 'It’s not you. Please try again.'}
          action="Try again"
          onPress={submitSearch}
        />
      );
    }
    if (!result) return <MenuSkeleton />;
    if (!rows.length) {
      if (waiting) return <MenuSkeleton />;
      const hidden = vegMode && result.dishes.length + result.outlets.length > 0;
      return hidden
        ? <ScreenEmptyState compact icon="leaf-outline" title={`No veg results for “${result.query}”`} subtitle="Veg only is on, so other results are hidden." action="Show all" onPress={onToggleVeg} />
        : <ScreenEmptyState compact icon="search" title={`No results for “${result.query}”`} subtitle={`Try ${words.search.noun}`} />;
    }
    return (
      <Animated.View style={[styles.fill, { opacity: fade }]}>
        <PinnedTabs
          labels={[`${words.searchItems} (${dishes.length})`, `${words.searchShops} (${outlets.length})`]}
          selected={tab === 'items' ? 0 : 1}
          onPress={index => setChosen(index === 0 ? 'items' : 'shops')}
        />
        <FlatList
          key={tab}
          data={rows}
          keyExtractor={row => (row.kind === 'item' ? row.found.outlet.id + row.found.dish.id : row.outlet.id)}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          initialNumToRender={6}
          contentContainerStyle={styles.list}
          renderItem={({ item: row }) => row.kind === 'item'
            ? <FoundItem found={row.found} onOpen={open} onAdded={remember} />
            : <RestaurantListItem outlet={row.outlet} facts={facts} onPress={open} />}
        />
      </Animated.View>
    );
  };

  return (
    <View style={styles.screen}>
      <Animated.View style={[styles.bar, { paddingTop: insets.top + spacing.sm, transform: [{ translateY: arrival.interpolate({ inputRange: [0, 1], outputRange: [motion.distance.rise, 0] }) }] }]}>
        <PressableScale size="small" style={styles.back} onPress={onBack} accessibilityLabel="Close search">
          <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
        </PressableScale>
        <SearchBar
          outlined
          value={query}
          onChangeText={setQuery}
          onSubmit={() => { remember(); submitSearch(); }}
          hints={hints}
          label={words.search.label}
          inputRef={input}
          style={styles.field}
        />
      </Animated.View>
      {vegMode && (
        <View style={styles.veg}>
          <Text style={styles.vegText}>Veg only is on.</Text>
          <TouchableOpacity onPress={onToggleVeg} hitSlop={12} accessibilityRole="button"><Text style={styles.link}>Turn off</Text></TouchableOpacity>
        </View>
      )}
      {favoritesError ? <Text style={styles.error} accessibilityRole="alert">{favoritesError}</Text> : null}
      <View style={styles.fill}>
        {typed ? renderResults() : (
          <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={styles.start}>
            {recent?.length ? (
              <Chips title="Recent searches" icon="time-outline" names={recent} onPress={name => searchFor(name)} onClear={() => keep([])} />
            ) : null}
            {categories.length > 0 && <Chips title="Browse categories" names={categories.slice(0, MAX_CATEGORIES)} onPress={name => searchFor(name, 'shops')} />}
          </ScrollView>
        )}
        <CartSummaryBar onPress={onViewCart} />
      </View>
    </View>
  );
}

function Chips({ title, names, icon, onPress, onClear }: { title: string; names: string[]; icon?: 'time-outline'; onPress: (name: string) => void; onClear?: () => void }) {
  return (
    <View>
      <View style={styles.titleRow}>
        <Text style={styles.title} accessibilityRole="header">{title}</Text>
        {onClear && <TouchableOpacity style={styles.clear} onPress={onClear} accessibilityRole="button" accessibilityLabel="Clear recent searches"><Text style={styles.link}>Clear</Text></TouchableOpacity>}
      </View>
      <View style={styles.chips}>
        {names.map(name => (
          <TouchableOpacity key={name} style={styles.chip} onPress={() => onPress(name)} accessibilityRole="button" accessibilityLabel={`Search for ${name}`} activeOpacity={0.7}>
            {icon && <Ionicons name={icon} size={16} color={colors.textSecondary} />}
            <Text style={styles.chipText} numberOfLines={1}>{name}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

/** One dish or product, with the shop that sells it. Adding follows the same one-shop rule as the menu. */
function FoundItem({ found: { outlet, dish }, onOpen, onAdded }: { found: Found; onOpen: (outlet: OutletSummary, dishId?: string) => void; onAdded: () => void }) {
  const isFood = useSection() === 'food';
  const { handleAddItem, getQuantityForMenu, handleIncrement, handleDecrement } = useMenuCartActions(outlet, useCart());
  const item: MenuItemData = {
    id: dish.id,
    name: dish.name,
    description: null,
    basePrice: dish.effectivePrice,
    effectivePrice: dish.effectivePrice,
    finalPrice: dish.finalPrice,
    isVeg: dish.isVeg !== false,
    packSize: dish.packSize,
    imageUrl: dish.imageUrl,
    // Search only returns what can be ordered now; the shop itself may still be closed.
    effectiveIsAvailable: true,
  };
  return (
    <View style={styles.row}>
      <MenuItemCard
        item={item}
        outletId={isFood ? outlet.id : undefined}
        restaurantName={outlet.restaurantName}
        place={[outlet.restaurantName, formatEta(outlet.deliveryEta)].filter(Boolean).join(' · ')}
        isOutletOpen={outlet.isAcceptingOrders}
        quantityInCart={getQuantityForMenu(dish.id)}
        onOpen={() => onOpen(outlet, dish.id)}
        onAdd={() => { onAdded(); void handleAddItem(item); }}
        onIncrement={() => handleIncrement(dish.id)}
        onDecrement={() => handleDecrement(dish.id)}
      />
    </View>
  );
}

const styles = appStyles({
  screen: { flex: 1, backgroundColor: colors.background },
  fill: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingLeft: spacing.sm, paddingRight: spacing.lg, paddingBottom: spacing.sm, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  field: { flex: 1 },
  veg: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.lg, backgroundColor: colors.surfaceGreen },
  vegText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.textPrimary },
  link: { fontSize: 14, lineHeight: 20, fontWeight: '800', color: colors.primary },
  error: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, fontSize: 13, lineHeight: 18, color: colors.error },
  list: { width: '100%', maxWidth: MENU_MAX_WIDTH, alignSelf: 'center', paddingTop: spacing.md, paddingBottom: 110 },
  row: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  start: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: 110, gap: spacing.md },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  title: { fontSize: 16, lineHeight: 21, fontWeight: '800', color: colors.textPrimary },
  clear: { minHeight: 44, minWidth: 44, alignItems: 'flex-end', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%', minHeight: 44, paddingHorizontal: 14, borderRadius: borderRadius.full, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  chipText: { flexShrink: 1, fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textPrimary },
});
