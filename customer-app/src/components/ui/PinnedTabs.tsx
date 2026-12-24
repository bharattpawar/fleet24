import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Animated, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { appStyles } from '../../theme/appStyles';
import { motion, useReducedMotion } from '../../theme/motion';
import { colors, spacing } from '../../theme/tokens';

export const TABS_HEIGHT = 48;
/** The line is drawn this wide and stretched to its label. */
const LINE = 40;

export interface PinnedTabsHandle {
  /** Marks a tab without a press, as the list scrolls. */
  setActive: (index: number) => void;
}

/** Underlined tabs. Without `selected` they keep their own selection, so following a scroll does not redraw the screen. */
export function PinnedTabs({ labels, selected: chosen, onPress, ref }: {
  labels: string[];
  /** Given when the screen decides which tab is on. */
  selected?: number;
  onPress: (index: number) => void;
  ref?: React.Ref<PinnedTabsHandle>;
}) {
  const reduced = useReducedMotion();
  const [active, setActive] = useState(0);
  const [boxes, setBoxes] = useState<Record<number, { x: number; width: number }>>({});
  const [x] = useState(() => new Animated.Value(0));
  const [stretch] = useState(() => new Animated.Value(0));
  const placed = useRef(false);
  const strip = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useImperativeHandle(ref, () => ({ setActive }), []);

  const selected = Math.min(chosen ?? active, labels.length - 1);
  const box = boxes[selected];
  useEffect(() => {
    if (!box) return;
    const toX = box.x + box.width / 2 - LINE / 2;
    const toStretch = box.width / LINE;
    strip.current?.scrollTo({ x: Math.max(0, box.x - 56), animated: placed.current && !reduced });
    if (!placed.current || reduced) {
      placed.current = true;
      x.setValue(toX);
      stretch.setValue(toStretch);
      return;
    }
    const slide = (value: Animated.Value, toValue: number) => Animated.spring(value, { toValue, ...motion.spring.snappy, useNativeDriver: motion.native });
    const animation = Animated.parallel([slide(x, toX), slide(stretch, toStretch)]);
    animation.start();
    return () => animation.stop();
  }, [box, reduced, stretch, x]);

  return (
    <View style={styles.bar}>
      <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip} accessibilityRole="tablist">
        {labels.map((label, index) => (
          <TouchableOpacity
            key={`${index}:${label}`}
            style={styles.tab}
            onPress={() => { setActive(index); onPress(index); }}
            onLayout={({ nativeEvent: { layout } }) => setBoxes(current => ({ ...current, [index]: { x: layout.x, width: layout.width } }))}
            accessibilityRole="tab"
            accessibilityState={{ selected: index === selected }}
            activeOpacity={0.7}
          >
            <Text style={[styles.label, index === selected && styles.labelOn]} numberOfLines={1} maxFontSizeMultiplier={1.3}>{label}</Text>
          </TouchableOpacity>
        ))}
        <Animated.View style={[styles.line, { transform: [{ translateX: x }, { scaleX: stretch }] }]} pointerEvents="none" />
      </ScrollView>
    </View>
  );
}

const styles = appStyles({
  bar: { height: TABS_HEIGHT, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  strip: { paddingHorizontal: spacing.lg, gap: spacing.xl },
  tab: { height: TABS_HEIGHT, justifyContent: 'center' },
  // One weight for both, so a label never changes width as it is chosen.
  label: { flexShrink: 0, fontSize: 14, lineHeight: 20, fontWeight: '800', color: colors.textSecondary },
  labelOn: { color: colors.primary },
  line: { position: 'absolute', left: 0, bottom: 0, width: LINE, height: 3, borderRadius: 2, backgroundColor: colors.primary },
});
