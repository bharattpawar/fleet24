import React from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, colors, spacing } from '../theme/tokens';
import { appStyles } from '../theme/appStyles';
import { PressableScale } from './ui/PressableScale';

interface AvailabilityControlProps {
  isOnline: boolean;
  isLoading: boolean;
  error: string | null;
  onToggle: () => void;
}

/**
 * The rider's main control, fixed at the bottom of Home. One switch for assistive technology; it
 * stays busy, and keeps the old words, until the server confirms the change.
 */
export function AvailabilityControl({ isOnline, isLoading, error, onToggle }: AvailabilityControlProps) {
  const color = isOnline ? colors.primary : colors.textWhite;
  return (
    <View style={styles.dock}>
      {error && (
        <View style={styles.error} accessibilityRole="alert">
          <Ionicons name="alert-circle" size={20} color={colors.error} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}
      <PressableScale
        accessibilityRole="switch"
        accessibilityLabel="Rider availability"
        accessibilityHint={isOnline ? 'Stops new orders' : 'Starts getting orders'}
        accessibilityState={{ checked: isOnline, busy: isLoading, disabled: isLoading }}
        disabled={isLoading}
        onPress={onToggle}
        style={[styles.button, isOnline ? styles.goOffline : styles.goOnline, isLoading && styles.busy]}
      >
        {isLoading ? <ActivityIndicator color={color} /> : <Ionicons name="power" size={24} color={color} />}
        <Text style={[styles.buttonText, { color }]}>{isOnline ? 'Go offline' : 'Go online'}</Text>
      </PressableScale>
    </View>
  );
}

const styles = appStyles({
  dock: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.sm, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  // 64 high with its padding; it grows with the phone's text size.
  button: { minHeight: 56, paddingVertical: 18, borderRadius: borderRadius.lg, borderWidth: 2, borderColor: colors.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  goOnline: { backgroundColor: colors.primary },
  goOffline: { backgroundColor: colors.surface },
  busy: { opacity: 0.8 },
  buttonText: { fontSize: 20, lineHeight: 24, fontWeight: '800' },
  error: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: borderRadius.md, backgroundColor: colors.errorSurface },
  errorText: { flex: 1, fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.textPrimary },
});
