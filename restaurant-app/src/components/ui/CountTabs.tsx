import React, { useEffect, useRef, useState } from 'react';
import { Animated, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { appStyles } from '../../theme/appStyles';
import { motion, useReducedMotion } from '../../theme/motion';
import { colors, spacing } from '../../theme/tokens';

export interface CountTab<K extends string> {
  key: K;
  label: string;
  count?: number;
}

/** Underline tabs. The line slides to the selected tab, and a count pops when it goes up. */
export function CountTabs<K extends string>({ tabs, selected, onSelect }: { tabs: CountTab<K>[]; selected: K; onSelect: (key: K) => void }) {
  const reduced = useReducedMotion();
  const [boxes, setBoxes] = useState<Record<string, { x: number; width: number }>>({});
  const [x] = useState(() => new Animated.Value(0));
  const [width] = useState(() => new Animated.Value(0));
  const placed = useRef(false);
  const box = boxes[selected];

  useEffect(() => {
    if (!box) return;
    // The line is 1 wide and grows from its middle, so it starts at the middle of the tab.
    const target = { x: box.x + box.width / 2, width: box.width };
    if (reduced || !placed.current) {
      placed.current = true;
      x.setValue(target.x);
      width.setValue(target.width);
      return;
    }
    const slide = (value: Animated.Value, toValue: number) => Animated.spring(value, { toValue, ...motion.spring.snappy, useNativeDriver: motion.native });
    Animated.parallel([slide(x, target.x), slide(width, target.width)]).start();
  }, [box, reduced, x, width]);

  return (
    <View style={styles.bar}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.content}>
        {tabs.map(({ key, label, count }) => {
          const active = key === selected;
          return (
            <TouchableOpacity
              key={key}
              style={styles.tab}
              onPress={() => onSelect(key)}
              onLayout={({ nativeEvent: { layout } }) => setBoxes((all) => ({ ...all, [key]: { x: layout.x, width: layout.width } }))}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={count === undefined ? label : `${label}, ${count}`}
            >
              <Text style={[styles.label, active && styles.labelActive]} maxFontSizeMultiplier={1.3}>{label}</Text>
              {count !== undefined && <CountBadge count={count} active={active} />}
            </TouchableOpacity>
          );
        })}
        <Animated.View pointerEvents="none" style={[styles.line, { transform: [{ translateX: x }, { scaleX: width }] }]} />
      </ScrollView>
    </View>
  );
}

function CountBadge({ count, active }: { count: number; active: boolean }) {
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  const previous = useRef(count);

  useEffect(() => {
    const rose = count > previous.current;
    previous.current = count;
    if (!rose || reduced) return;
    scale.setValue(0.8);
    Animated.spring(scale, { toValue: 1, ...motion.spring.bouncy, useNativeDriver: motion.native }).start();
  }, [count, reduced, scale]);

  return (
    <Animated.View style={[styles.badge, active && styles.badgeActive, { transform: [{ scale }] }]}>
      <Text style={[styles.badgeText, active && styles.badgeTextActive]} maxFontSizeMultiplier={1.3}>{count}</Text>
    </Animated.View>
  );
}

const styles = appStyles({
  bar: { backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  content: { flexGrow: 1, maxWidth: 1600, paddingHorizontal: spacing.xs },
  tab: { flexGrow: 1, minHeight: 48, maxWidth: 220, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: spacing.sm },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textSecondary },
  labelActive: { fontWeight: '800', color: colors.primary },
  badge: { minWidth: 22, minHeight: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceMuted },
  badgeActive: { backgroundColor: colors.primary },
  badgeText: { fontSize: 13, includeFontPadding: false, fontWeight: '800', color: colors.textPrimary },
  badgeTextActive: { color: colors.textWhite },
  line: { position: 'absolute', left: 0, bottom: 0, width: 1, height: 3, backgroundColor: colors.primary },
});
