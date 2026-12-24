import React, { useEffect, useRef, useState } from 'react';
import { Animated, ScrollView, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { appStyles } from '../../theme/appStyles';
import { motion, useReducedMotion } from '../../theme/motion';
import { colors } from '../../theme/tokens';
import type { ShopCategory } from '../../utils/groceryShop';
import { HomeImage } from '../home/HomeImage';

export const RAIL_WIDTH = 76;
const PHOTO = 48;
const LINE = 14;
const BAR = 40;
const MAX_TEXT_SCALE = 1.2;

/** Every entry has the same height, so that the bar knows where to go. */
const entryHeight = (fontScale: number) => Math.round(PHOTO + 4 + LINE * 2 * Math.min(fontScale, MAX_TEXT_SCALE) + 16);

/** The categories of a grocery shop, down its left side. */
export function CategoryRail({ categories, selected, onSelect }: { categories: ShopCategory[]; selected: string; onSelect: (id: string) => void }) {
  const reduced = useReducedMotion();
  const height = entryHeight(useWindowDimensions().fontScale ?? 1);
  const index = Math.max(0, categories.findIndex(category => category.id === selected));
  const target = index * height + (height - BAR) / 2;
  const [y] = useState(() => new Animated.Value(target));
  const rail = useRef<React.ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    // The one before stays visible, so it is clear that there is more above.
    rail.current?.scrollTo({ y: Math.max(0, (index - 1) * height), animated: !reduced });
    if (reduced) { y.setValue(target); return; }
    const animation = Animated.spring(y, { toValue: target, ...motion.spring.snappy, useNativeDriver: motion.native });
    animation.start();
    return () => animation.stop();
  }, [height, index, reduced, target, y]);

  return (
    <ScrollView ref={rail} style={styles.rail} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} accessibilityRole="tablist">
      {categories.map(category => {
        const on = category.id === categories[index].id;
        return (
          <TouchableOpacity
            // Android draws a background added later without its corners, so the chosen entry gets a new view.
            key={`${category.id}:${on}`}
            style={[styles.entry, { height }, on && styles.entryOn]}
            onPress={() => onSelect(category.id)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={category.title}
            activeOpacity={0.7}
          >
            <View style={styles.photo}><HomeImage source={category.photo} fit="contain" /></View>
            <Text style={[styles.label, on && styles.labelOn]} numberOfLines={2} maxFontSizeMultiplier={MAX_TEXT_SCALE}>{category.title}</Text>
          </TouchableOpacity>
        );
      })}
      <Animated.View pointerEvents="none" style={[styles.bar, { transform: [{ translateY: y }] }]} />
    </ScrollView>
  );
}

const styles = appStyles({
  rail: { flexGrow: 0, flexShrink: 0, width: RAIL_WIDTH, backgroundColor: colors.surface, borderRightWidth: 1, borderRightColor: colors.border },
  content: { paddingBottom: 110 },
  entry: { alignItems: 'center', gap: 4, paddingVertical: 8, paddingHorizontal: 6 },
  entryOn: { backgroundColor: colors.surfaceGreen },
  photo: { width: PHOTO, height: PHOTO, borderRadius: PHOTO / 2, overflow: 'hidden', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderLight },
  label: { fontSize: 11, lineHeight: LINE, fontWeight: '600', textAlign: 'center', color: colors.textSecondary },
  labelOn: { color: colors.primary },
  bar: { position: 'absolute', top: 0, right: 0, width: 3, height: BAR, borderTopLeftRadius: 3, borderBottomLeftRadius: 3, backgroundColor: colors.primary },
});
