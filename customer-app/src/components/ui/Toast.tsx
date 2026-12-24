import React, { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Alert, Animated, PanResponder, Platform, Text, TouchableOpacity, View } from 'react-native';
import { usePresence } from '../../hooks/usePresence';
import { appStyles } from '../../theme/appStyles';
import { motion } from '../../theme/motion';
import { borderRadius, colors, elevation, spacing } from '../../theme/tokens';

const STAY = 3000;
const STAY_WITH_ACTION = 5000;
const SWIPE_DISTANCE = 40;

export interface ToastOptions {
  title?: string;
  message: string;
  action?: { label: string; onPress: () => void };
  /** Milliseconds on screen, when the usual time is wrong. */
  stay?: number;
}

let present: ((toast: ToastOptions) => void) | null = null;

/**
 * Says what just happened, without stopping the customer. Not for payment problems, and not for
 * anything that needs an answer. Falls back to the system dialog when no host is on screen.
 */
export function showToast(toast: ToastOptions) {
  if (present) present(toast);
  else if (toast.title) Alert.alert(toast.title, toast.message);
  else Alert.alert(toast.message);
}

/** Mounted once, near the root. `bottom` is what the toast has to stay clear of. */
export function ToastHost({ bottom }: { bottom: number }) {
  const [toast, setToast] = useState<(ToastOptions & { id: number }) | null>(null);

  useEffect(() => {
    let id = 0;
    const show = (next: ToastOptions) => {
      id += 1;
      setToast({ ...next, id });
      // Android announces it through the live region below.
      if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility([next.title, next.message].filter(Boolean).join('. '));
    };
    present = show;
    return () => {
      if (present === show) present = null;
    };
  }, []);

  return toast ? <ToastMessage key={toast.id} toast={toast} bottom={bottom} /> : null;
}

function ToastMessage({ toast, bottom }: { toast: ToastOptions; bottom: number }) {
  const [visible, setVisible] = useState(true);
  const { mounted, progress, reduced } = usePresence(visible, {
    enter: motion.duration.toastIn,
    exit: motion.duration.toastOut,
    animateFirst: true,
  });

  useEffect(() => {
    const timer = setTimeout(() => setVisible(false), toast.stay ?? (toast.action ? STAY_WITH_ACTION : STAY));
    return () => clearTimeout(timer);
  }, [toast.action, toast.stay]);

  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dx) > 8 || gesture.dy > 8,
    onPanResponderRelease: (_, gesture) => {
      if (Math.abs(gesture.dx) > SWIPE_DISTANCE || gesture.dy > SWIPE_DISTANCE) setVisible(false);
    },
  }), []);

  if (!mounted) return null;
  const { title, message, action } = toast;
  return (
    <View style={[styles.position, { bottom }]} pointerEvents="box-none">
      <Animated.View
        {...pan.panHandlers}
        accessibilityLiveRegion="polite"
        style={[
          styles.toast,
          { opacity: progress },
          !reduced && { transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] },
        ]}
      >
        <TouchableOpacity style={styles.words} activeOpacity={1} onPress={() => setVisible(false)} accessibilityHint="Dismisses this message">
          {title ? <Text style={styles.title}>{title}</Text> : null}
          <Text style={styles.message}>{message}</Text>
        </TouchableOpacity>
        {action ? (
          <TouchableOpacity
            style={styles.action}
            accessibilityRole="button"
            onPress={() => {
              setVisible(false);
              action.onPress();
            }}
          >
            <Text style={styles.actionText}>{action.label}</Text>
          </TouchableOpacity>
        ) : null}
      </Animated.View>
    </View>
  );
}

const styles = appStyles({
  position: { position: 'absolute', left: spacing.lg, right: spacing.lg, alignItems: 'center', zIndex: 1000 },
  toast: { width: '100%', maxWidth: 480, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.charcoal, borderRadius: borderRadius.md, boxShadow: elevation.floating },
  words: { flex: 1, minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  title: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.surface },
  message: { fontSize: 14, lineHeight: 20, color: colors.surface },
  action: { minWidth: 48, minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.lg },
  actionText: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.citrusLime },
});
