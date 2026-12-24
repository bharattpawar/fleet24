import React from 'react';
import { Animated, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../../theme/appStyles';
import { borderRadius, colors, spacing } from '../../theme/tokens';
import { useSection } from '../../context/SectionContext';
import { formatEta } from '../../utils/deliveryEta';
import { fallbackArt } from '../../utils/imageRef';
import { sectionWording } from '../../utils/sectionWording';
import { HomeImage } from '../home/HomeImage';
import type { OutletSummary } from '../RestaurantCard';

export const MENU_MAX_WIDTH = 720;
const COVER_RATIO = 2.1;
const PAD = spacing.lg;
/** The cover follows the page at this share of its speed. */
const PARALLAX = 0.4;

/** Scroll offset at which the restaurant's name has left the screen. */
export const nameGoneAt = (screenWidth: number) => spacing.md + (Math.min(screenWidth, MENU_MAX_WIDTH) - PAD * 2) / COVER_RATIO + PAD + 24;

/** Who the menu belongs to. Only facts the server sent: anything missing leaves its place out. */
export function ShopHeader({ outlet, scrollY }: { outlet: OutletSummary; scrollY: Animated.Value }) {
  const words = sectionWording(useSection());
  const open = outlet.isAcceptingOrders;
  const eta = formatEta(outlet.deliveryEta);
  const place = [outlet.outletName !== outlet.restaurantName && outlet.outletName, outlet.address].filter(Boolean).join(' · ');
  return (
    <View style={styles.wrap}>
      <View style={styles.card}>
        <View style={styles.cover}>
          <Animated.View style={[styles.coverMove, { transform: [{ translateY: scrollY.interpolate({ inputRange: [0, 400], outputRange: [0, 400 * PARALLAX], extrapolate: 'clamp' }) }] }]}>
            <HomeImage source={outlet.coverImageUrl || outlet.logoUrl} fallback={fallbackArt(outlet.restaurantName)} alt={`${outlet.restaurantName} ${words.photo}`} />
          </Animated.View>
        </View>
        <View style={styles.info}>
          <Text style={styles.name} accessibilityRole="header">{outlet.restaurantName}</Text>
          {place ? <Text style={styles.place} numberOfLines={2}>{place}</Text> : null}
          <View style={styles.facts}>
            <View style={[styles.fact, !open && styles.factClosed]}>
              <View style={[styles.dot, !open && styles.dotClosed]} />
              <Text style={[styles.factText, !open && styles.factTextClosed]}>{open ? 'Open' : 'Closed'}</Text>
            </View>
            {eta ? <Fact icon="time-outline" text={eta} /> : null}
            {typeof outlet.distanceKm === 'number' ? <Fact icon="location-outline" text={`${outlet.distanceKm.toFixed(1)} km`} /> : null}
          </View>
        </View>
        <OfferStrip outlet={outlet} />
      </View>
      {!open && <ClosedNotice />}
    </View>
  );
}

/** The offer on the whole shop, if there is one. */
export function OfferStrip({ outlet }: { outlet: OutletSummary }) {
  const offer = [outlet.offerTitle, outlet.offerSubtitle].filter(Boolean).join(' · ');
  if (!offer) return null;
  return (
    <View style={styles.offer}>
      <Ionicons name="pricetag" size={16} color={colors.primary} />
      <Text style={styles.offerText}>{offer}</Text>
    </View>
  );
}

export function ClosedNotice() {
  return (
    <View style={styles.closed} accessibilityRole="alert">
      <Ionicons name="moon-outline" size={18} color={colors.warningText} />
      <Text style={styles.closedText}>Closed right now. You can still browse.</Text>
    </View>
  );
}

function Fact({ icon, text }: { icon: 'time-outline' | 'location-outline'; text: string }) {
  return (
    <View style={styles.fact}>
      <Ionicons name={icon} size={14} color={colors.primary} />
      <Text style={styles.factText}>{text}</Text>
    </View>
  );
}

const styles = appStyles({
  wrap: { paddingHorizontal: PAD, paddingTop: spacing.md, gap: spacing.md },
  card: { overflow: 'hidden', borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  cover: { width: '100%', aspectRatio: COVER_RATIO, overflow: 'hidden', backgroundColor: colors.surfaceMuted },
  coverMove: { flex: 1 },
  info: { padding: PAD, gap: 4, backgroundColor: colors.surface },
  name: { fontSize: 24, lineHeight: 30, fontWeight: '800', letterSpacing: -0.4, color: colors.textPrimary },
  place: { fontSize: 13, lineHeight: 18, color: colors.textSecondary },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 28, paddingHorizontal: 10, borderRadius: 14, backgroundColor: colors.surfaceGreen },
  factText: { fontSize: 12, lineHeight: 17, fontWeight: '700', color: colors.primary },
  factClosed: { backgroundColor: colors.errorSurface },
  factTextClosed: { color: colors.error },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.primary },
  dotClosed: { backgroundColor: colors.error },
  offer: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: PAD, paddingVertical: 10, backgroundColor: colors.surfaceLime },
  offerText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '800', color: colors.primaryDark },
  closed: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: borderRadius.md, backgroundColor: colors.warningSurface },
  closedText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.warningText },
});
