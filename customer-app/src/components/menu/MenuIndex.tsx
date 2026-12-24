import React, { useEffect, useState } from 'react';
import { Animated, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../../theme/appStyles';
import { motion, useReducedMotion } from '../../theme/motion';
import { colors, elevation, spacing } from '../../theme/tokens';
import type { MenuSection } from '../../utils/menuSections';
import { BottomSheet } from '../ui/BottomSheet';
import { PressableScale } from '../ui/PressableScale';

/** Room the cart bar takes at the bottom of the screen. */
const CART_BAR_SPACE = 76;

/** The floating Menu button and the list of categories it opens. */
export function MenuIndex({ sections, overCartBar, onChoose }: { sections: MenuSection[]; overCartBar: boolean; onChoose: (section: number) => void }) {
  const [open, setOpen] = useState(false);
  const reduced = useReducedMotion();
  const [lift] = useState(() => new Animated.Value(overCartBar ? 1 : 0));
  useEffect(() => {
    Animated.timing(lift, {
      toValue: overCartBar ? 1 : 0,
      duration: reduced ? 0 : motion.duration.bar,
      easing: motion.easing.out,
      useNativeDriver: motion.native,
    }).start();
  }, [lift, overCartBar, reduced]);

  return (
    <>
      <Animated.View style={[styles.place, { transform: [{ translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [0, -CART_BAR_SPACE] }) }] }]}>
        <PressableScale size="small" haptic="light" style={styles.button} onPress={() => setOpen(true)} accessibilityLabel="Menu categories">
          <Ionicons name="book-outline" size={18} color={colors.surface} />
          <Text style={styles.buttonText} maxFontSizeMultiplier={1.3}>Menu</Text>
        </PressableScale>
      </Animated.View>
      <BottomSheet visible={open} title="Menu" onClose={() => setOpen(false)}>
        {sections.map(({ title, items }, index) => (
          <TouchableOpacity
            key={index}
            style={styles.row}
            onPress={() => {
              setOpen(false);
              // The list moves once the sheet is out of the way.
              setTimeout(() => onChoose(index), motion.duration.sheetOut);
            }}
            accessibilityRole="button"
            accessibilityLabel={`${title}, ${items.length} ${items.length === 1 ? 'dish' : 'dishes'}`}
            activeOpacity={0.7}
          >
            <Text style={styles.rowTitle}>{title}</Text>
            <Text style={styles.rowCount}>{items.length}</Text>
          </TouchableOpacity>
        ))}
      </BottomSheet>
    </>
  );
}

const styles = appStyles({
  place: { position: 'absolute', right: spacing.lg, bottom: spacing.lg },
  button: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.lg, borderRadius: 22, backgroundColor: colors.charcoal, boxShadow: elevation.floating },
  buttonText: { fontSize: 14, lineHeight: 20, fontWeight: '800', color: colors.surface },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, minHeight: 52, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  rowTitle: { flex: 1, fontSize: 16, lineHeight: 21, fontWeight: '600', color: colors.textPrimary },
  rowCount: { fontSize: 14, lineHeight: 20, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
});
