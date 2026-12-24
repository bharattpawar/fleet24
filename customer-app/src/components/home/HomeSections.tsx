import { appStyles } from '../../theme/appStyles';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, FlatList, ScrollView, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { HomeImage } from './HomeImage';
import type { OutletSummary } from '../RestaurantCard';
import { formatEta } from '../../utils/deliveryEta';
import { fallbackArt } from '../../utils/imageRef';
import { FeedAction, FeedCard, FeedSection, RailFilter, outletPhoto, railOutlets, restaurantTabs, targetAction } from '../../utils/homeFeed';
import type { SearchState } from '../../hooks/useHomeSearch';
import { useSection } from '../../context/SectionContext';
import { sectionWording } from '../../utils/sectionWording';
import { home, photoShade } from '../../theme/homeTheme';
import { motion, useReducedMotion } from '../../theme/motion';
import { colors } from '../../theme/tokens';
import { PressableScale } from '../ui/PressableScale';
import { homeCardWidth } from '../../theme/homeLayout';
import { SaveDishButton } from '../eat-list/SaveDishButton';

const G = home.gutter;
/** Shared with the skeleton, so nothing moves when the content arrives. */
export const CIRCLE = 72;
export const LIST_PHOTO = { width: 112, height: 128 };

/* ------------------------------------------------------------------ segmented filter pills */

export function OfferFilterPills({ tabs, active, onChange }: { tabs: { label: string; filter: RailFilter }[]; active: number; onChange: (index: number) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pills} accessibilityRole="tablist">
      {tabs.map((tab, i) => {
        const selected = i === active;
        return (
          <TouchableOpacity
            key={tab.label + i}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(i)}
            style={[styles.pill, selected && styles.pillSelected]}
          >
            <Text style={[styles.pillText, selected && styles.pillTextSelected]} numberOfLines={1}>{tab.label}</Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

/* ------------------------------------------------------------------ deal card (compact, horizontal rail) */

export interface CardFacts {
  cuisine: (outletId: string) => string;
  isFavorite: (outletId: string) => boolean;
  onToggleFavorite: (outletId: string) => void;
}

function Heart({ outlet, facts, style }: { outlet: OutletSummary; facts: CardFacts; style?: object }) {
  const favorite = facts.isFavorite(outlet.id);
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  const wasFavorite = useRef(favorite);
  useEffect(() => {
    const saved = favorite && !wasFavorite.current;
    wasFavorite.current = favorite;
    if (!saved || reduced) return;
    scale.setValue(0.8);
    Animated.spring(scale, { toValue: 1, ...motion.spring.bouncy, useNativeDriver: motion.native }).start();
  }, [favorite, reduced, scale]);
  return (
    <TouchableOpacity
      style={[styles.heart, style]}
      accessibilityRole="button"
      accessibilityState={{ selected: favorite }}
      accessibilityLabel={favorite ? `Remove ${outlet.restaurantName} from favourites` : `Add ${outlet.restaurantName} to favourites`}
      onPress={() => facts.onToggleFavorite(outlet.id)}
    >
      <Animated.View style={[styles.heartDisc, { transform: [{ scale }] }]}>
        <Ionicons name={favorite ? 'heart' : 'heart-outline'} size={18} color={favorite ? home.heart : home.onHeader} />
      </Animated.View>
    </TouchableOpacity>
  );
}

function MetaLine({ outlet }: { outlet: OutletSummary }) {
  const eta = formatEta(outlet.deliveryEta);
  const distance = typeof outlet.distanceKm === 'number' ? `${outlet.distanceKm.toFixed(1)} km` : null;
  return (
    <View style={styles.metaRow}>
      {outlet.isAcceptingOrders ? (
        <View style={styles.etaBadge}><Ionicons name="time" size={10} color="#FFFFFF" /></View>
      ) : (
        <View style={[styles.etaBadge, styles.closedBadgeDot]}><Ionicons name="moon" size={9} color="#FFFFFF" /></View>
      )}
      <Text style={styles.metaText} numberOfLines={1}>
        {outlet.isAcceptingOrders ? [eta, distance].filter(Boolean).join(' • ') || 'Open now' : 'Closed now'}
      </Text>
    </View>
  );
}

export function DealCard({ outlet, width, facts, onPress }: { outlet: OutletSummary; width: number; facts: CardFacts; onPress: () => void }) {
  const cuisine = facts.cuisine(outlet.id);
  const spacious = width >= 180;
  const photoHeight = Math.round(width * (spacious ? 0.75 : 1.05));
  return (
    <View style={{ width }}>
      <PressableScale accessibilityLabel={[outlet.restaurantName, !outlet.isAcceptingOrders && 'Closed now', outlet.offerTitle, outlet.offerSubtitle].filter(Boolean).join(', ')} onPress={onPress}>
        <View style={[styles.dealPhoto, { height: photoHeight }]}>
          <HomeImage source={outletPhoto(outlet)} fallback={fallbackArt(cuisine, outlet.restaurantName)} alt={`${outlet.restaurantName} food`} />
          {outlet.offerTitle ? (
            <View style={styles.dealShade}>
              <Text style={styles.dealOffer} numberOfLines={1}>{outlet.offerTitle}</Text>
              {outlet.offerSubtitle ? <Text style={styles.dealOfferSub} numberOfLines={1}>{outlet.offerSubtitle}</Text> : null}
            </View>
          ) : null}
          {!outlet.isAcceptingOrders && <View style={styles.veil} />}
        </View>
        <Text style={[styles.dealName, spacious && styles.dealNameSpacious]} numberOfLines={1}>{outlet.restaurantName}</Text>
        <MetaLine outlet={outlet} />
        {cuisine ? <Text style={styles.dealCuisine} numberOfLines={1}>{cuisine}</Text> : null}
      </PressableScale>
      <Heart outlet={outlet} facts={facts} />
    </View>
  );
}

export function DealRail({ outlets, facts, onSelectOutlet, emptyText }: { outlets: OutletSummary[]; facts: CardFacts; onSelectOutlet: (outlet: OutletSummary) => void; emptyText: string }) {
  const { width } = useWindowDimensions();
  const cardWidth = homeCardWidth(width);
  if (!outlets.length) return <Text style={styles.railEmpty}>{emptyText}</Text>;
  return (
    <FlatList
      horizontal
      data={outlets}
      keyExtractor={item => item.id}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.dealRail}
      ItemSeparatorComponent={RailGap}
      initialNumToRender={4}
      windowSize={3}
      renderItem={({ item }) => <DealCard outlet={item} width={cardWidth} facts={facts} onPress={() => onSelectOutlet(item)} />}
    />
  );
}

function RailGap() {
  return <View style={{ width: 10 }} />;
}

const RAIL_EMPTY: Record<RailFilter, string> = {
  offers100: 'No matching discounts right now.',
  fast10: 'No restaurant can deliver in 10 minutes right now.',
  offers: 'No restaurant offers near you right now.',
  fast: 'No restaurants are open near you right now.',
  all: 'No restaurants near you yet.',
};

/** The admin's rail: tabs, and the restaurants that match the chosen one. */
export function OfferRail({ section, outlets, facts, onSelectOutlet, active, onChange }: {
  section: FeedSection;
  outlets: OutletSummary[];
  facts: CardFacts;
  onSelectOutlet: (outlet: OutletSummary) => void;
  active: number;
  onChange: (index: number) => void;
}) {
  const tabs = restaurantTabs(section.tabs);
  const index = Math.min(active, tabs.length - 1);
  const { filter } = tabs[index];
  const matching = railOutlets(outlets, filter);
  return (
    <View style={styles.block}>
      {section.title ? <Text style={styles.blockTitle} accessibilityRole="header">{section.title}</Text> : null}
      <OfferFilterPills tabs={tabs} active={index} onChange={onChange} />
      {!matching.length && outlets.length > 0 && <Text style={styles.railNotice}>{RAIL_EMPTY[filter]} Here is what’s near you.</Text>}
      <DealRail outlets={matching.length ? matching : railOutlets(outlets, 'all')} facts={facts} onSelectOutlet={onSelectOutlet} emptyText={RAIL_EMPTY[filter]} />
    </View>
  );
}

/* ------------------------------------------------------------------ restaurant list item (compact, vertical list) */

export const RestaurantListItem = React.memo(function RestaurantListItem({ outlet, facts, onPress, width }: { outlet: OutletSummary; facts: CardFacts; onPress: (outlet: OutletSummary) => void; width?: number }) {
  const words = sectionWording(useSection());
  const cuisine = facts.cuisine(outlet.id);
  const grid = width !== undefined;
  const closed = !outlet.isAcceptingOrders;
  const delivery = [formatEta(outlet.deliveryEta), typeof outlet.distanceKm === 'number' ? `${outlet.distanceKm.toFixed(1)} km` : null].filter(Boolean).join(' · ');
  const offer = [outlet.offerTitle, outlet.offerSubtitle].filter(Boolean).join(' · ');
  return (
    <View style={grid ? { width } : styles.listRow}>
      <PressableScale style={[styles.listCard, grid && styles.listCardGrid]} accessibilityLabel={[outlet.restaurantName, closed && 'Closed now', delivery, cuisine, offer].filter(Boolean).join(', ')} onPress={() => onPress(outlet)}>
        <View style={[styles.listPhoto, grid && styles.listPhotoGrid]}>
          <HomeImage source={outletPhoto(outlet)} fallback={fallbackArt(cuisine, outlet.restaurantName)} alt={`${outlet.restaurantName} ${words.photo}`} />
          {closed && <View style={styles.veil}><Text style={styles.closedTag}>Closed</Text></View>}
        </View>
        <View style={styles.listBody}>
          <Text style={styles.listName} numberOfLines={2}>{outlet.restaurantName}</Text>
          {delivery ? (
            <View style={styles.listMeta}>
              <Ionicons name="time-outline" size={16} color={home.accent} />
              <Text style={styles.deliveryText} numberOfLines={1}>{delivery}</Text>
            </View>
          ) : null}
          {cuisine ? <Text style={styles.listDetail} numberOfLines={1}>{cuisine}</Text> : null}
          {outlet.outletName !== outlet.restaurantName && <Text style={styles.listDetail} numberOfLines={1}>{outlet.outletName}</Text>}
          {offer ? (
            <View style={styles.offerStrip}>
              <Ionicons name="pricetag" size={12} color={home.accent} />
              <Text style={styles.offerText} numberOfLines={2}>{offer}</Text>
            </View>
          ) : null}
        </View>
      </PressableScale>
      <Heart outlet={outlet} facts={facts} style={grid ? styles.gridHeart : styles.listHeart} />
    </View>
  );
});

/* ------------------------------------------------------------------ cuisine circles */

export function CuisineCircles({ sections, onAction, onPressSection, title = 'What’s on your mind?' }: {
  sections: FeedSection[];
  onAction: (action: FeedAction) => void;
  /** Overrides the default tap (used for circles built from live menus rather than admin content). */
  onPressSection?: (section: FeedSection) => void;
  title?: string;
}) {
  const { width } = useWindowDimensions();
  if (!sections.length) return null;
  const columns: FeedSection[][] = [];
  // Up to eight stay in one row; more make two rows that scroll together.
  const rows = sections.length > 8 ? 2 : 1;
  sections.forEach((section, i) => (i % rows === 0 ? columns.push([section]) : columns[columns.length - 1].push(section)));
  return (
    <View style={styles.block}>
      <Text style={styles.blockTitle} accessibilityRole="header">{title}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
        {columns.map((column, c) => (
          <View key={c} style={[styles.circleColumn, width >= 600 && { width: (width - G * 2 - 12 * (columns.length - 1)) / columns.length }]}>
            {column.map((section, i) => (
              <PressableScale key={i} accessibilityLabel={section.title} style={[styles.circleItem, width >= 600 && { width: '100%' }]}
                onPress={() => onPressSection ? onPressSection(section) : onAction(targetAction(section.targets[0] && { ...section.targets[0], name: section.categoryName ?? section.title }, section.cards, section.title))}>
                <View style={[styles.circlePhoto, width >= 600 && styles.circlePhotoSpacious]}>
                  <HomeImage source={section.image} fallback={fallbackArt(section.title)} alt={section.imageAlt} fit="contain" />
                </View>
                <Text style={styles.circleLabel} numberOfLines={1}>{section.title}</Text>
              </PressableScale>
            ))}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

/* ------------------------------------------------------------------ curated row (admin-picked outlets/dishes) */

export function CuratedRow({ section, cards, facts, onSelectOutlet }: { section: FeedSection; cards: FeedCard[]; facts: CardFacts; onSelectOutlet: (outlet: OutletSummary, dishId?: string) => void }) {
  const { width } = useWindowDimensions();
  const visibleCards = Math.max(1, Math.min(cards.length, Math.max(2, Math.floor(width / 240))));
  const cardWidth = width >= 600
    ? Math.min(480, Math.floor((width - G * 2 - (visibleCards - 1) * 10) / visibleCards))
    : homeCardWidth(width);
  if (!cards.length) return null;
  return (
    <View style={styles.block}>
      <Text style={styles.blockTitle} accessibilityRole="header">{section.title}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.strip, { gap: 10 }]}>
        {cards.map(({ outlet, dish }, i) => dish ? (
          <TouchableOpacity key={i} style={{ width: cardWidth }} accessibilityRole="button" accessibilityLabel={`${dish.name} from ${outlet.restaurantName}`} onPress={() => onSelectOutlet(outlet, dish.id)}>
            <View style={[styles.dealPhoto, { height: Math.round(cardWidth * (cardWidth >= 180 ? 0.75 : 1.05)) }]}>
              <HomeImage source={dish.imageUrl} fallback={fallbackArt(dish.name)} alt={dish.name} />
              <View style={{ position: 'absolute', top: 7, right: 7 }}><SaveDishButton compact target={{ outletId: outlet.id, menuItemId: dish.id, name: dish.name, restaurantName: outlet.restaurantName, imageUrl: dish.imageUrl }} /></View>
            </View>
            <Text style={styles.dealName} numberOfLines={1}>{dish.name}</Text>
            <Text style={styles.metaText} numberOfLines={1}>₹{dish.finalPrice ?? dish.effectivePrice} • {outlet.restaurantName}</Text>
          </TouchableOpacity>
        ) : (
          <DealCard key={i} outlet={outlet} width={cardWidth} facts={facts} onPress={() => onSelectOutlet(outlet)} />
        ))}
      </ScrollView>
    </View>
  );
}

/* ------------------------------------------------------------------ search results */

export function SearchResults({ search, vegMode, facts, onSelectOutlet, onRetry }: {
  search: SearchState;
  vegMode: boolean;
  facts: CardFacts;
  onSelectOutlet: (outlet: OutletSummary, dishId?: string) => void;
  onRetry: () => void;
}) {
  const section = useSection();
  const words = sectionWording(section);
  if (search.status === 'idle') return null;
  if (search.status === 'loading') {
    return <View style={styles.searchState}><ActivityIndicator color={home.accent} /><Text style={styles.metaText}>Searching for “{search.query}”…</Text></View>;
  }
  if (search.status === 'error') {
    return (
      <View style={styles.searchState}>
        <Text style={styles.searchEmptyTitle}>Search isn’t working right now</Text>
        <TouchableOpacity accessibilityRole="button" onPress={onRetry} style={styles.retry}><Text style={styles.retryText}>Try again</Text></TouchableOpacity>
      </View>
    );
  }
  const { result } = search;
  const outlets = vegMode ? result.outlets.filter(o => result.vegByOutlet[o.id]?.hasVeg) : result.outlets;
  const dishes = vegMode ? result.dishes.filter(d => d.dish.isVeg) : result.dishes;
  if (!outlets.length && !dishes.length) {
    return (
      <View style={styles.searchState}>
        <Ionicons name="search" size={28} color={home.muted} />
        <Text style={styles.searchEmptyTitle}>No results for “{result.query}”</Text>
        <Text style={styles.metaText}>{vegMode ? 'Veg mode is on. Try turning it off, or ' : 'Try '}{words.search.noun}</Text>
      </View>
    );
  }
  return (
    <View>
      {dishes.length > 0 && (
        <View style={styles.block}>
          <Text style={styles.blockTitle} accessibilityRole="header">{words.searchItems}</Text>
          {dishes.slice(0, 12).map(({ outlet, dish }) => (
            <TouchableOpacity key={outlet.id + dish.id} style={styles.dishRow} accessibilityRole="button" accessibilityLabel={`${dish.name}, ₹${dish.finalPrice ?? dish.effectivePrice}, from ${outlet.restaurantName}`} onPress={() => onSelectOutlet(outlet, dish.id)}>
              <View style={styles.dishThumb}><HomeImage source={dish.imageUrl} fallback={fallbackArt(dish.name)} alt={dish.name} /></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.listName} numberOfLines={1}>{dish.name}</Text>
                <Text style={styles.metaText} numberOfLines={1}>₹{dish.finalPrice ?? dish.effectivePrice} • {outlet.restaurantName}</Text>
              </View>
              {section === 'food' && <SaveDishButton compact target={{ outletId: outlet.id, menuItemId: dish.id, name: dish.name, restaurantName: outlet.restaurantName, imageUrl: dish.imageUrl }} />}
            </TouchableOpacity>
          ))}
        </View>
      )}
      {outlets.length > 0 && (
        <View style={styles.block}>
          <Text style={styles.blockTitle} accessibilityRole="header">{words.searchShops}</Text>
          {outlets.map(outlet => <RestaurantListItem key={outlet.id} outlet={outlet} facts={facts} onPress={onSelectOutlet} />)}
        </View>
      )}
    </View>
  );
}

const styles = appStyles({
  pills: { flexDirection: 'row', gap: 8, paddingHorizontal: G },
  pill: { minHeight: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, borderWidth: 1, borderColor: home.hairline, backgroundColor: home.sheet },
  pillSelected: { borderColor: home.accent, backgroundColor: home.accentSoft },
  pillText: { color: home.ink, fontSize: 13, fontFamily: 'HomeBold', fontWeight: '800', letterSpacing: 0 },
  pillTextSelected: { color: home.accent },

  dealRail: { paddingHorizontal: G, paddingTop: 14 },
  dealPhoto: { borderRadius: 12, overflow: 'hidden', backgroundColor: home.pill },
  veil: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.55)' },
  closedTag: { overflow: 'hidden', color: home.onHeader, backgroundColor: home.ink, fontSize: 12, lineHeight: 17, fontFamily: 'HomeBold', fontWeight: '800', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  railNotice: { color: home.muted, fontSize: 12, lineHeight: 17, marginHorizontal: G, marginTop: 10, marginBottom: -6 },
  dealShade: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 9, paddingTop: 34, paddingBottom: 8, backgroundImage: photoShade },
  dealOffer: { color: home.onHeader, fontSize: 15, fontFamily: 'HomeBold', fontWeight: '900', letterSpacing: -0.4 },
  dealOfferSub: { color: home.onHeader, fontSize: 11, fontFamily: 'HomeBold', fontWeight: '800', letterSpacing: 0.3 },
  heart: { position: 'absolute', top: 0, right: 0, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  heartDisc: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.38)' },
  listHeart: { top: 10, left: 10 + LIST_PHOTO.width - 44, right: undefined },
  gridHeart: { top: 10, right: 10 },
  dealName: { color: home.ink, fontSize: 14, lineHeight: 19, fontFamily: 'HomeBold', fontWeight: '800', marginTop: 5, letterSpacing: -0.2 },
  dealNameSpacious: { fontSize: 16, lineHeight: 22, marginTop: 8 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  etaBadge: { width: 15, height: 15, borderRadius: 8, backgroundColor: home.veg, alignItems: 'center', justifyContent: 'center' },
  closedBadgeDot: { backgroundColor: colors.textMuted },
  metaText: { color: home.ink, fontSize: 12, fontFamily: 'HomeMedium', fontWeight: '600' },
  dealCuisine: { color: home.muted, fontSize: 12, marginTop: 1 },
  railEmpty: { color: home.muted, fontSize: 13, marginHorizontal: G, marginTop: 16 },

  listRow: { marginHorizontal: G, marginBottom: 12 },
  listCard: { flexDirection: 'row', gap: 12, padding: 10, backgroundColor: home.sheet, borderRadius: 18, borderWidth: 1, borderColor: home.hairline },
  listCardGrid: { flexDirection: 'column' },
  listPhoto: { ...LIST_PHOTO, borderRadius: 14, overflow: 'hidden', backgroundColor: home.pill },
  listPhotoGrid: { width: '100%', height: undefined, aspectRatio: 1.65 },
  listBody: { flex: 1, minWidth: 0, justifyContent: 'center', gap: 4 },
  listName: { color: home.ink, fontSize: 16, lineHeight: 21, fontFamily: 'HomeBold', fontWeight: '800', letterSpacing: -0.2 },
  listMeta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  deliveryText: { flexShrink: 1, color: home.ink, fontSize: 13, lineHeight: 18, fontFamily: 'HomeMedium', fontWeight: '600' },
  listDetail: { color: home.muted, fontSize: 12, lineHeight: 17, fontFamily: 'HomeRegular' },
  offerStrip: { alignSelf: 'flex-start', maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: home.accentSoft },
  offerText: { flexShrink: 1, color: home.accent, fontSize: 12, lineHeight: 17, fontFamily: 'HomeBold', fontWeight: '800' },

  block: { marginTop: 24 },
  blockTitle: { color: home.ink, fontSize: 20, lineHeight: 26, fontFamily: 'HomeBold', fontWeight: '800', letterSpacing: -0.3, marginHorizontal: G, marginBottom: 12 },
  strip: { paddingHorizontal: G, gap: 12 },
  circleColumn: { gap: 12 },
  circleItem: { width: CIRCLE + 4, alignItems: 'center', gap: 6 },
  circlePhoto: { width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, overflow: 'hidden' },
  circlePhotoSpacious: { width: 96, height: 96, borderRadius: 48 },
  circleLabel: { color: home.ink, fontSize: 12, fontFamily: 'HomeMedium', fontWeight: '600' },

  searchState: { alignItems: 'center', gap: 8, paddingVertical: 32, paddingHorizontal: G },
  searchEmptyTitle: { color: home.ink, fontSize: 16, fontFamily: 'HomeBold', fontWeight: '800', textAlign: 'center' },
  retry: { backgroundColor: home.accent, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10 },
  retryText: { color: home.onHeader, fontFamily: 'HomeBold', fontWeight: '800' },
  dishRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: G, paddingVertical: 8 },
  dishThumb: { width: 56, height: 56, borderRadius: 12, overflow: 'hidden', backgroundColor: home.pill },
});
