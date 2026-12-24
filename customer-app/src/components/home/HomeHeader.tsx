import { appStyles } from '../../theme/appStyles';
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { HomeImage } from './HomeImage';
import { FeedAction, FeedSection, FeedShortcut, targetAction } from '../../utils/homeFeed';
import { fallbackArt } from '../../utils/imageRef';
import { home } from '../../theme/homeTheme';
import { SearchBar } from '../ui/SearchBar';
import { motion, useReducedMotion } from '../../theme/motion';
import { colors } from '../../theme/tokens';
import { useIsActive } from '../../navigation/LayerStack';
import { useSection } from '../../context/SectionContext';
import { sectionWording } from '../../utils/sectionWording';

const G = home.gutter;

/* ------------------------------------------------------------------ location */

export function LocationRow({ title, subtitle, onPickLocation, avatarLetter, onAvatar }: {
  title: string;
  subtitle: string;
  onPickLocation: () => void;
  /** First letter of the signed-in user's name; undefined when signed out. */
  avatarLetter?: string;
  onAvatar: () => void;
}) {
  return (
    <View style={styles.locationRow}>
      <TouchableOpacity style={styles.locationButton} onPress={onPickLocation} accessibilityRole="button" accessibilityLabel={`Delivering to ${title}. Change delivery location`}>
        <View style={styles.locationTitleRow}>
          <Ionicons name="location" size={18} color={home.cta} />
          <Text style={styles.locationTitle} numberOfLines={1}>{title}</Text>
          <Ionicons name="chevron-down" size={16} color={home.onHeader} />
        </View>
        <Text style={styles.locationSubtitle} numberOfLines={1}>{subtitle}</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.avatar} hitSlop={4} onPress={onAvatar} accessibilityRole="button" accessibilityLabel={avatarLetter ? 'Profile' : 'Sign in'}>
        {avatarLetter ? <Text style={styles.avatarText}>{avatarLetter}</Text> : <Ionicons name="person" size={20} color={home.onCta} />}
      </TouchableOpacity>
    </View>
  );
}

/* ------------------------------------------------------------------ shortcuts */

export function ShortcutRow({ shortcuts, selected, onPress }: { shortcuts: FeedShortcut[]; selected: number; onPress: (shortcut: FeedShortcut, index: number) => void }) {
  const { width } = useWindowDimensions();
  const visible = Math.min(4, shortcuts.length);
  const gap = 12;
  // Four cards fill the row; a fifth/sixth scrolls.
  const cardWidth = Math.floor((width - G * 2 - gap * (visible - 1)) / visible);
  const spacious = width >= 600;
  return (
    <ScrollView horizontal scrollEnabled={shortcuts.length > 4} showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.shortcutRow, { gap }]}>
      {shortcuts.map((item, i) => {
        const isSelected = i === selected;
        return (
          <TouchableOpacity
            key={item.title + i}
            accessibilityRole="tab"
            accessibilityState={{ selected: isSelected }}
            accessibilityLabel={item.title}
            activeOpacity={0.85}
            onPress={() => onPress(item, i)}
            style={[styles.shortcut, { width: cardWidth }, spacious && styles.shortcutSpacious, isSelected ? styles.shortcutSelected : styles.shortcutIdle]}
          >
            <View style={[styles.shortcutArt, spacious && styles.shortcutArtSpacious]}>
              <HomeImage source={item.image} fallback="shortcut-food" alt={item.alt} fit="contain" />
            </View>
            {item.badge ? <Text style={styles.shortcutBadge} numberOfLines={1}>{item.badge}</Text> : null}
            <Text style={[styles.shortcutLabel, spacious && styles.shortcutLabelSpacious, isSelected && styles.shortcutLabelSelected]} numberOfLines={1}>{item.title}</Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

/* ------------------------------------------------------------------ search + veg */

export function SearchRow({ query, onQuery, onSubmit, hints, vegMode, onToggleVeg, inputRef }: {
  query: string;
  onQuery: (text: string) => void;
  onSubmit: () => void;
  hints: string[];
  vegMode: boolean;
  /** Left out in Grocery, which has no veg mode. */
  onToggleVeg?: () => void;
  inputRef?: React.Ref<React.ComponentRef<typeof TextInput>>;
}) {
  const words = sectionWording(useSection()).search;
  return (
    <View style={styles.searchRow}>
      <SearchBar value={query} onChangeText={onQuery} onSubmit={onSubmit} hints={hints} label={words.label} inputRef={inputRef} style={styles.searchBox} />
      {onToggleVeg && <VegSwitch on={vegMode} onToggle={onToggleVeg} />}
    </View>
  );
}

export const PINNED_HEIGHT = 60;
export const BANNER_HEIGHT = 112;
/** Scroll distance over which the pinned bar arrives. */
const PIN_OVER = 24;

/**
 * Search and VEG on a white bar that slides in once the header's own search has scrolled away.
 * Only the scroll position moves it. Screen readers use the header's search, so this copy is hidden.
 */
export function PinnedSearch({ scrollY, pinAt, query, hints, onPress, vegMode, onToggleVeg }: {
  scrollY: Animated.Value;
  /** Scroll offset at which the header's search reaches the top. */
  pinAt: number;
  query: string;
  hints: string[];
  onPress: () => void;
  vegMode: boolean;
  onToggleVeg?: () => void;
}) {
  const words = sectionWording(useSection()).search;
  const range = { inputRange: [pinAt, pinAt + PIN_OVER], extrapolate: 'clamp' as const };
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      style={[styles.pinned, {
        opacity: scrollY.interpolate({ ...range, outputRange: [0, 1] }),
        transform: [{ translateY: scrollY.interpolate({ ...range, outputRange: [-PINNED_HEIGHT, 0] }) }],
      }]}
    >
      <SearchBar outlined value={query} hints={hints.slice(0, 1)} label={words.label} onPress={onPress} style={[styles.searchBox, styles.pinnedBox]} />
      {onToggleVeg && <VegSwitch compact on={vegMode} onToggle={onToggleVeg} />}
    </Animated.View>
  );
}

export function VegSwitch({ on, onToggle, compact, outlined }: { on: boolean; onToggle: () => void; compact?: boolean; outlined?: boolean }) {
  const reduced = useReducedMotion();
  const [position] = useState(() => new Animated.Value(on ? 1 : 0));
  useEffect(() => {
    Animated.timing(position, {
      toValue: on ? 1 : 0,
      duration: reduced ? 0 : motion.duration.swap,
      easing: motion.easing.out,
      useNativeDriver: motion.native,
    }).start();
  }, [on, position, reduced]);
  return (
    <TouchableOpacity
      style={[styles.vegCard, compact && styles.pinnedBox, outlined && styles.vegOutlined]}
      onPress={onToggle}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel="Veg only"
      activeOpacity={0.85}
    >
      <Text style={styles.vegLabel} maxFontSizeMultiplier={1.3}>VEG</Text>
      <View style={styles.vegTrack}>
        <Animated.View style={[styles.vegTrackOn, { opacity: position }]} />
        <Animated.View style={[styles.vegKnob, { transform: [{ translateX: position.interpolate({ inputRange: [0, 1], outputRange: [0, VEG_TRAVEL] }) }] }]}>
          <View style={styles.vegMark}><View style={styles.vegDot} /></View>
        </Animated.View>
      </View>
    </TouchableOpacity>
  );
}
const VEG_TRAVEL = 16;

/* ------------------------------------------------------------------ banner carousel */

export function BannerCarousel({ banners, onAction }: { banners: FeedSection[]; onAction: (action: FeedAction) => void }) {
  const { width } = useWindowDimensions();
  const slideWidth = width;
  const spacious = width >= 600;
  const scroller = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [page, setPage] = useState(0);
  /** A customer who has moved the banners by hand is left alone. */
  const [touched, setTouched] = useState(false);
  const active = useIsActive();
  const reduced = useReducedMotion();
  const autoplay = banners.length > 1 && active && !touched && !reduced;

  useEffect(() => {
    if (!autoplay) return;
    const timer = setInterval(() => {
      setPage(current => {
        const next = (current + 1) % banners.length;
        scroller.current?.scrollTo({ x: next * slideWidth, animated: true });
        return next;
      });
    }, 5000);
    return () => clearInterval(timer);
  }, [autoplay, banners.length, slideWidth]);

  if (!banners.length) return null;
  const onScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    setPage(Math.round(e.nativeEvent.contentOffset.x / slideWidth));
  };

  return (
    <View>
      <ScrollView
        ref={scroller}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScrollBeginDrag={() => setTouched(true)}
        onMomentumScrollEnd={onScrollEnd}
        scrollEventThrottle={16}
      >
        {banners.map((banner, i) => {
          const action = targetAction(banner.targets[0], banner.cards, banner.title);
          return (
            <TouchableOpacity
              key={banner.title + i}
              activeOpacity={0.92}
              accessibilityRole="button"
              accessibilityLabel={[banner.title, banner.subtitle, banner.cta].filter(Boolean).join('. ')}
              onPress={() => onAction(action)}
              style={[styles.banner, { width: slideWidth }, spacious && styles.bannerSpacious]}
            >
              {banner.imageLeft ? (
                <View style={[styles.bannerArt, styles.bannerArtLeft, spacious && styles.bannerArtSpacious]}>
                  <HomeImage source={banner.imageLeft} fallback="biryani" fit="contain" />
                </View>
              ) : null}
              {banner.image ? (
                <View style={[styles.bannerArt, styles.bannerArtRight, spacious && styles.bannerArtSpacious]}>
                  <HomeImage source={banner.image} fallback={fallbackArt(banner.title)} alt={banner.imageAlt} fit="contain" />
                </View>
              ) : null}
              <View style={styles.bannerCopy}>
                {banner.eyebrow ? <Text style={styles.bannerEyebrow} numberOfLines={1}>{banner.eyebrow}</Text> : null}
                <Text style={[styles.bannerTitle, spacious && styles.bannerTitleSpacious]} numberOfLines={2}>{banner.title}</Text>
                {banner.subtitle ? <Text style={[styles.bannerSubtitle, spacious && styles.bannerSubtitleSpacious]} numberOfLines={2}>{banner.subtitle}</Text> : null}
                {banner.cta ? <View style={styles.bannerCta}><Text style={styles.bannerCtaText}>{banner.cta}</Text></View> : null}
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      {banners.length > 1 && (
        <View style={styles.dots} accessibilityLabel={`Banner ${page + 1} of ${banners.length}`}>
          {banners.map((_, i) => <BannerDot key={i} active={i === page} />)}
        </View>
      )}
    </View>
  );
}

function BannerDot({ active }: { active: boolean }) {
  const [progress] = useState(() => new Animated.Value(active ? 1 : 0));
  useEffect(() => {
    Animated.timing(progress, { toValue: active ? 1 : 0, duration: motion.duration.swap, easing: motion.easing.out, useNativeDriver: motion.native, isInteraction: false }).start();
  }, [active, progress]);
  return (
    <Animated.View
      style={[styles.dot, {
        opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }),
        transform: [{ scaleX: progress.interpolate({ inputRange: [0, 1], outputRange: [0.36, 1] }) }],
      }]}
    />
  );
}

/* ------------------------------------------------------------------ promo tiles */

export function PromoTiles({ section, onAction }: { section: FeedSection; onAction: (action: FeedAction) => void }) {
  const { width } = useWindowDimensions();
  const gap = 10;
  const tileWidth = Math.floor((width - G * 2 - gap * 3) / 4);
  const spacious = width >= 600;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.tiles, { gap }]}>
      {section.targets.map((tile, i) => (
        <TouchableOpacity
          key={tile.type + tile.id + i}
          accessibilityRole="button"
          accessibilityLabel={[tile.title, tile.subtitle].filter(Boolean).join(', ')}
          activeOpacity={0.85}
          style={[styles.tile, { width: tileWidth, height: spacious ? 136 : 112 }]}
          onPress={() => onAction(targetAction(tile, tile.cards ?? [], tile.title ?? section.title))}
        >
          <Text style={[styles.tileTitle, spacious && styles.tileTitleSpacious]} numberOfLines={1}>{tile.title}</Text>
          {tile.subtitle ? <Text style={styles.tileSubtitle} numberOfLines={1}>{tile.subtitle}</Text> : null}
          <View style={[styles.tileArt, { width: tileWidth - 6, height: spacious ? 90 : 66 }]}>
            <HomeImage source={tile.image} fallback={fallbackArt(tile.title)} alt={tile.alt} fit="contain" />
          </View>
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
}

const styles = appStyles({
  locationRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: G, paddingTop: 10, gap: 12 },
  locationButton: { flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center' },
  locationTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  locationTitle: { color: home.onHeader, fontSize: 17, fontFamily: 'HomeBold', fontWeight: '800', letterSpacing: -0.2, flexShrink: 1 },
  locationSubtitle: { color: colors.onPrimaryMuted, fontSize: 13, marginTop: 2 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: home.cta, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: home.onCta, fontSize: 16, fontFamily: 'HomeBold', fontWeight: '900' },

  shortcutRow: { paddingHorizontal: G, paddingTop: 14 },
  shortcut: { height: 80, borderRadius: 18, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 9, borderWidth: 1 },
  shortcutIdle: { backgroundColor: home.card, borderColor: home.cardBorder },
  shortcutSelected: { backgroundColor: 'rgba(217,240,120,0.13)', borderColor: home.cta, borderWidth: 1.5 },
  shortcutSpacious: { height: 104, paddingBottom: 10 },
  shortcutArtSpacious: { width: 76, height: 68, top: 6 },
  shortcutLabelSpacious: { fontSize: 12 },
  shortcutArt: { position: 'absolute', top: 5, width: 54, height: 48 },
  shortcutBadge: {
    position: 'absolute', top: 40, backgroundColor: home.badge, color: '#FFFFFF', fontSize: 11, fontFamily: 'HomeBold', fontWeight: '900',
    paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, overflow: 'hidden',
  },
  shortcutLabel: { color: home.onHeader, fontSize: 11, fontFamily: 'HomeBold', fontWeight: '800', letterSpacing: 0.4 },
  shortcutLabelSelected: { color: home.onHeader },

  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: G, paddingTop: 12 },
  searchBox: { flex: 1, minWidth: 0 },
  pinned: { position: 'absolute', top: 0, left: 0, right: 0, height: PINNED_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: G, backgroundColor: home.sheet, borderBottomWidth: 1, borderBottomColor: home.hairline },
  pinnedBox: { height: 46, borderRadius: 14 },
  vegOutlined: { borderWidth: 1, borderColor: colors.controlBorder },
  vegCard: { width: 54, height: 52, borderRadius: 16, backgroundColor: home.sheet, alignItems: 'center', justifyContent: 'center', gap: 4 },
  vegLabel: { color: home.ink, fontSize: 11, fontFamily: 'HomeBold', fontWeight: '900', letterSpacing: 0.4 },
  vegTrack: { width: 32, height: 16, borderRadius: 8, backgroundColor: colors.controlBorder, justifyContent: 'center', paddingHorizontal: 1, overflow: 'hidden' },
  vegTrackOn: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: home.veg },
  vegKnob: { width: 14, height: 14, borderRadius: 7, backgroundColor: home.sheet, alignItems: 'center', justifyContent: 'center' },
  vegMark: { width: 9, height: 9, borderWidth: 1, borderColor: home.veg, borderRadius: 2, alignItems: 'center', justifyContent: 'center' },
  vegDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: home.veg },

  banner: { height: BANNER_HEIGHT, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
  bannerSpacious: { height: 158 },
  bannerArtSpacious: { width: 220, height: 150, top: 10 },
  bannerTitleSpacious: { fontSize: 30, lineHeight: 36 },
  bannerSubtitleSpacious: { fontSize: 15, lineHeight: 22 },
  bannerArt: { position: 'absolute', top: 22, width: 118, height: 92 },
  bannerArtLeft: { left: -25 },
  bannerArtRight: { right: -25 },
  bannerCopy: { alignItems: 'center', paddingHorizontal: 94, gap: 2 },
  bannerEyebrow: { color: home.cta, fontSize: 11, fontFamily: 'HomeBold', fontWeight: '900', letterSpacing: 1.2 },
  bannerTitle: { color: home.onHeader, fontSize: 19, lineHeight: 23, fontFamily: 'HomeBold', fontWeight: '900', letterSpacing: -0.5, textAlign: 'center' },
  bannerSubtitle: { color: home.onHeader, fontSize: 12, lineHeight: 17, fontFamily: 'HomeMedium', fontWeight: '600', textAlign: 'center' },
  bannerCta: { marginTop: 5, backgroundColor: home.cta, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 3 },
  bannerCtaText: { color: home.onCta, fontSize: 11, fontFamily: 'HomeBold', fontWeight: '900', letterSpacing: 0.4 },
  dots: { flexDirection: 'row', justifyContent: 'center', marginBottom: 6 },
  dot: { width: 14, height: 5, borderRadius: 3, backgroundColor: home.onHeader },

  tiles: { paddingHorizontal: G, paddingTop: 24 },
  tile: { borderRadius: 14, backgroundColor: colors.surfaceGreen, paddingVertical: 8, paddingHorizontal: 4, overflow: 'hidden' },
  tileTitle: { color: home.ink, fontSize: 12, lineHeight: 16, fontFamily: 'HomeBold', fontWeight: '800', textAlign: 'center' },
  tileTitleSpacious: { fontSize: 13, lineHeight: 18 },
  tileSubtitle: { color: home.accent, fontSize: 11, lineHeight: 14, fontFamily: 'HomeMedium', fontWeight: '600', textAlign: 'center', letterSpacing: 0.2 },
  tileArt: { position: 'absolute', left: 2, bottom: 0 },
});
