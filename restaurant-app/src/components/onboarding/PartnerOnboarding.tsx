import React from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../../theme/appStyles';
import { borderRadius, colors, spacing } from '../../theme/tokens';
import { Button } from '../ui/Button';

/** The frame of the sign-up and status screens: who you are at the top, the main action fixed at the bottom. */
export function PartnerOnboarding({ caption, onExit, exitLabel = 'Log out', disabled, scrollRef, footer, children }: {
  caption: string;
  onExit: () => void;
  exitLabel?: string;
  disabled?: boolean;
  scrollRef?: React.Ref<React.ComponentRef<typeof ScrollView>>;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.top}>
          <View style={styles.flex}>
            <Text style={styles.wordmark}>Fleet24</Text>
            <Text style={styles.caption}>{caption}</Text>
          </View>
          <Button title={exitLabel} variant="quiet" disabled={disabled} onPress={onExit} />
        </View>
        <ScrollView ref={scrollRef} style={styles.flex} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          {children}
        </ScrollView>
        {footer ? <View style={styles.footer}><View style={styles.footerInner}>{footer}</View></View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** A filled bar for each step that is done or open. The words say the same, so colour is never the only sign. */
export function StepProgress({ step, total, label }: { step: number; total: number; label: string }) {
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: total, now: Math.min(step, total) }}>
      <View style={styles.bars}>
        {Array.from({ length: total }, (_, index) => <View key={index} style={[styles.bar, index < step && styles.barDone]} />)}
      </View>
      <Text style={styles.stepText}>{label}</Text>
    </View>
  );
}

export function OnboardingNotice({ children, error = false, icon = 'information-circle-outline' }: { children: React.ReactNode; error?: boolean; icon?: keyof typeof Ionicons.glyphMap }) {
  return (
    <View style={[styles.notice, error && styles.noticeError]} accessibilityRole={error ? 'alert' : undefined}>
      <Ionicons name={error ? 'alert-circle-outline' : icon} size={20} color={error ? colors.rejectedDark : colors.primary} />
      <Text style={[styles.noticeText, error && styles.noticeErrorText]}>{children}</Text>
    </View>
  );
}

const styles = appStyles({
  flex: { flex: 1, minWidth: 0 },
  screen: { flex: 1, backgroundColor: colors.background },
  top: { width: '100%', maxWidth: 600, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingLeft: spacing.lg, paddingRight: spacing.sm, paddingVertical: spacing.sm },
  wordmark: { fontSize: 20, lineHeight: 26, fontWeight: '900', color: colors.primary },
  caption: { fontSize: 13, lineHeight: 18, color: colors.textSecondary },
  content: { width: '100%', maxWidth: 600, alignSelf: 'center', gap: spacing.lg, padding: spacing.lg, paddingBottom: spacing.xxxl },
  footer: { borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  footerInner: { width: '100%', maxWidth: 600, alignSelf: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  bars: { flexDirection: 'row', gap: 6 },
  bar: { flex: 1, height: 6, borderRadius: borderRadius.full, backgroundColor: colors.borderMedium },
  barDone: { backgroundColor: colors.primary },
  stepText: { marginTop: spacing.sm, fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.textSecondary },
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.md, borderRadius: borderRadius.md, backgroundColor: colors.surfaceGreen },
  noticeError: { backgroundColor: colors.errorSurface },
  noticeText: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.textPrimary },
  noticeErrorText: { fontWeight: '600', color: colors.rejectedDark },
});
