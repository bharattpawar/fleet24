import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, KeyboardAvoidingView, Modal, PanResponder, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePresence } from '../../hooks/usePresence';
import { appStyles } from '../../theme/appStyles';
import { motion } from '../../theme/motion';
import { borderRadius, colors, elevation, spacing } from '../../theme/tokens';

const MAX_HEIGHT = 0.88;
const CLOSE_DISTANCE = 80;
const FLICK_VELOCITY = 0.8;

interface BottomSheetProps {
  visible: boolean;
  title: string;
  /** Return false to keep the sheet open: a dragged sheet then slides back up. */
  onClose: () => void | boolean;
  /** Stays fixed under the scrolling content. */
  footer?: React.ReactNode;
  /** Long forms use the whole allowed height, so the sheet does not jump as fields appear. */
  full?: boolean;
  /** Where the content starts, for a long list with a choice already made in it. */
  startAt?: number;
  children?: React.ReactNode;
}

/** The one bottom sheet: back button, backdrop, close button and a drag on its top all call `onClose`. */
export function BottomSheet(props: BottomSheetProps) {
  const [height, setHeight] = useState(0);
  // Android lays the window out a second time as it appears, so the sheet stays hidden until then.
  const [shown, setShown] = useState(false);
  // The sheet waits, off screen, until its height is known: that is how far it has to travel.
  const { mounted, progress, reduced } = usePresence(props.visible, {
    enter: motion.duration.sheetIn,
    exit: motion.duration.sheetOut,
    ready: height > 0 && shown,
    animateFirst: true,
  });
  if (!mounted) {
    if (shown) setShown(false);
    return null;
  }
  return <SheetContent {...props} progress={progress} reduced={reduced} height={height} shown={shown} onHeight={setHeight} onShow={() => setShown(true)} />;
}

function SheetContent({ title, onClose, footer, full, startAt, children, progress, reduced, height, shown, onHeight, onShow }: BottomSheetProps & {
  progress: Animated.Value;
  reduced: boolean;
  height: number;
  shown: boolean;
  onHeight: (height: number) => void;
  onShow: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const titleRef = useRef<React.ComponentRef<typeof Text>>(null);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const started = useRef(false);
  const [drag] = useState(() => new Animated.Value(0));

  const pan = useMemo(() => {
    const settle = () => Animated.spring(drag, { toValue: 0, ...motion.spring.gentle, overshootClamping: true, useNativeDriver: motion.native }).start();
    return PanResponder.create({
      // Android sends no moves at all unless the touch was claimed when it started.
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, gesture) => gesture.dy > 4 && gesture.dy > Math.abs(gesture.dx),
      onPanResponderMove: (_, gesture) => drag.setValue(Math.max(0, gesture.dy)),
      onPanResponderRelease: (_, gesture) => {
        if (gesture.dy > CLOSE_DISTANCE || (gesture.dy > 0 && gesture.vy > FLICK_VELOCITY)) {
          if (onClose() === false) settle();
        } else settle();
      },
      onPanResponderTerminate: settle,
    });
  }, [drag, onClose]);

  useEffect(() => {
    if (height > 0 && titleRef.current) AccessibilityInfo.sendAccessibilityEvent?.(titleRef.current, 'focus');
  }, [height]);

  const travel = progress.interpolate({ inputRange: [0, 1], outputRange: [height || windowHeight, 0] });

  return (
    <Modal transparent visible animationType="none" statusBarTranslucent navigationBarTranslucent onShow={onShow} onRequestClose={() => { onClose(); }}>
      {/* The top padding keeps the title clear of the status bar when the keyboard pushes the sheet up. */}
      <KeyboardAvoidingView style={[styles.root, { paddingTop: insets.top }]} behavior="padding">
        {/* The scrim only fades; it never travels with the sheet. */}
        <Animated.View style={[styles.scrim, { opacity: progress }]}>
          <TouchableOpacity style={styles.fill} activeOpacity={1} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        </Animated.View>
        <Animated.View
          role="dialog"
          aria-modal
          accessibilityLabel={title}
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
          onLayout={(event) => onHeight(Math.ceil(event.nativeEvent.layout.height))}
          style={[
            styles.sheet,
            { maxHeight: windowHeight * MAX_HEIGHT, paddingBottom: insets.bottom + spacing.lg },
            full && { height: windowHeight * MAX_HEIGHT, flexShrink: 1 },
            // Reduced motion: a fade in place, which still has to wait for the first layout.
            reduced && height > 0
              ? { opacity: progress }
              : { transform: [{ translateY: Animated.add(travel, drag) }] },
            !shown && styles.hidden,
          ]}
        >
          <View {...pan.panHandlers}>
            <View style={styles.handle} />
            <View style={styles.titleRow}>
              <Text ref={titleRef} style={styles.title} accessibilityRole="header">{title}</Text>
              <TouchableOpacity style={styles.close} onPress={onClose} accessibilityRole="button" accessibilityLabel={`Close ${title}`}>
                <Ionicons name="close" size={24} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>
          </View>
          <ScrollView
            ref={scroll}
            onContentSizeChange={() => {
              if (startAt && !started.current) scroll.current?.scrollTo({ y: startAt, animated: false });
              started.current = true;
            }}
            style={[styles.body, full && styles.bodyFull]}
            contentContainerStyle={styles.bodyContent}
            bounces={false}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = appStyles({
  root: { flex: 1, justifyContent: 'flex-end' },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: colors.scrim },
  fill: { flex: 1 },
  sheet: {
    width: '100%',
    // Gives way when the keyboard takes part of the screen.
    flexShrink: 1,
    maxWidth: 560,
    alignSelf: 'center',
    backgroundColor: colors.surface,
    borderTopLeftRadius: borderRadius.xl,
    borderTopRightRadius: borderRadius.xl,
    boxShadow: elevation.sheet,
  },
  hidden: { opacity: 0 },
  handle: { alignSelf: 'center', marginTop: spacing.md, marginBottom: spacing.xs, width: 36, height: 4, borderRadius: 2, backgroundColor: colors.border },
  titleRow: { flexDirection: 'row', alignItems: 'center', paddingLeft: spacing.xl, paddingRight: spacing.sm },
  title: { flex: 1, fontSize: 20, lineHeight: 26, fontWeight: '800', color: colors.textPrimary },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  body: { flexGrow: 0, flexShrink: 1 },
  bodyFull: { flexGrow: 1, flexBasis: 0 },
  bodyContent: { paddingHorizontal: spacing.xl, paddingTop: spacing.xs },
  footer: { paddingHorizontal: spacing.xl, paddingTop: spacing.xl, gap: spacing.md },
});
