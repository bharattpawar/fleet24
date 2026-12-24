import React, { memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Animated, type FlatList, Text, View } from 'react-native';
import { appStyles } from '../../theme/appStyles';
import { useReducedMotion } from '../../theme/motion';
import { colors, spacing } from '../../theme/tokens';
import { menuEntries, type MenuEntry, type MenuSection } from '../../utils/menuSections';
import { DishSheet } from '../DishSheet';
import { MenuItemCard, type MenuItemData } from '../MenuItemCard';
import { PinnedTabs, TABS_HEIGHT, type PinnedTabsHandle } from '../ui/PinnedTabs';
import { MenuIndex } from './MenuIndex';
import { MENU_MAX_WIDTH } from './ShopHeader';

const VIEWABILITY = { itemVisiblePercentThreshold: 60 };
/** The tabs do not follow the list for this long after a jump's last step. */
const JUMP_SETTLES = 700;
/** Rows that are not drawn yet have no known place, so a jump to one goes near it and tries again. */
const JUMP_TRIES = 12;
const RETRY_AFTER = 60;
/** Landing on the same place this often means that the rows above it have stopped changing. */
const LANDINGS = 3;
/** An animated scroll is over by then. */
const SCROLL_TAKES = 450;

interface Place {
  viewOffset?: number;
  viewPosition?: number;
}

interface Jump {
  /** -1 when there is none, or the customer has taken over. */
  index: number;
  place: Place;
  /** Until then the tabs do not follow the list. */
  until: number;
  tries: number;
  landed: number;
  /** The row was not drawn yet. */
  missed: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

export interface DishActions {
  add: (item: MenuItemData) => void;
  increment: (menuItemId: string) => void;
  decrement: (menuItemId: string) => void;
}

export interface MenuListHandle {
  scrollTo: (offset: number) => void;
}

interface FoodMenuProps {
  ref?: React.Ref<MenuListHandle>;
  outletId: string;
  restaurantName: string;
  isOpen: boolean;
  sections: MenuSection[];
  /** Tabs and the Menu button; off while searching. */
  withIndex: boolean;
  /** Scrolled to, and lit up, once the menu is there. */
  featuredDishId?: string;
  getQuantity: (menuItemId: string) => number;
  /** Must keep its identity, or every row draws again. */
  actions: DishActions;
  overCartBar: boolean;
  header: React.ReactElement;
  empty: React.ReactElement;
  /** Leaves room to scroll this far however few dishes are found. */
  minHeight?: number;
  onScroll: ReturnType<typeof Animated.event>;
}

/** A restaurant's menu: every category in one list, with tabs that jump between them. */
export function FoodMenu({ ref, outletId, restaurantName, isOpen, sections, withIndex, featuredDishId, getQuantity, actions, overCartBar, header, empty, minHeight, onScroll }: FoodMenuProps) {
  const reduced = useReducedMotion();
  const list = useRef<FlatList<MenuEntry>>(null);
  const tabs = useRef<PinnedTabsHandle>(null);
  const headerHeight = useRef(0);
  const lastKey = useRef<string | undefined>(undefined);
  const jump = useRef<Jump>({ index: -1, place: {}, until: 0, tries: 0, landed: 0, missed: false });
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [dish, setDish] = useState<MenuItemData | null>(null);
  const [dishOpen, setDishOpen] = useState(false);
  const [lit, setLit] = useState<string | null>(null);

  const showTabs = withIndex && sections.length > 1;
  const entries = useMemo(() => menuEntries(sections, showTabs), [sections, showTabs]);
  const labels = useMemo(() => sections.map(({ title }) => title), [sections]);

  useEffect(() => { lastKey.current = entries[entries.length - 1]?.key; }, [entries]);
  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach(clearTimeout);
      clearTimeout(jump.current.timer);
    };
  }, []);
  useImperativeHandle(ref, () => ({ scrollTo: offset => { jump.current.index = -1; list.current?.scrollToOffset({ offset, animated: !reduced }); } }), [reduced]);

  /** Puts the row in its place without moving visibly; again if it was not drawn, or if rows above it have since been. */
  const land = useCallback((firstAfter: number) => {
    const step = (after: number) => {
      clearTimeout(jump.current.timer);
      jump.current.timer = setTimeout(() => requestAnimationFrame(() => {
        const { index, place, tries } = jump.current;
        if (index < 0 || tries >= JUMP_TRIES) return;
        jump.current.tries += 1;
        jump.current.missed = false;
        jump.current.until = Date.now() + JUMP_SETTLES;
        list.current?.scrollToIndex({ index, animated: false, ...place });
        jump.current.landed = jump.current.missed ? 0 : jump.current.landed + 1;
        if (jump.current.landed < LANDINGS) step(RETRY_AFTER);
      }), after);
    };
    step(firstAfter);
  }, []);

  const jumpTo = useCallback((index: number, animated: boolean, place: Place) => {
    jump.current = { ...jump.current, index, place, until: Date.now() + JUMP_SETTLES, tries: 0, landed: 0, missed: false };
    list.current?.scrollToIndex({ index, animated, ...place });
    land(animated && !jump.current.missed ? SCROLL_TAKES : RETRY_AFTER);
  }, [land]);

  const onScrollToIndexFailed = useCallback(({ index, averageItemLength }: { index: number; averageItemLength: number }) => {
    jump.current.missed = true;
    list.current?.scrollToOffset({ offset: headerHeight.current + averageItemLength * index, animated: false });
  }, []);

  const showSection = useCallback((section: number) => {
    const index = entries.findIndex(entry => entry.kind === 'section' && entry.section === section);
    if (index < 0) return;
    tabs.current?.setActive(section);
    jumpTo(index, !reduced, { viewOffset: TABS_HEIGHT });
  }, [entries, jumpTo, reduced]);

  const onViewableItemsChanged = useCallback(({ viewableItems }: { viewableItems: { item: MenuEntry }[] }) => {
    if (Date.now() < jump.current.until) return;
    const seen = viewableItems.map(({ item }) => item).filter(item => item.kind !== 'tabs');
    if (!seen.length) return;
    // A short last category can never reach the top, so the end of the list counts as it.
    const last = seen[seen.length - 1];
    tabs.current?.setActive((last.key === lastKey.current ? last : seen[0]).section);
  }, []);

  const featuredIndex = featuredDishId ? entries.findIndex(entry => entry.kind === 'dish' && entry.key === featuredDishId) : -1;
  const featuredSection = featuredIndex >= 0 ? (entries[featuredIndex] as { section: number }).section : 0;
  const featuredDone = useRef(false);
  useEffect(() => {
    if (featuredIndex < 0 || featuredDone.current) return;
    const timer = setTimeout(() => {
      featuredDone.current = true;
      tabs.current?.setActive(featuredSection);
      jumpTo(featuredIndex, false, { viewPosition: 0.35 });
      timers.current.push(setTimeout(() => setLit(featuredDishId ?? null), JUMP_SETTLES / 2));
    }, RETRY_AFTER);
    return () => clearTimeout(timer);
  }, [featuredDishId, featuredIndex, featuredSection, jumpTo]);

  const openDish = useCallback((item: MenuItemData) => { setDish(item); setDishOpen(true); }, []);
  const closeDish = useCallback(() => setDishOpen(false), []);

  const renderItem = ({ item: entry }: { item: MenuEntry }) => {
    if (entry.kind === 'tabs') return <PinnedTabs ref={tabs} labels={labels} onPress={showSection} />;
    if (entry.kind === 'section') return <SectionTitle title={entry.title} count={entry.count} />;
    return (
      <DishRow
        outletId={outletId}
        restaurantName={restaurantName}
        isOpen={isOpen}
        item={entry.item}
        quantity={getQuantity(entry.item.id)}
        lit={lit === entry.item.id}
        actions={actions}
        onOpen={openDish}
      />
    );
  };

  return (
    <>
      <Animated.FlatList<MenuEntry>
        ref={list}
        data={entries}
        keyExtractor={entryKey}
        renderItem={renderItem}
        // Counted with the header, which comes first.
        stickyHeaderIndices={showTabs ? STICKY_TABS : undefined}
        // React Native turns this off on Android while something is pinned. Switching it as the tabs come and go crashes the app.
        removeClippedSubviews={false}
        ListHeaderComponent={<View onLayout={event => { headerHeight.current = event.nativeEvent.layout.height; }}>{header}</View>}
        ListHeaderComponentStyle={styles.column}
        ListEmptyComponent={empty}
        contentContainerStyle={[styles.content, { minHeight }]}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onScrollBeginDrag={() => { jump.current.index = -1; jump.current.until = 0; }}
        onScrollToIndexFailed={onScrollToIndexFailed}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={VIEWABILITY}
        initialNumToRender={8}
        maxToRenderPerBatch={6}
        windowSize={7}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      />
      {showTabs && <MenuIndex sections={sections} overCartBar={overCartBar} onChoose={showSection} />}
      <DishSheet
        visible={dishOpen}
        onClose={closeDish}
        item={dish}
        outletId={outletId}
        restaurantName={restaurantName}
        isOutletOpen={isOpen}
        quantityInCart={dish ? getQuantity(dish.id) : 0}
        onAdd={() => { if (dish) actions.add(dish); }}
        onIncrement={() => { if (dish) actions.increment(dish.id); }}
        onDecrement={() => { if (dish) actions.decrement(dish.id); }}
      />
    </>
  );
}

const STICKY_TABS = [1];
const entryKey = (entry: MenuEntry) => entry.key;

function SectionTitle({ title, count }: { title: string; count: number }) {
  return (
    <View style={[styles.column, styles.section]}>
      <Text style={styles.sectionTitle} accessibilityRole="header">{title} <Text style={styles.sectionCount}>({count})</Text></Text>
    </View>
  );
}

/** Draws again only when this dish's own quantity, or the shop's state, changes. */
const DishRow = memo(function DishRow({ outletId, restaurantName, isOpen, item, quantity, lit, actions, onOpen }: {
  outletId: string;
  restaurantName: string;
  isOpen: boolean;
  item: MenuItemData;
  quantity: number;
  lit: boolean;
  actions: DishActions;
  onOpen: (item: MenuItemData) => void;
}) {
  return (
    <View style={[styles.column, styles.dish]}>
      <MenuItemCard
        outletId={outletId}
        restaurantName={restaurantName}
        item={item}
        isOutletOpen={isOpen}
        quantityInCart={quantity}
        highlight={lit}
        onOpen={() => onOpen(item)}
        onAdd={() => actions.add(item)}
        onIncrement={() => actions.increment(item.id)}
        onDecrement={() => actions.decrement(item.id)}
      />
    </View>
  );
});

const styles = appStyles({
  content: { paddingBottom: 140 },
  column: { width: '100%', maxWidth: MENU_MAX_WIDTH, alignSelf: 'center' },
  section: { paddingHorizontal: spacing.lg, paddingTop: spacing.xl, paddingBottom: spacing.md },
  sectionTitle: { fontSize: 20, lineHeight: 26, fontWeight: '800', letterSpacing: -0.3, color: colors.textPrimary },
  sectionCount: { fontSize: 14, fontWeight: '600', color: colors.textSecondary },
  dish: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
});
