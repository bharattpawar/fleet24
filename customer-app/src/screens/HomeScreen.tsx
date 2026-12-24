import { appStyles } from '../theme/appStyles';
import React, { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, AppState, FlatList, RefreshControl, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { cuisineCategories, normalizeCategory } from '../utils/homeCategories';
import { useDeliveryLocation, useServiceAreas } from '../context/DeliveryLocationContext';
import { ApiError, apiRequest } from '../api/client';
import { preferenceStorage } from '../api/storage';
import { onlySection, withSection } from '../api/section';
import { useSection } from '../context/SectionContext';
import { sectionWording } from '../utils/sectionWording';
import type { OutletSummary } from '../components/RestaurantCard';
import { USE_MOCK_DATA, MOCK_OUTLETS, MOCK_MENUS, DEFAULT_MOCK_MENU } from '../api/mockData';
import { useAuth } from '../context/AuthContext';
import { CartSummaryBar } from '../components/CartSummaryBar';
import { AddressSelectionModal, Address } from '../components/AddressSelectionModal';
import { Button } from '../components/Button';
import { ScreenEmptyState } from '../components/ScreenEmptyState';
import { BANNER_HEIGHT, BannerCarousel, LocationRow, PINNED_HEIGHT, PinnedSearch, PromoTiles, SearchRow, ShortcutRow } from '../components/home/HomeHeader';
import { CategoryTiles } from '../components/home/CategoryTiles';
import { HomeSkeleton } from '../components/home/HomeSkeleton';
import {
  CardFacts, CuisineCircles, CuratedRow, DealRail, OfferRail, RestaurantListItem,
} from '../components/home/HomeSections';
import {
  FeedAction, FeedSection, FeedShortcut, VegFacts,
  DEFAULT_SEARCH_HINT, cuisineLine, liveShortcuts, railOutlets, restaurantTabs, searchHints, vegOutlets,
} from '../utils/homeFeed';
import { useFavorites } from '../hooks/useFavorites';
import { useAndroidBack } from '../hooks/useAndroidBack';
import { useIsActive } from '../navigation/LayerStack';
import { fallbackArt } from '../utils/imageRef';
import { home, headerGradient } from '../theme/homeTheme';
import { restaurantColumns } from '../theme/homeLayout';
import { motion, useReducedMotion } from '../theme/motion';
import { colors } from '../theme/tokens';

/** What the search screen takes over from Home. */
export interface SearchEntry {
  /** The delivery place as a query string, or nothing. */
  coordinates: string;
  hints: string[];
  /** Categories sold near this address, the most common first. */
  categories: string[];
}

interface HomeScreenProps {
  onSelectOutlet: (outlet: OutletSummary, dishId?: string) => void;
  onViewCart?: () => void;
  onRequireAuth?: () => void;
  onOpenProfile?: () => void;
  onOpenOrders?: () => void;
  onOpenSearch: (search: SearchEntry) => void;
  navigationRequest?: { action: FeedShortcut["action"]; sequence: number };
  /** Veg mode lives in the app so restaurant menus follow it too. */
  vegMode?: boolean;
  onToggleVeg?: () => void;
}

interface HomeFeed {
  outlets: OutletSummary[];
  sections: FeedSection[];
  categoriesByOutlet?: Record<string, string[]>;
  vegByOutlet?: Record<string, VegFacts>;
  cuisinesByOutlet?: Record<string, string[]>;
}

/** Home stays mounted, so it refreshes itself once it is this old. */
const STALE_MS = 5 * 60 * 1000;
/** Scrolled less than this still counts as being at the top. */
const TOP = 24;
/** Content that replaces a skeleton or another filter's rows. */
const CONTENT_FADE = 150;
const NO_OUTLETS: OutletSummary[] = [];
/** Whether Home last had a banner, so that its place is held while loading. */
const BANNER_KEY = 'fleet24_home_banner';
const outletKey = (outlet: OutletSummary) => outlet.id;

/** The first rows rise into place once per app start. */
let entrancePlayed = false;

export const HomeScreen: React.FC<HomeScreenProps> = ({
  onSelectOutlet,
  onViewCart,
  onRequireAuth,
  onOpenProfile,
  onOpenOrders,
  onOpenSearch,
  navigationRequest,
  vegMode = false,
  onToggleVeg,
}) => {
  const section = useSection();
  const isGrocery = section === 'grocery';
  const words = sectionWording(section);
  const { width } = useWindowDimensions();
  const columns = restaurantColumns(width);
  const gridCardWidth = Math.floor((width - home.gutter * 2 - (columns - 1) * 16) / columns);
  const serviceAreas = useServiceAreas();
  const { user, isAuthenticated } = useAuth();
  const { addresses, location, selectedAddress, isLoading: isLocationLoading, selectAddress, addAddress, updateAddress } = useDeliveryLocation();
  const { favoriteIds, loadedIds, toggleFavorite, favoritesError } = useFavorites();

  const [feed, setFeed] = useState<HomeFeed>({ outlets: [], sections: [] });
  /** Why the last load failed. What was on screen stays there. */
  const [failure, setFailure] = useState<'offline' | 'server' | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [openOnly, setOpenOnly] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [categoryOutlets, setCategoryOutlets] = useState<string[] | null>(null);
  const [categoryLabel, setCategoryLabel] = useState('');
  const [favouritesOnly, setFavouritesOnly] = useState(false);
  /** Chosen tab of each rail, by its place in the feed. */
  const [railTabs, setRailTabs] = useState<Record<number, number>>({});
  const [selectedShortcut, setSelectedShortcut] = useState(0);
  const [isAddressModalVisible, setIsAddressModalVisible] = useState(false);

  // A heart tapped in the list must not push the list down, so the favourites row follows on the next load or visit.
  const [rowFavourites, setRowFavourites] = useState(loadedIds);
  const latestFavourites = useRef(favoriteIds);
  useEffect(() => { latestFavourites.current = favoriteIds; }, [favoriteIds]);
  useEffect(() => { void Promise.resolve().then(() => setRowFavourites(loadedIds)); }, [loadedIds]);

  const [expectBanner, setExpectBanner] = useState(false);
  useEffect(() => { void preferenceStorage.get(BANNER_KEY).then(saved => setExpectBanner(saved === '1')); }, []);

  const list = useRef<FlatList<OutletSummary>>(null);
  // Positions of the sections a tap can scroll to; the last two are inside the body.
  const bodyY = useRef(0);
  const railY = useRef(0);
  const listY = useRef(0);
  const [searchY, setSearchY] = useState(Number.MAX_SAFE_INTEGER / 2);

  const notServiceable = location?.kind === 'address' && location.address.isServiceable === false;
  const coordinates = location?.latitude && location?.longitude
    ? '?latitude=' + encodeURIComponent(location.latitude) + '&longitude=' + encodeURIComponent(location.longitude)
    : '';

  // Newest request wins: location changes can overlap.
  const requestVersion = useRef(0);
  const [loadedCoordinates, setLoadedCoordinates] = useState<string>();
  const loadedAt = useRef(0);
  /** `quiet` keeps what is on screen when the refresh fails. */
  const fetchFeed = useCallback(async (quiet = false) => {
    const version = ++requestVersion.current;
    try {
      const next: HomeFeed = USE_MOCK_DATA
        ? {
            outlets: onlySection(MOCK_OUTLETS, section),
            sections: [],
            categoriesByOutlet: Object.fromEntries(MOCK_OUTLETS.map(o => [o.id, (MOCK_MENUS[o.id] ?? DEFAULT_MOCK_MENU).flatMap(item => item.categoryName ? [item.categoryName] : [])])),
          }
        : await apiRequest<HomeFeed>(withSection('/public/customer-home' + coordinates, section))
            .catch(async () => ({ outlets: await apiRequest<OutletSummary[]>(withSection('/public/outlets' + coordinates, section)), sections: [] }));
      if (version !== requestVersion.current) return;
      // Banners, rails and cuisines are published for food; Grocery is the plain list of shops.
      setFeed(isGrocery ? { ...next, outlets: onlySection(next.outlets, section), sections: [] } : next);
      setRowFavourites(latestFavourites.current);
      if (!isGrocery) {
        const hasBanner = next.sections.some(s => s.kind === 'banner');
        setExpectBanner(hasBanner);
        void preferenceStorage.set(BANNER_KEY, hasBanner ? '1' : '0');
      }
      setFailure(null);
      loadedAt.current = Date.now();
    } catch (error) {
      if (version !== requestVersion.current || quiet) return;
      setFailure(error instanceof ApiError && error.statusCode === 0 ? 'offline' : 'server');
      // Nothing was loaded for this address yet: do not show another address's restaurants.
      if (!loadedAt.current) setFeed({ outlets: [], sections: [] });
    } finally {
      if (version === requestVersion.current) {
        setLoadedCoordinates(coordinates);
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [coordinates, section, isGrocery]);

  const scrollY = useRef(0);
  useEffect(() => {
    // Another address: a new list, from the top.
    loadedAt.current = 0;
    scrollY.current = 0;
    list.current?.scrollToOffset({ offset: 0, animated: false });
    void Promise.resolve().then(() => fetchFeed());
    const versions = requestVersion;
    return () => { versions.current++; };
  }, [fetchFeed]);

  const isActive = useIsActive();
  useEffect(() => {
    if (!isActive) return;
    void Promise.resolve().then(() => setRowFavourites(latestFavourites.current));
    const refreshIfOld = () => {
      if (loadedAt.current && Date.now() - loadedAt.current > STALE_MS) void fetchFeed(true);
    };
    refreshIfOld();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') refreshIfOld(); });
    return () => subscription.remove();
  }, [isActive, fetchFeed]);

  const { outlets, sections } = feed;
  const categoriesByOutlet = feed.categoriesByOutlet ?? {};
  const vegByOutlet = feed.vegByOutlet ?? {};
  const loading = isLoading || loadedCoordinates !== coordinates;
  const hasContent = outlets.length > 0 || sections.length > 0;

  // ---- derived content
  const shortcuts = isGrocery ? [] : liveShortcuts(sections);
  const hints = isGrocery ? ['items & shops'] : searchHints(sections);
  const banners = sections.filter(s => s.kind === 'banner');
  const categorySections = sections.filter(s => s.kind === 'category');
  const categories = cuisineCategories(categoriesByOutlet);

  const baseOutlets = vegMode && feed.vegByOutlet ? vegOutlets(outlets, vegByOutlet) : outlets;
  const activeCategory = categories.some(c => c.id === selectedCategory) ? selectedCategory : 'all';
  let listOutlets = categoryOutlets ? baseOutlets.filter(o => categoryOutlets.includes(o.id)) : baseOutlets;
  if (activeCategory !== 'all') {
    listOutlets = listOutlets.filter(o => categoriesByOutlet[o.id]?.some(name => `category:${normalizeCategory(name)}` === activeCategory));
  }
  if (favouritesOnly) listOutlets = listOutlets.filter(o => favoriteIds.has(o.id));
  if (openOnly) listOutlets = listOutlets.filter(o => o.isAcceptingOrders);
  listOutlets = [...listOutlets].sort((a, b) => Number(b.isAcceptingOrders) - Number(a.isAcceptingOrders));
  const favourites = baseOutlets.filter(o => rowFavourites.has(o.id));

  // Rows are memoised, so what they are given must not change on every render.
  const handlers = useRef({ onSelectOutlet, onRequireAuth });
  useEffect(() => { handlers.current = { onSelectOutlet, onRequireAuth }; });
  const openOutlet = useCallback((outlet: OutletSummary, dishId?: string) => handlers.current.onSelectOutlet(outlet, dishId), []);
  const openFromList = useCallback((outlet: OutletSummary) => openOutlet(outlet), [openOutlet]);
  const facts = useMemo<CardFacts>(() => ({
    cuisine: id => cuisineLine(id, feed.cuisinesByOutlet ?? {}, feed.categoriesByOutlet ?? {}),
    isFavorite: id => favoriteIds.has(id),
    onToggleFavorite: id => (isAuthenticated ? void toggleFavorite(id) : handlers.current.onRequireAuth?.()),
  }), [feed.cuisinesByOutlet, feed.categoriesByOutlet, favoriteIds, isAuthenticated, toggleFavorite]);

  // ---- actions
  const clearFilters = () => {
    setCategoryOutlets(null);
    setSelectedCategory('all');
    setCategoryLabel('');
    setFavouritesOnly(false);
  };
  /** `y` is inside the body. Leaves room for the pinned search. */
  const scrollToBody = (y: number) => list.current?.scrollToOffset({ offset: Math.max(0, bodyY.current + y - PINNED_HEIGHT - 8), animated: true });

  const handleAction = (action: FeedAction) => {
    if (action.type === 'outlet') onSelectOutlet(action.outlet, action.dishId);
    else if (action.type === 'outlets') {
      setSelectedCategory('all');
      setFavouritesOnly(false);
      setCategoryOutlets(action.outletIds);
      setCategoryLabel(action.label);
      scrollToBody(listY.current);
    }
  };

  const handleCategory = (id: string, label: string) => {
    setCategoryOutlets(null);
    setFavouritesOnly(false);
    setSelectedCategory(id);
    setCategoryLabel(label);
    scrollToBody(listY.current);
  };

  const handleShortcut = (shortcut: FeedShortcut, index: number) => {
    switch (shortcut.action) {
      case 'food':
        setSelectedShortcut(index);
        clearFilters();
        list.current?.scrollToOffset({ offset: 0, animated: true });
        break;
      case 'offers':
      case 'fast': {
        setSelectedShortcut(index);
        const rail = sections.findIndex(s => s.kind === 'rail');
        const tab = rail < 0 ? -1 : restaurantTabs(sections[rail].tabs).findIndex(t => t.filter.startsWith(shortcut.action));
        if (tab >= 0) {
          setRailTabs(current => ({ ...current, [rail]: tab }));
          scrollToBody(railY.current);
        } else {
          handleAction({ type: 'outlets', outletIds: railOutlets(baseOutlets, shortcut.action, baseOutlets.length).map(o => o.id), label: shortcut.title });
        }
        break;
      }
      case 'veg':
        onToggleVeg?.();
        setSelectedShortcut(vegMode ? 0 : index);
        break;
      case 'favourites':
        if (!isAuthenticated) { onRequireAuth?.(); break; }
        setSelectedShortcut(index);
        setFavouritesOnly(true);
        scrollToBody(listY.current);
        break;
      case 'orders':
        onOpenOrders?.();
        break;
      case 'profile':
        if (isAuthenticated) onOpenProfile?.(); else onRequireAuth?.();
        break;
    }
  };

  // The pinned search follows the scroll position on the native side; JavaScript only notes the offset.
  const [scrollPosition] = useState(() => new Animated.Value(0));
  const [onScroll] = useState(() => Animated.event(
    [{ nativeEvent: { contentOffset: { y: scrollPosition } } }],
    { useNativeDriver: motion.native },
  ));
  useEffect(() => {
    const id = scrollPosition.addListener(({ value }) => { scrollY.current = value; });
    return () => scrollPosition.removeListener(id);
  }, [scrollPosition]);
  const openSearch = () => onOpenSearch({ coordinates, hints, categories: categories.map(category => category.name) });
  useAndroidBack(() => {
    if (scrollY.current > TOP) {
      scrollY.current = 0;
      list.current?.scrollToOffset({ offset: 0, animated: true });
      return true;
    }
    return false;
  });

  const navigateFromBar = useEffectEvent(() => {
    if (navigationRequest) handleShortcut({ title: '', image: '', action: navigationRequest.action }, 0);
  });
  useEffect(() => {
    if (navigationRequest) void Promise.resolve().then(() => navigateFromBar());
  }, [navigationRequest]);

  const openAddressPicker = () => {
    // Saved addresses need an account; signed-out users browse a service area.
    if (!isAuthenticated) {
      onRequireAuth?.();
      return;
    }
    setIsAddressModalVisible(true);
  };

  const onRefresh = () => {
    setIsRefreshing(true);
    void fetchFeed();
  };

  const filterName = favouritesOnly ? 'Favourites' : categoryLabel || categories.find(c => c.id === activeCategory)?.name || '';
  const filterActive = favouritesOnly || Boolean(categoryOutlets) || activeCategory !== 'all';

  // Another filter: the list below fades through instead of jumping.
  const listKey = [loading, activeCategory, categoryOutlets?.join(), favouritesOnly, openOnly, vegMode].join('|');
  const [listFade] = useState(() => new Animated.Value(1));
  const shownKey = useRef(listKey);
  useLayoutEffect(() => {
    if (shownKey.current === listKey) return;
    shownKey.current = listKey;
    listFade.setValue(0);
    Animated.timing(listFade, { toValue: 1, duration: CONTENT_FADE, useNativeDriver: motion.native }).start();
  }, [listKey, listFade]);

  const [playEntrance] = useState(() => !entrancePlayed);
  useEffect(() => { if (!loading && hasContent) entrancePlayed = true; }, [loading, hasContent]);

  const columnWidth = columns > 1 ? gridCardWidth : undefined;
  const renderItem = useCallback(({ item, index }: { item: OutletSummary; index: number }) => (
    <Animated.View style={{ opacity: listFade }}>
      <RiseIn index={index} play={playEntrance}>
        <RestaurantListItem outlet={item} width={columnWidth} facts={facts} onPress={openFromList} />
      </RiseIn>
    </Animated.View>
  ), [columnWidth, facts, openFromList, listFade, playEntrance]);

  const toggleVeg = isGrocery ? undefined : () => onToggleVeg?.();
  const firstRail = sections.findIndex(s => s.kind === 'rail');
  const failed = failure !== null && !hasContent;
  /** No restaurants at all here: one message says so, without a title and filters for an empty list. */
  const nothingHere = outlets.length === 0;

  const renderAdminSection = (section: FeedSection, index: number) => {
    switch (section.kind) {
      case 'tiles':
        return <PromoTiles key={index} section={section} onAction={handleAction} />;
      case 'rail':
        return (
          <View key={index} onLayout={index === firstRail ? e => { railY.current = e.nativeEvent.layout.y; } : undefined}>
            <OfferRail
              section={section}
              outlets={baseOutlets}
              facts={facts}
              onSelectOutlet={openFromList}
              active={railTabs[index] ?? 0}
              onChange={tab => setRailTabs(current => ({ ...current, [index]: tab }))}
            />
          </View>
        );
      case 'row': {
        const cards = vegMode
          ? section.cards.filter(card => (card.dish ? card.dish.isVeg !== false : vegByOutlet[card.outlet.id]?.hasVeg !== false))
          : section.cards;
        return <CuratedRow key={index} section={section} cards={cards} facts={facts} onSelectOutlet={openOutlet} />;
      }
      default:
        // Banners, cuisines, shortcuts and search hints have fixed places above.
        return null;
    }
  };

  const body = (
    <FadeIn onLayout={y => { bodyY.current = y; }}>
      {failure && (
        <View style={styles.staleNote} accessibilityRole="alert">
          <Ionicons name="cloud-offline-outline" size={18} color={colors.warningText} />
          <Text style={styles.staleText}>{failure === 'offline' ? 'You’re offline. Showing what we last loaded.' : 'Couldn’t refresh. Showing what we last loaded.'}</Text>
          <TouchableOpacity onPress={onRefresh} disabled={isRefreshing} accessibilityRole="button" style={styles.staleButton}>
            <Text style={styles.staleButtonText}>{isRefreshing ? 'Retrying…' : 'Retry'}</Text>
          </TouchableOpacity>
        </View>
      )}
      {!selectedAddress && !isLocationLoading && !nothingHere && (
        <View style={styles.setAddress}>
          <View style={styles.setAddressIcon}><Ionicons name="location" size={22} color={home.accent} /></View>
          <View style={styles.setAddressCopy}>
            <Text style={styles.setAddressTitle}>Set delivery location</Text>
            <Text style={styles.setAddressText}>See which {words.shops} deliver to your door.</Text>
          </View>
          <Button title={isAuthenticated ? 'Add' : 'Sign in'} size="sm" onPress={openAddressPicker} />
        </View>
      )}
      {notServiceable && (
        <View style={styles.outOfArea} accessibilityRole="alert">
          <Ionicons name="location-outline" size={22} color={colors.accentText} />
          <View style={{ flex: 1 }}>
            <Text style={styles.outOfAreaTitle}>We don’t deliver here yet</Text>
            <Text style={styles.outOfAreaText}>Fleet24 currently delivers in {serviceAreas}.</Text>
          </View>
          <TouchableOpacity onPress={openAddressPicker} accessibilityRole="button" style={styles.outOfAreaBtn}>
            <Text style={styles.outOfAreaBtnText}>Change</Text>
          </TouchableOpacity>
        </View>
      )}
      {vegMode && (
        <View style={styles.vegNote}>
          <View style={styles.vegMark}><View style={styles.vegDot} /></View>
          <Text style={styles.vegNoteText}>Veg mode: showing restaurants with veg dishes.</Text>
          <TouchableOpacity onPress={() => onToggleVeg?.()} hitSlop={12} accessibilityRole="button"><Text style={styles.link}>Turn off</Text></TouchableOpacity>
        </View>
      )}

      {categorySections.length > 0 ? (
        <CuisineCircles sections={categorySections} onAction={handleAction} />
      ) : !isGrocery && categories.length > 0 && (
        <CuisineCircles
          sections={categories.slice(0, 12).map(category => ({
            kind: 'category' as const,
            title: category.name,
            image: `asset:${fallbackArt(category.name)}`,
            targets: [{ type: 'category' as const, id: category.id, name: category.name }],
            cards: [],
          }))}
          onAction={handleAction}
          onPressSection={section => {
            const target = section.targets[0];
            if (target) handleCategory(target.id, section.title);
          }}
        />
      )}

      {isGrocery && !nothingHere && <CategoryTiles categories={categories} selected={activeCategory} onPress={(id, name) => (id === activeCategory ? clearFilters() : handleCategory(id, name))} />}

      {sections.map(renderAdminSection)}

      {!isGrocery && isAuthenticated && favourites.length > 0 && (
        <View style={styles.block}>
          <Text style={styles.blockTitle} accessibilityRole="header">Your favourites</Text>
          <DealRail outlets={favourites} facts={facts} onSelectOutlet={openFromList} emptyText="" />
        </View>
      )}
      {favoritesError ? <Text style={styles.inlineError}>{favoritesError}</Text> : null}

      {isGrocery && !nothingHere && (
        <View style={styles.soon}>
          <Ionicons name="information-circle-outline" size={18} color={home.accent} />
          <Text style={styles.soonText}>Browse and build your cart. Grocery checkout is coming soon.</Text>
        </View>
      )}
      {!nothingHere && <View onLayout={e => { listY.current = e.nativeEvent.layout.y; }}>
        <Text style={styles.listTitle} accessibilityRole="header">{words.listTitle(listOutlets.length, location !== null)}</Text>
      </View>}
      {!nothingHere && <View style={styles.chips}>
        <FilterChip label="Open now" on={openOnly} onPress={() => setOpenOnly(value => !value)} />
        {isAuthenticated && <FilterChip label="Favourites" on={favouritesOnly} onPress={() => setFavouritesOnly(value => !value)} />}
        {filterActive && !favouritesOnly && <FilterChip label={filterName} on onPress={clearFilters} accessibilityLabel={`Showing ${filterName}. Clear`} />}
      </View>}
    </FadeIn>
  );

  // Everything above the restaurant list. The green part stays while the rest loads.
  const header = (
    <View>
      <View style={styles.navy}>
        <LocationRow
          title={location ? location.title : 'Set location'}
          subtitle={location ? location.subtitle : 'Choose where to deliver'}
          onPickLocation={openAddressPicker}
          avatarLetter={isAuthenticated ? (user?.fullName || 'U').charAt(0).toUpperCase() : undefined}
          onAvatar={() => (isAuthenticated ? onOpenProfile?.() : onRequireAuth?.())}
        />
        <View onLayout={e => setSearchY(e.nativeEvent.layout.y)}>
          <SearchRow
            onPress={openSearch}
            hints={hints}
            vegMode={vegMode}
            onToggleVeg={toggleVeg}
          />
        </View>
        {/* Keeps the place of the banner, so the page does not jump when it arrives. */}
        {loading && !isGrocery && expectBanner && (
          <View style={[styles.bannerGap, styles.bannerWait]}><View style={styles.bannerWaitTitle} /><View style={styles.bannerWaitText} /></View>
        )}
        {!loading && (
          <>
            {shortcuts.length > 0 && <ShortcutRow shortcuts={shortcuts} selected={Math.min(selectedShortcut, shortcuts.length - 1)} onPress={handleShortcut} />}
            {banners.length > 0 && <View style={styles.bannerGap}><BannerCarousel banners={banners} onAction={handleAction} /></View>}
          </>
        )}
      </View>

      {loading ? <HomeSkeleton cuisines={!isGrocery} /> : !failed && body}
    </View>
  );

  const emptyList = failed ? (
    <ScreenEmptyState
      compact
      tone="error"
      icon={failure === 'offline' ? 'cloud-offline-outline' : 'alert-circle-outline'}
      title={failure === 'offline' ? 'No internet connection' : 'Something went wrong'}
      subtitle={failure === 'offline' ? 'Check your network and try again.' : 'It’s not you. Please try again.'}
      action={isRefreshing ? 'Trying…' : 'Try again'}
      onPress={onRefresh}
    />
  ) : nothingHere && notServiceable ? undefined : nothingHere && !location ? (
    <ScreenEmptyState
      compact
      icon="location-outline"
      title="Set delivery location"
      subtitle={`See which ${words.shops} deliver to your door.`}
      action={isAuthenticated ? 'Add address' : 'Sign in'}
      onPress={openAddressPicker}
    />
  ) : (
    <ScreenEmptyState
      compact
      icon={favouritesOnly ? 'heart-outline' : filterActive || openOnly || vegMode ? 'options-outline' : 'location-outline'}
      title={favouritesOnly ? 'No favourites here yet' : filterActive || openOnly || vegMode ? `No matching ${words.shops}` : `No ${words.shops} at this address`}
      subtitle={favouritesOnly ? words.favouritesHint
        : filterActive || openOnly ? `Clear your filters to see more ${words.shops}.`
        : vegMode ? 'Veg mode is on. Turn it off to see every restaurant.'
        : `Try another delivery address to find ${words.shops} serving your area.`}
      {...(filterActive || openOnly ? { action: 'Clear filters', onPress: () => { clearFilters(); setOpenOnly(false); } }
        : vegMode ? { action: 'Show all food', onPress: () => onToggleVeg?.() }
        : { action: 'Change address', onPress: openAddressPicker })}
    />
  );

  return (
    <View style={styles.container}>
      <Animated.FlatList
        key={columns}
        ref={list}
        numColumns={columns}
        columnWrapperStyle={columns > 1 ? styles.restaurantGridRow : undefined}
        showsVerticalScrollIndicator={false}
        data={loading || failed ? NO_OUTLETS : listOutlets}
        keyExtractor={outletKey}
        renderItem={renderItem}
        ListHeaderComponent={header}
        ListEmptyComponent={loading ? undefined : emptyList}
        keyboardShouldPersistTaps="handled"
        onScroll={onScroll}
        scrollEventThrottle={16}
        initialNumToRender={8}
        maxToRenderPerBatch={6}
        windowSize={7}
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={home.onHeader} colors={[home.accent]} />}
      />
      <PinnedSearch
        scrollY={scrollPosition}
        pinAt={searchY}
        hints={isGrocery ? hints : [DEFAULT_SEARCH_HINT]}
        onPress={openSearch}
        vegMode={vegMode}
        onToggleVeg={toggleVeg}
      />

      {onViewCart && <CartSummaryBar onPress={onViewCart} />}

      <AddressSelectionModal
        visible={isAddressModalVisible}
        addresses={addresses}
        selectedAddressId={selectedAddress?.id ?? null}
        onSelectAddress={addr => { clearFilters(); selectAddress(addr); setIsAddressModalVisible(false); }}
        onAddAddress={async (newAddr: Omit<Address, 'id'>) => { await addAddress(newAddr); clearFilters(); setIsAddressModalVisible(false); }}
        onUpdateAddress={async (id, changes) => { clearFilters(); return updateAddress(id, changes); }}
        onClose={() => setIsAddressModalVisible(false)}
      />
    </View>
  );
};

/** Fades in where it stands, without moving. */
function FadeIn({ onLayout, children }: { onLayout: (y: number) => void; children: React.ReactNode }) {
  const [opacity] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(opacity, { toValue: 1, duration: CONTENT_FADE, useNativeDriver: motion.native }).start();
  }, [opacity]);
  return <Animated.View style={{ opacity }} onLayout={e => onLayout(e.nativeEvent.layout.y)}>{children}</Animated.View>;
}

/** The first rows arrive one after another; later ones are simply there. */
function RiseIn({ index, play, children }: { index: number; play: boolean; children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const [rises] = useState(() => play && !entrancePlayed && index < motion.stagger.max);
  const [progress] = useState(() => new Animated.Value(rises ? 0 : 1));
  useEffect(() => {
    if (!rises) return;
    if (reduced) { progress.setValue(1); return; }
    Animated.timing(progress, { toValue: 1, duration: motion.duration.screen, delay: index * motion.stagger.step, easing: motion.easing.out, useNativeDriver: motion.native }).start();
  }, [rises, reduced, index, progress]);
  return (
    <Animated.View style={{ opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [motion.distance.rise, 0] }) }] }}>
      {children}
    </Animated.View>
  );
}

function FilterChip({ label, on, onPress, accessibilityLabel }: { label: string; on: boolean; onPress: () => void; accessibilityLabel?: string }) {
  return (
    <TouchableOpacity style={[styles.chip, on && styles.chipOn]} onPress={onPress} hitSlop={4} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={accessibilityLabel}>
      <Text style={[styles.chipText, on && styles.chipTextOn]} numberOfLines={1}>{label}</Text>
      {on && <Ionicons name="close" size={16} color={home.accent} />}
    </TouchableOpacity>
  );
}

const G = home.gutter;

const styles = appStyles({
  container: { flex: 1, backgroundColor: home.page, overflow: 'hidden' },
  listContent: { paddingBottom: 96, backgroundColor: home.page },
  restaurantGridRow: { paddingHorizontal: G, gap: 16, marginBottom: 16 },
  navy: {
    backgroundColor: home.headerMid,
    backgroundImage: headerGradient,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    paddingBottom: 16,
    overflow: 'hidden',
  },
  bannerGap: { marginTop: 8 },
  bannerWait: { height: BANNER_HEIGHT, alignItems: 'center', justifyContent: 'center', gap: 12 },
  bannerWaitTitle: { width: 180, height: 20, borderRadius: 8, backgroundColor: home.cardBorder },
  bannerWaitText: { width: 110, height: 12, borderRadius: 6, backgroundColor: home.cardBorder },
  block: { marginTop: 24 },
  blockTitle: { color: home.ink, fontSize: 20, lineHeight: 26, fontWeight: '800', letterSpacing: -0.3, marginHorizontal: G },
  inlineError: { color: colors.error, fontSize: 13, marginHorizontal: G, marginTop: 8 },

  staleNote: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: G, marginTop: 16, paddingLeft: 12, borderRadius: 14, backgroundColor: colors.warningSurface },
  staleText: { flex: 1, color: colors.warningText, fontSize: 13, lineHeight: 18, fontWeight: '600', paddingVertical: 10 },
  staleButton: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  staleButtonText: { color: colors.warningText, fontSize: 14, fontWeight: '800' },

  setAddress: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: G, marginTop: 16, padding: 12, borderRadius: 18, borderWidth: 1, borderColor: home.hairline, backgroundColor: home.accentSoft },
  setAddressIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: home.sheet },
  setAddressCopy: { flex: 1, minWidth: 0 },
  setAddressTitle: { color: home.ink, fontSize: 16, lineHeight: 21, fontWeight: '800' },
  setAddressText: { color: home.muted, fontSize: 13, lineHeight: 18, marginTop: 2 },

  outOfArea: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: G, marginTop: 16, padding: 14, borderRadius: 18, backgroundColor: colors.accentLight },
  outOfAreaTitle: { fontSize: 16, lineHeight: 21, fontWeight: '800', color: colors.accentText },
  outOfAreaText: { fontSize: 13, lineHeight: 18, color: home.ink, marginTop: 2 },
  outOfAreaBtn: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  outOfAreaBtnText: { fontSize: 14, fontWeight: '800', color: colors.accentText },

  vegNote: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: G, marginTop: 16, padding: 12, borderRadius: 14, backgroundColor: home.accentSoft },
  vegMark: { width: 14, height: 14, borderWidth: 1.5, borderColor: home.veg, borderRadius: 2, alignItems: 'center', justifyContent: 'center' },
  vegDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: home.veg },
  vegNoteText: { flex: 1, color: home.ink, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  link: { color: home.accent, fontSize: 13, fontWeight: '800' },

  soon: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: G, marginTop: 20, padding: 12, borderRadius: 14, backgroundColor: home.accentSoft },
  soonText: { flex: 1, color: home.ink, fontSize: 13, lineHeight: 18, fontWeight: '600' },

  listTitle: { color: home.ink, fontSize: 20, lineHeight: 26, fontWeight: '800', letterSpacing: -0.3, marginHorizontal: G, marginTop: 24 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginHorizontal: G, marginTop: 12, marginBottom: 16 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 40, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: home.hairline, backgroundColor: home.sheet },
  chipOn: { borderColor: home.accent, backgroundColor: home.accentSoft },
  chipText: { color: home.ink, fontSize: 14, fontWeight: '600' },
  chipTextOn: { color: home.accent },
});
