import React, { useEffect, useRef, useState } from 'react';
import { Animated, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { appStyles } from '../../theme/appStyles';
import { motion, useReducedMotion } from '../../theme/motion';
import { colors, spacing } from '../../theme/tokens';
import { PressableScale } from './PressableScale';
import { SearchBar } from './SearchBar';

const BAR_HEIGHT = 56;
/** Android ignores a focus asked for before the field is on screen. */
const FOCUS_AFTER = 60;

/** A search field as the top bar. It rises into place with the keyboard already on its way. */
export function SearchHeader({ value, onChangeText, onSubmit, hints, label, onBack }: {
  value: string;
  onChangeText: (text: string) => void;
  onSubmit?: () => void;
  hints: string[];
  label: string;
  onBack: () => void;
}) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [arrival] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const timer = setTimeout(() => input.current?.focus(), FOCUS_AFTER);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (reduced) { arrival.setValue(1); return; }
    const animation = Animated.timing(arrival, { toValue: 1, duration: motion.duration.micro, easing: motion.easing.out, useNativeDriver: motion.native });
    animation.start();
    return () => animation.stop();
  }, [arrival, reduced]);

  return (
    <Animated.View style={[styles.bar, { paddingTop: insets.top, height: BAR_HEIGHT + insets.top, transform: [{ translateY: arrival.interpolate({ inputRange: [0, 1], outputRange: [motion.distance.rise, 0] }) }] }]}>
      <PressableScale size="small" style={styles.back} onPress={onBack} accessibilityLabel="Close search">
        <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
      </PressableScale>
      <SearchBar outlined value={value} onChangeText={onChangeText} onSubmit={onSubmit} hints={hints} label={label} inputRef={input} style={styles.field} />
    </Animated.View>
  );
}

const styles = appStyles({
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingLeft: spacing.sm, paddingRight: spacing.lg, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  field: { flex: 1, height: 46, borderRadius: 14 },
});
