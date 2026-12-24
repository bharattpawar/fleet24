import { appStyles } from '../theme/appStyles';
import React, { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { Animated, FlatList, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { apiRequest } from '../api/client';
import { USE_MOCK_DATA, MOCK_MENUS, DEFAULT_MOCK_MENU } from '../api/mockData';
import { CartSummaryBar } from '../components/CartSummaryBar';
import { VegSwitch } from '../components/home/HomeHeader';
import { ItemGridCard } from '../components/ItemGridCard';
import { FoodMenu, type DishActions, type MenuListHandle } from '../components/menu/FoodMenu';
import { MenuSkeleton } from '../components/menu/MenuSkeleton';
import { MenuTopBar } from '../components/menu/MenuTopBar';
import { MENU_MAX_WIDTH, nameGoneAt, ShopHeader } from '../components/menu/ShopHeader';
import { MenuItemData } from '../components/MenuItemCard';
import { OutletSummary } from '../components/RestaurantCard';
import { ScreenEmptyState } from '../components/ScreenEmptyState';
import { SearchBar } from '../components/ui/SearchBar';
import { useCart } from '../context/CartContext';
import { useSection } from '../context/SectionContext';
import { useAndroidBack } from '../hooks/useAndroidBack';
import { useMenuCartActions } from '../hooks/useMenuCartActions';
import { motion } from '../theme/motion';
import { borderRadius, colors, spacing } from '../theme/tokens';
import { menuSections } from '../utils/menuSections';
import { sectionWording } from '../utils/sectionWording';

const GRID_GAP = spacing.md;
const MAX_HINTS = 5;

interface RestaurantDetailScreenProps {
  outlet: OutletSummary;
  featuredDishId?: string;
  onBack: () => void;
  onViewCart: () => void;
  onRequireAuth: () => void;
  /** Veg mode from Home: hide non-veg dishes until the customer turns it off. */
  vegOnly?: boolean;
  onToggleVegOnly?: () => void;
}

export const RestaurantDetailScreen: React.FC<RestaurantDetailScreenProps> = ({
  outlet,
  featuredDishId,
  onBack,
  onViewCart,
  vegOnly = false,
  onToggleVegOnly,
}) => {
  const insets = useSafeAreaInsets();
  const section = useSection();
  const isGrocery = section === 'grocery';
  const words = sectionWording(section);
  const { width, height } = useWindowDimensions();
  const cartState = useCart();
  const { cart, guestSync, unconfirmedAdds } = cartState;
  const [items, setItems] = useState<MenuItemData[]>([]);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [query, setQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [reload, setReload] = useState(0);
  const menu = useRef<MenuListHandle>(null);
  const grid = useRef<FlatList<MenuItemData>>(null);
  const searchInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  /** Where the search row starts in the list. */
  const [searchAt, setSearchAt] = useState(0);
  const [typing, setTyping] = useState(false);
  const [scrollY] = useState(() => new Animated.Value(0));
  const [onScroll] = useState(() => Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: motion.native }));

  useEffect(() => {
    let active = true;
    const fetchMenu = async () => {
      setIsLoading(true);
      setHasError(false);
      if (USE_MOCK_DATA) {
        setItems(MOCK_MENUS[outlet.id] || DEFAULT_MOCK_MENU);
        setIsLoading(false);
        return;
      }
      try {
        const data = await apiRequest<MenuItemData[]>(`/public/outlets/${outlet.id}/menu`);
        if (active) setItems(data);
      } catch {
        if (!active) return;
        setHasError(true);
        setItems([]);
      } finally {
        if (active) setIsLoading(false);
      }
    };
    void fetchMenu();
    return () => { active = false; };
  }, [outlet.id, reload, section]);

  const { handleAddItem, getQuantityForMenu, handleIncrement, handleDecrement } = useMenuCartActions(outlet, cartState);
  // The rows keep the same handlers for good, so a changed quantity draws one row and not the menu.
  const latest = useRef({ handleAddItem, handleIncrement, handleDecrement });
  useEffect(() => { latest.current = { handleAddItem, handleIncrement, handleDecrement }; });
  const actions = useMemo<DishActions>(() => ({
    add: item => void latest.current.handleAddItem(item),
    increment: id => latest.current.handleIncrement(id),
    decrement: id => latest.current.handleDecrement(id),
  }), []);

  useAndroidBack(() => {
    if (!query) return false;
    setQuery('');
    return true;
  });

  const term = query.trim().toLowerCase();
  const sections = useMemo(() => menuSections(items, { query, vegOnly }), [items, query, vegOnly]);
  const categories = useMemo(() => [...new Set(items.flatMap(item => item.categoryName ?? []))], [items]);
  const hints = categories.length ? categories.slice(0, MAX_HINTS) : [isGrocery ? 'items' : 'dishes'];

  const header = (
    <>
      <ShopHeader outlet={outlet} scrollY={scrollY} />
      <View style={styles.searchRow} onLayout={event => setSearchAt(Math.floor(event.nativeEvent.layout.y))}>
        <SearchBar onFocusChange={setTyping} outlined value={query} onChangeText={setQuery} hints={hints} label={words.menuSearch} inputRef={searchInput} style={styles.search} />
        {!isGrocery && onToggleVegOnly && <VegSwitch outlined on={vegOnly} onToggle={onToggleVegOnly} />}
      </View>
    </>
  );

  const emptyState = () => {
    if (hasError) return <ScreenEmptyState compact tone="error" icon="cloud-offline-outline" title={words.menuFailed} subtitle="Check your connection and try again." action="Try again" onPress={() => setReload(value => value + 1)} />;
    if (vegOnly && onToggleVegOnly && menuSections(items, { query }).length) {
      return <ScreenEmptyState compact icon="leaf-outline" title={term ? 'No veg dishes match' : 'No veg dishes here'} subtitle="Veg only is on, so other dishes are hidden." action="Show all" onPress={onToggleVegOnly} />;
    }
    if (term) return <ScreenEmptyState compact icon={words.emptyIcon} title={words.noItems} subtitle={words.noItemsHint} action="Clear search" onPress={() => setQuery('')} />;
    return <ScreenEmptyState compact icon={words.emptyIcon} title={isGrocery ? 'No items yet' : 'No dishes yet'} subtitle={`This ${words.shop} hasn’t added anything yet.`} />;
  };

  // The search row goes to the top, so that the keyboard does not cover what is found.
  const showSearch = () => {
    menu.current?.scrollTo(searchAt);
    grid.current?.scrollToOffset({ offset: searchAt, animated: true });
  };
  const onSearchOpen = useEffectEvent(showSearch);
  useEffect(() => {
    if (!typing) return;
    const frame = requestAnimationFrame(() => onSearchOpen());
    return () => cancelAnimationFrame(frame);
  }, [typing]);
  const focusSearch = () => {
    showSearch();
    searchInput.current?.focus();
  };
  const minHeight = typing || term ? height + searchAt : undefined;

  const renderGrid = () => {
    const listWidth = Math.min(width, MENU_MAX_WIDTH) - spacing.lg * 2;
    // Packs are compared side by side.
    const columns = Math.max(2, Math.floor(listWidth / 210));
    const itemWidth = Math.floor((listWidth - GRID_GAP * (columns - 1)) / columns);
    const shown = items.filter(item => (selectedCategory === 'All' || item.categoryName === selectedCategory)
      && (!term || item.name.toLowerCase().includes(term) || item.description?.toLowerCase().includes(term)));
    return (
      <Animated.FlatList<MenuItemData>
        ref={grid}
        key={columns}
        numColumns={columns}
        columnWrapperStyle={styles.gridRow}
        data={shown}
        keyExtractor={item => item.id}
        onScroll={onScroll}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[styles.gridContent, { minHeight }]}
        ListHeaderComponent={
          <>
            {header}
            {categories.length > 0 && (
              <FlatList
                horizontal
                showsHorizontalScrollIndicator={false}
                data={['All', ...categories]}
                keyExtractor={item => item}
                contentContainerStyle={styles.chips}
                renderItem={({ item }) => {
                  const selected = selectedCategory === item;
                  return (
                    <TouchableOpacity key={selected ? 'on' : 'off'} style={[styles.chip, selected && styles.chipOn]} onPress={() => setSelectedCategory(item)} accessibilityRole="button" accessibilityState={{ selected }} activeOpacity={0.7}>
                      <Text style={[styles.chipText, selected && styles.chipTextOn]}>{item}</Text>
                    </TouchableOpacity>
                  );
                }}
              />
            )}
            {shown.length > 0 && (
              <View style={styles.gridTitleRow}>
                <Text style={styles.gridTitle} accessibilityRole="header">{selectedCategory === 'All' ? words.menuTitle : selectedCategory}</Text>
                <Text style={styles.gridCount}>{shown.length} {shown.length === 1 ? 'item' : 'items'}</Text>
              </View>
            )}
          </>
        }
        ListEmptyComponent={isLoading ? <MenuSkeleton gridItemWidth={itemWidth} /> : emptyState()}
        renderItem={({ item }) => (
          <ItemGridCard
            width={itemWidth}
            item={item}
            isOutletOpen={outlet.isAcceptingOrders}
            quantityInCart={getQuantityForMenu(item.id)}
            onAdd={() => handleAddItem(item)}
            onIncrement={() => handleIncrement(item.id)}
            onDecrement={() => handleDecrement(item.id)}
          />
        )}
      />
    );
  };

  return (
    <View style={styles.container}>
      <MenuTopBar
        title={outlet.restaurantName}
        titleAt={nameGoneAt(width)}
        scrollY={scrollY}
        top={insets.top}
        backLabel={words.back}
        searchLabel={words.menuSearch}
        cartCount={cart?.itemCount ?? 0}
        onBack={onBack}
        onSearch={focusSearch}
        onViewCart={onViewCart}
      />
      <View style={styles.body}>
        {isGrocery ? renderGrid() : (
          <FoodMenu
            ref={menu}
            outletId={outlet.id}
            restaurantName={outlet.restaurantName}
            isOpen={outlet.isAcceptingOrders}
            sections={sections}
            withIndex={!term}
            featuredDishId={featuredDishId}
            getQuantity={getQuantityForMenu}
            actions={actions}
            overCartBar={Boolean(cart?.items.length || guestSync.unresolved.length || unconfirmedAdds.length)}
            header={header}
            empty={isLoading ? <MenuSkeleton /> : emptyState()}
            minHeight={minHeight}
            onScroll={onScroll}
          />
        )}
        <CartSummaryBar onPress={onViewCart} />
      </View>
    </View>
  );
};

const styles = appStyles({
  container: { flex: 1, backgroundColor: colors.background },
  body: { flex: 1 },
  searchRow: { flexDirection: 'row', gap: 10, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  search: { flex: 1 },
  gridContent: { width: '100%', maxWidth: MENU_MAX_WIDTH, alignSelf: 'center', paddingBottom: 110 },
  gridRow: { gap: GRID_GAP, marginBottom: GRID_GAP, paddingHorizontal: spacing.lg },
  chips: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.lg, borderRadius: borderRadius.full, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  chipOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  chipText: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: colors.textPrimary },
  chipTextOn: { color: colors.surface },
  gridTitleRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.md, paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  gridTitle: { flex: 1, fontSize: 20, lineHeight: 26, fontWeight: '800', letterSpacing: -0.3, color: colors.textPrimary },
  gridCount: { fontSize: 12, lineHeight: 17, fontWeight: '600', color: colors.textSecondary },
});
