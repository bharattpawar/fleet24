import React from 'react';
import { Animated, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../../theme/appStyles';
import { colors, spacing } from '../../theme/tokens';
import { PressableScale } from '../ui/PressableScale';

const BAR_HEIGHT = 56;
/** Scroll distance over which the name fades in. */
const FADE_OVER = 24;

/** Back, search and cart. With `fade` the name appears once the page's own title has scrolled away. */
export function MenuTopBar({ title, subtitle, fade, top, backLabel, searchLabel, cartCount, onBack, onSearch, onViewCart }: {
  title: string;
  subtitle?: string;
  /** For a page with a title of its own, and the scroll offset at which that is gone. */
  fade?: { scrollY: Animated.Value; at: number };
  top: number;
  backLabel: string;
  searchLabel: string;
  cartCount: number;
  onBack: () => void;
  onSearch: () => void;
  onViewCart: () => void;
}) {
  return (
    <View style={[styles.bar, { paddingTop: top, height: BAR_HEIGHT + top }]}>
      <BarButton icon="arrow-back" label={backLabel} onPress={onBack} />
      {fade ? (
        <Animated.View
          style={[styles.titles, { opacity: fade.scrollY.interpolate({ inputRange: [fade.at, fade.at + FADE_OVER], outputRange: [0, 1], extrapolate: 'clamp' }) }]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          aria-hidden
        >
          <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={1.3}>{title}</Text>
        </Animated.View>
      ) : (
        <View style={styles.titles}>
          <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={1.3} accessibilityRole="header">{title}</Text>
          {subtitle ? <Text style={styles.subtitle} numberOfLines={1} maxFontSizeMultiplier={1.3}>{subtitle}</Text> : null}
        </View>
      )}
      <BarButton icon="search" label={searchLabel} onPress={onSearch} />
      <BarButton icon="cart-outline" label={cartCount ? `View cart, ${cartCount} ${cartCount === 1 ? 'item' : 'items'}` : 'View cart'} onPress={onViewCart}>
        {cartCount > 0 && <View style={styles.badge}><Text style={styles.badgeText} maxFontSizeMultiplier={1.1}>{Math.min(cartCount, 99)}</Text></View>}
      </BarButton>
    </View>
  );
}

function BarButton({ icon, label, onPress, children }: { icon: 'arrow-back' | 'search' | 'cart-outline'; label: string; onPress: () => void; children?: React.ReactNode }) {
  return (
    <PressableScale size="small" style={styles.button} onPress={onPress} accessibilityLabel={label}>
      <Ionicons name={icon} size={22} color={colors.textPrimary} />
      {children}
    </PressableScale>
  );
}

const styles = appStyles({
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.sm, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  titles: { flex: 1, minWidth: 0, marginHorizontal: spacing.xs },
  title: { fontSize: 16, lineHeight: 21, fontWeight: '800', color: colors.textPrimary },
  subtitle: { fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  badge: { position: 'absolute', top: 3, right: 1, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  badgeText: { fontSize: 11, lineHeight: 15, fontWeight: '800', color: colors.surface },
});
