import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Alert } from 'react-native';
import { colors, borderRadius, spacing } from '../theme/tokens';
import { useCart } from '../context/CartContext';
import { appStyles } from '../theme/appStyles';

/** Adds whose outcome is unknown, each with a retry that reuses its original id. */
export const UnconfirmedAddsBanner: React.FC = () => {
  const { unconfirmedAdds, retryConfirmation, dismissUnconfirmedAdd } = useCart();
  const [busyId, setBusyId] = useState<string | null>(null);

  if (unconfirmedAdds.length === 0) return null;

  const retry = async (mutationId: string) => {
    if (busyId) return;
    setBusyId(mutationId);
    try {
      await retryConfirmation(mutationId);
    } catch (err: unknown) {
      Alert.alert('Still not confirmed', err instanceof Error && err.message ? err.message : 'Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  const dismiss = (mutationId: string) =>
    Alert.alert('Stop checking this item?', 'If it did reach us, it can still appear in your cart. Check the cart before paying.', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Dismiss', style: 'destructive', onPress: () => void dismissUnconfirmedAdd(mutationId) },
    ]);

  return (
    <View style={styles.banner} accessibilityRole="alert">
      <Text style={styles.title}>Not confirmed</Text>
      {unconfirmedAdds.map((add) => (
        <View key={add.mutationId} style={styles.row}>
          <Text style={styles.text}>
            {add.name} ×{add.quantity}
          </Text>
          <TouchableOpacity disabled={busyId !== null} onPress={() => void retry(add.mutationId)} accessibilityRole="button">
            <Text style={styles.action}>{busyId === add.mutationId ? 'Checking…' : 'Retry confirmation'}</Text>
          </TouchableOpacity>
          <TouchableOpacity disabled={busyId !== null} onPress={() => dismiss(add.mutationId)} accessibilityRole="button">
            <Text style={styles.dismiss}>Dismiss</Text>
          </TouchableOpacity>
        </View>
      ))}
    </View>
  );
};

const styles = appStyles({
  banner: {
    margin: spacing.lg,
    padding: 12,
    borderRadius: borderRadius.lg,
    backgroundColor: '#FFF8E1',
    borderWidth: 1,
    borderColor: '#FFE082',
  },
  title: { fontSize: 14, fontWeight: '800', color: colors.textPrimary },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 8 },
  text: { flex: 1, fontSize: 13, color: colors.textPrimary },
  action: { fontSize: 13, fontWeight: '800', color: colors.primary },
  dismiss: { fontSize: 12, color: colors.textSecondary },
});
