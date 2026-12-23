import React from 'react';
import { KeyboardAvoidingView, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../theme/appStyles';
import { borderRadius, colors, spacing } from '../theme/tokens';

interface SetupFrameProps {
  onBack?: () => void;
  onLogout?: () => void;
  disabled?: boolean;
  /** Under the header, above everything that scrolls. */
  progress?: React.ReactNode;
  /** The main button, always in reach of the thumb. */
  footer: React.ReactNode;
  children: React.ReactNode;
}

/** The page around sign-up and the application status. */
export function SetupFrame({ onBack, onLogout, disabled, progress, footer, children }: SetupFrameProps) {
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
      <KeyboardAvoidingView style={styles.frame} behavior="padding">
        <View style={styles.header}>
          {onBack ? (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" disabled={disabled} onPress={onBack} style={styles.back}>
              <Ionicons name="arrow-back" size={26} color={colors.primaryDark} />
            </TouchableOpacity>
          ) : (
            <Text style={styles.wordmark}>Fleet24 Rider</Text>
          )}
          {onLogout && (
            <TouchableOpacity accessibilityRole="button" disabled={disabled} onPress={onLogout} style={styles.logout}>
              <Text style={styles.logoutText}>Log out</Text>
            </TouchableOpacity>
          )}
        </View>
        {progress}
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        <View style={styles.footer}>{footer}</View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** A problem that is not about one field, such as a refused request. */
export function SetupError({ children }: { children: string }) {
  return (
    <View accessibilityRole="alert" style={styles.error}>
      <Ionicons name="alert-circle" size={22} color={colors.error} />
      <Text style={styles.errorText}>{children}</Text>
    </View>
  );
}

const styles = appStyles({
  safe: { flex: 1, backgroundColor: colors.background },
  frame: { flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center' },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg },
  back: { width: 48, height: 48, marginLeft: -spacing.md, alignItems: 'center', justifyContent: 'center' },
  wordmark: { fontSize: 20, lineHeight: 26, fontWeight: '800', color: colors.primaryDark },
  logout: { minHeight: 48, justifyContent: 'center', paddingLeft: spacing.lg },
  logoutText: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.primary },
  scroll: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: spacing.xxxl },
  footer: { padding: spacing.lg, gap: spacing.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  error: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: borderRadius.sm, backgroundColor: colors.errorSurface },
  errorText: { flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.error },
});
