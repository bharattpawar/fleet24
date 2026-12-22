import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../../theme/appStyles';
import { home } from '../../theme/homeTheme';
import type { Vertical } from '../../hooks/useHomeVertical';

const OPTIONS: { id: Vertical; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'food', label: 'Food', icon: 'fast-food' },
  { id: 'grocery', label: 'Grocery', icon: 'basket' },
];

/** Food | Grocery, at the top of Home. */
export function VerticalSwitch({ value, onChange }: { value: Vertical; onChange: (next: Vertical) => void }) {
  return (
    <View style={styles.bar}>
      <View style={styles.track} accessibilityRole="tablist" accessibilityLabel="Choose a section">
        {OPTIONS.map(({ id, label, icon }) => {
          const selected = id === value;
          return (
            <TouchableOpacity
              key={id}
              style={[styles.option, selected && styles.optionOn]}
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
  track: { flexDirection: 'row', padding: 3, borderRadius: home.radius, backgroundColor: home.card, borderWidth: 1, borderColor: home.cardBorder },
  option: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 12 },
  optionOn: { backgroundColor: home.sheet },
  label: { color: home.onHeader, fontSize: 14, fontWeight: '800' },
  labelOn: { color: home.accent },
});
