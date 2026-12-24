import React, { createContext, useContext, useEffect } from 'react';
import { Animated, Keyboard, StyleSheet, View } from 'react-native';
import { usePresence } from '../hooks/usePresence';
import { appStyles } from '../theme/appStyles';
import { motion } from '../theme/motion';
import { colors } from '../theme/tokens';

const ActiveContext = createContext(true);

/** False while another layer or tab covers this screen: pause loops and timers, and ignore back. */
export const useIsActive = () => useContext(ActiveContext);

/** Marks a screen that stays mounted while something else is shown. Never active inside an inactive parent. */
export function ActiveProvider({ active, children }: { active: boolean; children: React.ReactNode }) {
  const parentActive = useIsActive();
  return <ActiveContext.Provider value={active && parentActive}>{children}</ActiveContext.Provider>;
}

/** What a covered screen needs so that it can be neither tapped nor read out. */
export const coveredProps = (covered: boolean) => ({
  pointerEvents: covered ? 'none' as const : 'auto' as const,
  accessibilityElementsHidden: covered,
  importantForAccessibility: covered ? 'no-hide-descendants' as const : 'auto' as const,
  'aria-hidden': covered,
});

export interface Layer {
  id: string;
  open: boolean;
  /** A deeper screen comes from the right, the cart from the bottom; search fades in where it stands. */
  from: 'right' | 'bottom' | 'fade';
  /** Also called while the layer leaves, so keep its data until it is opened again. */
  render: () => React.ReactNode;
}

/** The base screen stays mounted; the layers open over it, listed from bottom to top. */
export function LayerStack({ layers, children }: { layers: Layer[]; children: React.ReactNode }) {
  const topOpen = layers.reduce((top, layer, index) => (layer.open ? index : top), -1);
  return (
    <View style={styles.root}>
      <View style={styles.root} {...coveredProps(topOpen >= 0)}>
        <ActiveProvider active={topOpen < 0}>{children}</ActiveProvider>
      </View>
      {layers.map((layer, index) => <LayerView key={layer.id} layer={layer} active={index === topOpen} />)}
    </View>
  );
}

function LayerView({ layer, active }: { layer: Layer; active: boolean }) {
  const { open, from, render } = layer;
  const { mounted, progress, reduced } = usePresence(open, {
    enter: from === 'fade' ? motion.duration.micro : motion.duration.push,
    exit: from === 'fade' ? motion.duration.micro : motion.duration.pop,
    enterEasing: motion.easing.emphasized,
  });

  // The screen underneath stays mounted, so its text field would otherwise keep the keyboard up.
  useEffect(() => { if (open) Keyboard.dismiss(); }, [open]);

  if (!mounted) return null;
  const travel = progress.interpolate({ inputRange: [0, 1], outputRange: [motion.distance.push, 0] });
  return (
    <Animated.View
      {...coveredProps(!active)}
      style={[
        styles.layer,
        { opacity: progress },
        !reduced && from !== 'fade' && { transform: [from === 'right' ? { translateX: travel } : { translateY: travel }] },
      ]}
    >
      <ActiveProvider active={active}>{render()}</ActiveProvider>
    </Animated.View>
  );
}

const styles = appStyles({
  root: { flex: 1 },
  layer: { ...StyleSheet.absoluteFill, backgroundColor: colors.background },
});
