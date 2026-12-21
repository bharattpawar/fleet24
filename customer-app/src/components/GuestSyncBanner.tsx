import React, { useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, borderRadius, spacing } from '../theme/tokens';
import { useCart } from '../context/CartContext';
import { appStyles } from '../theme/appStyles';

/**
 * Shown when items saved before signing in could not be moved into the account cart. Nothing is
 * dropped for the customer: they can retry, remove the items themselves, or (when the account cart
 * holds another restaurant or shop) choose which cart to keep.
 */
export const GuestSyncBanner: React.FC = () => {
  const { guestSync, retryGuestSync, discardUnsyncedGuestItems, resolveGuestConflict } = useCart();
  const [busy, setBusy] = useState(false);

  if (guestSync.status === 'idle') return null;

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } catch (err: unknown) {
      Alert.alert('Something went wrong', err instanceof Error && err.message ? err.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const confirmDiscard = () =>
    Alert.alert('Remove these items?', 'They will be removed for good and will not be added to your cart.', [
      { text: 'Keep them', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void run(discardUnsyncedGuestItems) },
    ]);

  if (guestSync.status === 'syncing') {
    return (
      <View style={styles.banner} accessibilityRole="alert">
        <ActivityIndicator size="small" color={colors.primary} />
        <Text style={styles.text}>Adding the items you saved before signing in…</Text>
      </View>
    );
  }

  const isConflict = guestSync.status === 'conflict';
  const names = guestSync.unresolved.map((item) => `${item.name} ×${item.quantity}`).join(', ');

  return (
    <View style={styles.banner} accessibilityRole="alert">
      <Ionicons name="alert-circle-outline" size={20} color={colors.primary} />
      <View style={styles.body}>
        <Text style={styles.title}>
          {isConflict ? 'Choose which cart to keep' : `${guestSync.unresolved.length} saved item${guestSync.unresolved.length === 1 ? '' : 's'} still to add`}
        </Text>
        <Text style={styles.text}>{guestSync.message ?? names}</Text>
        {names ? <Text style={styles.items}>{names}</Text> : null}
        {guestSync.unresolved.some((item) => item.uncertain) ? (
          <Text style={styles.text}>We could not confirm some items. Trying again is safe: they will not be added twice.</Text>
        ) : null}
        <View style={styles.actions}>
          {isConflict ? (
            <>
              <TouchableOpacity disabled={busy} onPress={() => void run(() => resolveGuestConflict('keep_account_cart'))} accessibilityRole="button">
                <Text style={styles.action}>Keep {guestSync.accountRestaurant || 'account'} cart</Text>
              </TouchableOpacity>
              <TouchableOpacity disabled={busy} onPress={() => void run(() => resolveGuestConflict('use_saved_items'))} accessibilityRole="button">
                <Text style={styles.action}>Use saved items</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <TouchableOpacity disabled={busy} onPress={() => void run(retryGuestSync)} accessibilityRole="button">
                <Text style={styles.action}>{busy ? 'Trying…' : 'Try again'}</Text>
              </TouchableOpacity>
              <TouchableOpacity disabled={busy} onPress={confirmDiscard} accessibilityRole="button">
                <Text style={[styles.action, styles.danger]}>Remove items</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>
    </View>
  );
};

const styles = appStyles({
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    margin: spacing.lg,
    padding: 12,
    borderRadius: borderRadius.lg,
    backgroundColor: '#FFF8E1',
    borderWidth: 1,
    borderColor: '#FFE082',
  },
  body: { flex: 1 },
  title: { fontSize: 14, fontWeight: '800', color: colors.textPrimary },
  text: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  items: { fontSize: 12, fontWeight: '700', color: colors.textPrimary, marginTop: 4 },
  actions: { flexDirection: 'row', gap: 18, marginTop: 10 },
  action: { fontSize: 13, fontWeight: '800', color: colors.primary },
  danger: { color: '#C74740' },
});
