import React, { useEffect, useState } from 'react';
import { Animated, StyleProp, StyleSheet, Text, TextInput, TouchableOpacity, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../../theme/appStyles';
import { useIsActive } from '../../navigation/LayerStack';
import { motion, useReducedMotion } from '../../theme/motion';
import { colors } from '../../theme/tokens';

/** How long one hint stays. */
const HINT_EVERY = 2600;
const HINT_SLIDE = 200;

interface SearchBarProps {
  value?: string;
  /** Read out by screen readers. */
  label: string;
  /** Names shown one after another as "Search for ‘…’" while the bar is empty. */
  hints: string[];
  /** Makes the whole bar one button that leads to the real field. */
  onPress?: () => void;
  onChangeText?: (text: string) => void;
  onSubmit?: () => void;
  /** Hears when the field gets and loses the cursor. */
  onFocusChange?: (focused: boolean) => void;
  inputRef?: React.Ref<React.ComponentRef<typeof TextInput>>;
  /** An outline, for a bar on a white surface. */
  outlined?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** The search box: a real field, or with `onPress` a button that looks like one. */
export function SearchBar({ value = '', label, hints, onPress, onChangeText, onSubmit, onFocusChange, inputRef, outlined, style }: SearchBarProps) {
  const [focused, setFocused] = useState(false);
  const box = [styles.box, outlined && styles.outlined, focused && styles.focused, style];
  const icon = <Ionicons name="search" size={20} color={colors.textSecondary} />;

  if (onPress) {
    return (
      <TouchableOpacity style={box} onPress={onPress} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={label}>
        {icon}
        <View style={styles.field}>{value ? <Text style={styles.text} numberOfLines={1}>{value}</Text> : <Hint hints={hints} />}</View>
      </TouchableOpacity>
    );
  }
  return (
    <View style={box}>
      {icon}
      <View style={styles.field}>
        {!value && <Hint hints={hints} />}
        <TextInput
          ref={inputRef}
          accessibilityLabel={label}
          value={value}
          onChangeText={onChangeText}
          onSubmitEditing={onSubmit}
          returnKeyType="search"
          autoCorrect={false}
          onFocus={() => { setFocused(true); onFocusChange?.(true); }}
          onBlur={() => { setFocused(false); onFocusChange?.(false); }}
          style={[styles.input, !value && StyleSheet.absoluteFill]}
        />
      </View>
      {value ? (
        <TouchableOpacity onPress={() => onChangeText?.('')} style={styles.clear} accessibilityRole="button" accessibilityLabel="Clear search">
          <Ionicons name="close-circle" size={20} color={colors.textSecondary} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

/** Stops while the screen is covered or the phone asks for reduced motion. */
function Hint({ hints }: { hints: string[] }) {
  const active = useIsActive();
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  /** -1 above and gone, 0 in place, 1 below and not yet here. */
  const [slide] = useState(() => new Animated.Value(0));
  const moving = hints.length > 1 && active && !reduced;

  useEffect(() => {
    if (!moving) return;
    const to = (toValue: number) => Animated.timing(slide, { toValue, duration: HINT_SLIDE, useNativeDriver: motion.native, isInteraction: false });
    const timer = setInterval(() => {
      to(-1).start(({ finished }) => {
        if (!finished) return;
        setIndex((current) => (current + 1) % hints.length);
        slide.setValue(1);
        to(0).start();
      });
    }, HINT_EVERY);
    return () => {
      clearInterval(timer);
      slide.stopAnimation();
      slide.setValue(0);
    };
  }, [moving, hints.length, slide]);

  return (
    <View style={styles.hint} pointerEvents="none">
      <Text style={[styles.text, styles.hintText, styles.hintLead]}>Search for </Text>
      <Animated.Text
        numberOfLines={1}
        style={[styles.text, styles.hintText, styles.hintName, {
          opacity: slide.interpolate({ inputRange: [-1, 0, 1], outputRange: [0, 1, 0] }),
          transform: [{ translateY: slide.interpolate({ inputRange: [-1, 1], outputRange: [-motion.distance.digit, motion.distance.digit] }) }],
        }]}
      >‘{hints[index % hints.length]}’</Animated.Text>
    </View>
  );
}

const styles = appStyles({
  box: { height: 52, borderRadius: 16, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center', paddingLeft: 14, gap: 10, borderWidth: 1, borderColor: colors.surface },
  outlined: { borderColor: colors.controlBorder },
  focused: { borderColor: colors.citrusLime },
  field: { flex: 1, minWidth: 0, height: '100%', justifyContent: 'center', paddingRight: 10 },
  text: { color: colors.textPrimary, fontSize: 16, fontWeight: '400' },
  // The box itself shows focus, so the browser's own outline is not needed.
  input: { flex: 1, minWidth: 0, color: colors.textPrimary, fontSize: 16, fontWeight: '400', padding: 0, outlineStyle: 'none' } as object,
  clear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  hint: { flexDirection: 'row', alignItems: 'center', overflow: 'hidden' },
  hintText: { color: colors.textSecondary },
  hintLead: { flexShrink: 0 },
  hintName: { flexShrink: 1 },
});
