import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../../theme/appStyles';
import { colors, spacing } from '../../theme/tokens';

/** A full-width line above the content: something needs attention, but the screen still works. */
export function Strip({ tone = 'warning', icon, children, actionLabel, onAction }: {
  tone?: 'warning' | 'error';
  icon: keyof typeof Ionicons.glyphMap;
  children: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const color = tone === 'error' ? colors.rejectedDark : colors.warningText;
  return (
    <View style={[styles.strip, { backgroundColor: tone === 'error' ? colors.errorSurface : colors.warningSurface }]} accessibilityRole="alert">
      <Ionicons name={icon} size={20} color={color} />
      <Text style={[styles.text, { color }]}>{children}</Text>
      {actionLabel && onAction ? (
        <TouchableOpacity style={styles.action} onPress={onAction} accessibilityRole="button">
          <Text style={[styles.actionText, { color }]}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = appStyles({
  strip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingLeft: spacing.md },
  text: { flex: 1, fontSize: 14, lineHeight: 19, fontWeight: '600', paddingVertical: spacing.sm, paddingRight: spacing.sm },
  action: { minHeight: 44, minWidth: 48, justifyContent: 'center', paddingHorizontal: spacing.md },
  actionText: { fontSize: 14, fontWeight: '800', textDecorationLine: 'underline' },
});
