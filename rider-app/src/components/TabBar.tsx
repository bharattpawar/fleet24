import React, { useEffect, useState } from 'react';
import { Animated, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../theme/appStyles';
import { motion, useReducedMotion } from '../theme/motion';
import { borderRadius, colors, spacing } from '../theme/tokens';

export type RiderTab = 'home' | 'earnings' | 'account';

export const TAB_BAR_HEIGHT = 60;

const TABS = [
  { key: 'home', label: 'Home', icon: 'map' },
  { key: 'earnings', label: 'Earnings', icon: 'wallet' },
  { key: 'account', label: 'Account', icon: 'person' },
] as const;

export function TabBar({ current, onChange, bottomInset }: { current: RiderTab; onChange: (tab: RiderTab) => void; bottomInset: number }) {
  return (
    <View style={[styles.bar, { paddingBottom: bottomInset }]} accessibilityRole="tablist">
      {TABS.map((tab) => (
        <Tab key={tab.key} label={tab.label} icon={tab.icon} selected={current === tab.key} onPress={() => onChange(tab.key)} />
      ))}
    </View>
  );
}

function Tab({ label, icon, selected, onPress }: { label: string; icon: 'map' | 'wallet' | 'person'; selected: boolean; onPress: () => void }) {
  const reduced = useReducedMotion();
  const [pill] = useState(() => new Animated.Value(selected ? 1 : 0));

  useEffect(() => {
    const change = Animated.timing(pill, {
      toValue: selected ? 1 : 0,
      duration: reduced ? 0 : motion.duration.tab,
      easing: motion.easing.out,
      useNativeDriver: motion.native,
    });
    change.start();
    return () => change.stop();
  }, [pill, selected, reduced]);

  return (
    <TouchableOpacity
      style={styles.tab}
      activeOpacity={0.7}
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
    >
      <View style={styles.iconBox}>
        <Animated.View style={[styles.pill, { opacity: pill, transform: [{ scaleX: pill.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] }]} />
        <Ionicons name={selected ? icon : `${icon}-outline`} size={24} color={selected ? colors.primary : colors.textSecondary} />
      </View>
      <Text style={[styles.label, selected && styles.labelSelected]} maxFontSizeMultiplier={1.3} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = appStyles({
  bar: { flexDirection: 'row', backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  tab: { flex: 1, minHeight: TAB_BAR_HEIGHT, alignItems: 'center', justifyContent: 'center', gap: 2 },
  iconBox: { width: 60, height: 30, alignItems: 'center', justifyContent: 'center' },
  pill: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, borderRadius: borderRadius.full, backgroundColor: colors.surfaceGreen },
  label: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: colors.textSecondary, paddingHorizontal: spacing.xs },
  labelSelected: { fontSize: 12, fontWeight: '800', color: colors.primary },
});
