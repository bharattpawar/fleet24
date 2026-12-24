import React, { memo, useMemo, useRef, useState } from 'react';
import { Animated, FlatList, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAndroidBack } from '../../hooks/useAndroidBack';
import { appStyles } from '../../theme/appStyles';
import { motion, useReducedMotion } from '../../theme/motion';
import { borderRadius, colors, spacing } from '../../theme/tokens';
import { formatEta } from '../../utils/deliveryEta';
import { ALL_ITEMS, shopCategories, shopItems } from '../../utils/groceryShop';
import { sectionWording } from '../../utils/sectionWording';
import { DishSheet } from '../DishSheet';
import { ItemGridCard, itemCardHeight } from '../ItemGridCard';
import type { DishActions } from '../menu/FoodMenu';
import { MenuTopBar } from '../menu/MenuTopBar';
import { ClosedNotice, MENU_MAX_WIDTH, OfferStrip } from '../menu/ShopHeader';
import type { MenuItemData } from '../MenuItemCard';
import type { OutletSummary } from '../RestaurantCard';
import { ScreenEmptyState } from '../ScreenEmptyState';
import { CategoryRail, RAIL_WIDTH } from '../ui/CategoryRail';
import { SearchHeader } from '../ui/SearchHeader';
import { Skeleton, SkeletonGroup } from '../ui/Skeleton';

const GAP = spacing.sm;
/** Wider than this and another column fits. */
const COLUMN = 210;
const FADE_OUT = 60;
const FADE_IN = 100;
const MAX_HINTS = 5;
const words = sectionWording('grocery');

interface GroceryShopViewProps {
  outlet: OutletSummary;
  items: MenuItemData[];
  isLoading: boolean;
  /** Shown instead of the items when they could not be loaded. */
  failed?: React.ReactElement;
  /** Opened at once, for a customer who came for one item. */
  featuredItemId?: string;
  getQuantity: (itemId: string) => number;
  actions: DishActions;
  cartCount: number;
  onBack: () => void;
  onViewCart: () => void;
}

/** One grocery shop: its categories down the left side, its items in a grid. The rail filters. */
export function GroceryShopView({ outlet, items, isLoading, failed, featuredItemId, getQuantity, actions, cartCount, onBack, onViewCart }: GroceryShopViewProps) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { width, fontScale = 1 } = useWindowDimensions();
  const grid = useRef<FlatList<MenuItemData>>(null);
  const [selected, setSelected] = useState(ALL_ITEMS);
  /** The category in the grid: it follows the rail once the old items have faded out. */
  const [shown, setShown] = useState(ALL_ITEMS);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [sheet, setSheet] = useState({ id: featuredItemId, open: featuredItemId !== undefined });
  const [fade] = useState(() => new Animated.Value(1));

  const categories = useMemo(() => shopCategories(items), [items]);
  const found = useMemo(() => shopItems(items, searching ? { query } : { category: shown }), [items, query, searching, shown]);
  const sheetItem = items.find(item => item.id === sheet.id) ?? null;
  const hasRail = !searching && (isLoading || categories.length > 0);

  const gridWidth = Math.min(width - (hasRail ? RAIL_WIDTH : 0), MENU_MAX_WIDTH) - GAP * 2;
  const columns = Math.max(2, Math.floor(gridWidth / COLUMN));
  const cardWidth = Math.floor((gridWidth - GAP * (columns - 1)) / columns);
  const rowHeight = itemCardHeight(cardWidth, fontScale) + GAP;

  const showCategory = (id: string) => {
    setShown(id);
    grid.current?.scrollToOffset({ offset: 0, animated: false });
  };
  const choose = (id: string) => {
    if (id === selected) { grid.current?.scrollToOffset({ offset: 0, animated: !reduced }); return; }
    setSelected(id);
    if (reduced) { showCategory(id); return; }
    const to = (toValue: number, duration: number) => Animated.timing(fade, { toValue, duration, useNativeDriver: motion.native });
    to(0, FADE_OUT).start(({ finished }) => {
      // A second tap has taken over.
      if (!finished) return;
      showCategory(id);
      to(1, FADE_IN).start();
    });
  };
  const closeSearch = () => { setSearching(false); setQuery(''); };
  useAndroidBack(() => {
    if (!searching) return false;
    closeSearch();
    return true;
  });
  const openItem = useMemo(() => (item: MenuItemData) => setSheet({ id: item.id, open: true }), []);
  const closeItem = useMemo(() => () => setSheet(current => ({ ...current, open: false })), []);

  const facts = [formatEta(outlet.deliveryEta), typeof outlet.distanceKm === 'number' && `${outlet.distanceKm.toFixed(1)} km`].filter(Boolean).join(' · ');
  const empty = failed ?? (searching && query.trim()
    ? <ScreenEmptyState compact icon={words.emptyIcon} title={words.noItems} subtitle="Try another item name or category." action="Clear search" onPress={() => setQuery('')} />
    : <ScreenEmptyState compact icon={words.emptyIcon} title="No items yet" subtitle={`This ${words.shop} hasn’t added anything yet.`} />);

  return (
    <>
      {searching ? (
        <SearchHeader value={query} onChangeText={setQuery} hints={categories.length ? categories.slice(1, MAX_HINTS + 1).map(category => category.title) : ['items']} label={words.menuSearch} onBack={closeSearch} />
      ) : (
        <MenuTopBar
          title={outlet.restaurantName}
          subtitle={facts || outlet.address}
          top={insets.top}
          backLabel={words.back}
          searchLabel={words.menuSearch}
          cartCount={cartCount}
          onBack={onBack}
          onSearch={() => setSearching(true)}
          onViewCart={onViewCart}
        />
      )}
      {!searching && !outlet.isAcceptingOrders && <View style={styles.notice}><ClosedNotice /></View>}
      {!searching && <OfferStrip outlet={outlet} />}
      <View style={styles.shop}>
        {isLoading ? <View style={styles.gridArea}><ShopSkeleton cardWidth={cardWidth} columns={columns} /></View> : (
          <>
            {hasRail && <CategoryRail categories={categories} selected={selected} onSelect={choose} />}
            <Animated.View style={[styles.gridArea, { opacity: fade }]}>
              <FlatList<MenuItemData>
                // A list cannot change its number of columns.
                key={`${columns}:${searching}`}
                ref={grid}
                numColumns={columns}
                columnWrapperStyle={styles.row}
                data={found}
                keyExtractor={item => item.id}
                getItemLayout={(_, index) => ({ index, length: rowHeight, offset: GAP + rowHeight * index })}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                initialNumToRender={4}
                maxToRenderPerBatch={4}
                windowSize={7}
                contentContainerStyle={styles.grid}
                ListEmptyComponent={empty}
                renderItem={({ item }) => (
                  <GridItem item={item} width={cardWidth} fontScale={fontScale} isOpen={outlet.isAcceptingOrders} quantity={getQuantity(item.id)} actions={actions} onOpen={openItem} />
                )}
              />
            </Animated.View>
          </>
        )}
      </View>
      <DishSheet
        visible={sheet.open && sheetItem !== null}
        onClose={closeItem}
        item={sheetItem}
        isOutletOpen={outlet.isAcceptingOrders}
        quantityInCart={sheetItem ? getQuantity(sheetItem.id) : 0}
        onAdd={() => { if (sheetItem) actions.add(sheetItem); }}
        onIncrement={() => { if (sheetItem) actions.increment(sheetItem.id); }}
        onDecrement={() => { if (sheetItem) actions.decrement(sheetItem.id); }}
      />
    </>
  );
}

/** Drawn again only when its own quantity changes. */
const GridItem = memo(function GridItem({ item, width, fontScale, isOpen, quantity, actions, onOpen }: {
  item: MenuItemData;
  width: number;
  fontScale: number;
  isOpen: boolean;
  quantity: number;
  actions: DishActions;
  onOpen: (item: MenuItemData) => void;
}) {
  return (
    <ItemGridCard
      width={width}
      fontScale={fontScale}
      item={item}
      isOutletOpen={isOpen}
      quantityInCart={quantity}
      onOpen={() => onOpen(item)}
      onAdd={() => actions.add(item)}
      onIncrement={() => actions.increment(item.id)}
      onDecrement={() => actions.decrement(item.id)}
    />
  );
});

function ShopSkeleton({ cardWidth, columns }: { cardWidth: number; columns: number }) {
  return (
    <SkeletonGroup style={styles.skeleton}>
      <View style={styles.skeletonRail}>
        {[0, 1, 2, 3, 4].map(index => (
          <View key={index} style={styles.skeletonEntry}><Skeleton width={48} height={48} radius={24} /><Skeleton width={44} height={10} /></View>
        ))}
      </View>
      <View style={styles.skeletonGrid}>
        {Array.from({ length: columns * 3 }, (_, index) => (
          <View key={index} style={[styles.skeletonCard, { width: cardWidth }]}>
            <Skeleton height={cardWidth - 18} radius={12} />
            <Skeleton width="40%" height={10} />
            <Skeleton width="85%" height={14} />
            <Skeleton height={44} radius={borderRadius.md} />
          </View>
        ))}
      </View>
    </SkeletonGroup>
  );
}

const styles = appStyles({
  notice: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, backgroundColor: colors.surface },
  shop: { flex: 1, width: '100%', maxWidth: MENU_MAX_WIDTH + RAIL_WIDTH, alignSelf: 'center', flexDirection: 'row' },
  gridArea: { flex: 1 },
  grid: { flexGrow: 1, paddingTop: GAP, paddingBottom: 110 },
  row: { gap: GAP, paddingHorizontal: GAP, marginBottom: GAP },
  skeleton: { flexDirection: 'row' },
  skeletonRail: { width: RAIL_WIDTH, paddingTop: GAP, gap: spacing.xl, alignItems: 'center' },
  skeletonEntry: { alignItems: 'center', gap: GAP },
  skeletonGrid: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: GAP, padding: GAP },
  skeletonCard: { gap: GAP, padding: GAP, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
});
