import React from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../../theme/appStyles';
import { colors, spacing } from '../../theme/tokens';
import { ESTIMATE_NOTE } from '../../utils/groceryPrice';
import { Button } from '../Button';

export function GroceryLoading() {
  return (
    <View style={styles.center}>
      <ActivityIndicator color={colors.primary} size="large" />
      <Text style={styles.text}>Loading groceries…</Text>
    </View>
  );
}

/** Empty or failed list; pass `onRetry` when loading failed. */
export function GroceryMessage({ title, text, onRetry }: { title: string; text: string; onRetry?: () => void }) {
  return (
    <View style={styles.center}>
      <Ionicons name="basket-outline" size={44} color={colors.textMuted} />
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.text}>{text}</Text>
      {onRetry && <Button title="Try again" onPress={onRetry} />}
    </View>
  );
}

export function EstimateNote() {
  return (
    <View style={styles.note}>
      <Ionicons name="information-circle-outline" size={16} color={colors.primary} />
      <Text style={styles.noteText}>{ESTIMATE_NOTE}</Text>
    </View>
  );
}

const styles = appStyles({
  center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: spacing.xxxl },
  title: { fontSize: 16, fontWeight: '800', color: colors.textPrimary, textAlign: 'center' },
  text: { fontSize: 13, lineHeight: 19, color: colors.textSecondary, textAlign: 'center' },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, backgroundColor: colors.surfaceGreen },
  noteText: { flex: 1, fontSize: 12, lineHeight: 17, color: colors.primaryDark },
});
