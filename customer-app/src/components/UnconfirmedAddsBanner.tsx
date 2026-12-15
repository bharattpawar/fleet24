import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Alert } from 'react-native';
import { colors, borderRadius, spacing } from '../theme/tokens';
import { useCart } from '../context/CartContext';
import { appStyles } from '../theme/appStyles';

/** Adds whose outcome is unknown, each with a retry that reuses its original id. */
export const UnconfirmedAddsBanner: React.FC = () => {
  const { unconfirmedAdds, retryConfirmation, cancelUnconfirmedAdd } = useCart();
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

  const cancel = async (mutationId: string) => {
    if (busyId) return;
    setBusyId(mutationId);
    try {
      const outcome = await cancelUnconfirmedAdd(mutationId);
      Alert.alert(
        outcome === 'applied' ? 'It was already added' : 'Add cancelled',
        outcome === 'applied' ? 'This item is in your cart. Remove it there if you do not want it.' : 'It is not in your cart and will not be added.',
      );
    } catch {
      Alert.alert('Could not cancel yet', 'We could not reach the server, so this add is still unconfirmed.');
    } finally {
      setBusyId(null);
    }
  };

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
          <TouchableOpacity disabled={busyId !== null} onPress={() => void cancel(add.mutationId)} accessibilityRole="button">
            <Text style={styles.dismiss}>Cancel this add</Text>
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
