import React, { useEffect, useRef, useState } from 'react';
import { Animated, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../../theme/appStyles';
import { home } from '../../theme/homeTheme';
import { motion, useReducedMotion } from '../../theme/motion';
import type { Vertical } from '../../hooks/useHomeVertical';

const OPTIONS: { id: Vertical; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'food', label: 'Food', icon: 'fast-food' },
  { id: 'grocery', label: 'Grocery', icon: 'basket' },
];
const INSET = 3;

/** Food | Grocery, at the top of Home. The white pill slides to the chosen one. */
export function VerticalSwitch({ value, onChange }: { value: Vertical; onChange: (next: Vertical) => void }) {
  const reduced = useReducedMotion();
  const index = OPTIONS.findIndex(({ id }) => id === value);
  const [optionWidth, setOptionWidth] = useState(0);
  const [position] = useState(() => new Animated.Value(index));
  const shownIndex = useRef(index);

  useEffect(() => {
    if (shownIndex.current === index) return;
    shownIndex.current = index;
    if (reduced) { position.setValue(index); return; }
    Animated.spring(position, { toValue: index, ...motion.spring.snappy, overshootClamping: true, useNativeDriver: motion.native }).start();
  }, [index, position, reduced]);

  return (
    <View style={styles.bar}>
      <View
        style={styles.track}
        accessibilityRole="tablist"
        accessibilityLabel="Choose a section"
        onLayout={(event) => setOptionWidth((event.nativeEvent.layout.width - 2 * (INSET + 1)) / OPTIONS.length)}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            styles.pill,
            { width: optionWidth },
            { transform: [{ translateX: position.interpolate({ inputRange: [0, 1], outputRange: [0, optionWidth] }) }] },
          ]}
        />
        {OPTIONS.map(({ id, label, icon }) => {
          const selected = id === value;
          return (
            <TouchableOpacity
              key={id}
              // Until the track is measured there is no pill to show the choice.
              style={[styles.option, selected && optionWidth === 0 && styles.optionOn]}
              onPress={() => { if (!selected) onChange(id); }}
              accessibilityRole="tab"
              accessibilityLabel={`${label} section`}
              accessibilityState={{ selected }}
              aria-selected={selected}
              activeOpacity={0.8}
            >
              <Ionicons name={icon} size={17} color={selected ? home.accent : home.onHeader} />
              <Text style={[styles.label, selected && styles.labelOn]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = appStyles({
  bar: { backgroundColor: home.headerTop, paddingHorizontal: home.gutter, paddingTop: 6, paddingBottom: 8 },
  track: { flexDirection: 'row', padding: INSET, borderRadius: home.radius, backgroundColor: home.card, borderWidth: 1, borderColor: home.cardBorder },
  pill: { position: 'absolute', left: INSET, top: INSET, bottom: INSET, borderRadius: 12, backgroundColor: home.sheet },
  option: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 12 },
  optionOn: { backgroundColor: home.sheet },
  label: { color: home.onHeader, fontSize: 14, fontWeight: '800' },
  labelOn: { color: home.accent },
});
