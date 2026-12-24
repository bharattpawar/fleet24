import { appStyles } from '../theme/appStyles';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, colors, spacing } from '../theme/tokens';
import { motion, useReducedMotion } from '../theme/motion';
import { useShake } from '../hooks/useShake';
import { cardPrice } from '../utils/money';
import { success } from '../utils/haptics';
import type { CartPromo } from '../context/CartContext';

interface Props {
  promo: CartPromo | null | undefined;
  canUseCoupons: boolean;
  onApply: (code: string) => Promise<void>;
  onRemove: () => Promise<void>;
  onLogin?: () => void;
}

/** Coupon code box in the cart: enter a code, see what it saves, or why it does not apply. */
export const CouponSection: React.FC<Props> = ({ promo, canUseCoupons, onApply, onRemove, onLogin }) => {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { shake, style: shaking } = useShake();

  const apply = async () => {
    if (!code.trim()) {
      shake();
      setError('Enter a coupon code.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onApply(code);
      setCode('');
      success();
    } catch (err) {
      shake();
      setError(err instanceof Error ? err.message : 'This coupon cannot be used.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await onRemove();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove the coupon.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.header}>Coupon</Text>

      {promo ? (
        <View style={[styles.appliedRow, !promo.applied && styles.refusedRow]}>
          {promo.applied ? <AcceptedTick key={promo.code} /> : <Ionicons name="alert-circle" size={24} color={colors.warningText} />}
          <View style={{ flex: 1 }}>
            <Text style={styles.code}>{promo.code}</Text>
            {promo.applied ? (
              <Text style={styles.saved}>You save {cardPrice(promo.discountAmount)} with this coupon</Text>
            ) : (
              <Text style={styles.notApplied}>{promo.message ?? 'This coupon does not apply right now.'}</Text>
            )}
          </View>
          <TouchableOpacity onPress={remove} style={styles.tap} disabled={busy} accessibilityRole="button" accessibilityLabel={`Remove coupon ${promo.code}`}>
            {busy ? <ActivityIndicator size="small" color={colors.primary} /> : <Text style={styles.action}>Remove</Text>}
          </TouchableOpacity>
        </View>
      ) : canUseCoupons ? (
        <Animated.View style={[styles.inputRow, error ? styles.inputWrong : null, shaking]}>
          <TextInput
            style={styles.input}
            placeholder="Enter coupon code"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="characters"
            autoCorrect={false}
            value={code}
            onChangeText={(t) => {
              setCode(t);
              if (error) setError(null);
            }}
            onSubmitEditing={apply}
            maxLength={30}
            accessibilityLabel="Coupon code"
          />
          <TouchableOpacity onPress={apply} style={styles.tap} disabled={busy} accessibilityRole="button" accessibilityLabel="Apply coupon">
            {busy ? <ActivityIndicator size="small" color={colors.primary} /> : <Text style={styles.action}>Apply</Text>}
          </TouchableOpacity>
        </Animated.View>
      ) : (
        <TouchableOpacity onPress={onLogin} disabled={!onLogin} style={styles.login} accessibilityRole="button">
          <Text style={styles.loginText}>Log in to use a coupon</Text>
        </TouchableOpacity>
      )}

      {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    </View>
  );
};

/** Pops in when the coupon is accepted. */
function AcceptedTick() {
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) { scale.setValue(1); return; }
    const pop = Animated.spring(scale, { toValue: 1, ...motion.spring.bouncy, useNativeDriver: motion.native });
    pop.start();
    return () => pop.stop();
  }, [reduced, scale]);
  return <Animated.View style={{ transform: [{ scale }] }}><Ionicons name="checkmark-circle" size={24} color={colors.success} /></Animated.View>;
}

const styles = appStyles({
  card: { backgroundColor: colors.surface, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: spacing.sm },
  header: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: colors.textPrimary },
  inputRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderWidth: 1, borderColor: colors.controlBorder, borderRadius: borderRadius.md, paddingLeft: spacing.md },
  inputWrong: { borderColor: colors.error },
  input: { flex: 1, minHeight: 46, paddingVertical: spacing.sm, fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  tap: { minHeight: 44, minWidth: 64, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.sm },
  action: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: colors.primary },
  appliedRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surfaceGreen, borderRadius: borderRadius.md, paddingLeft: spacing.md, paddingVertical: spacing.xs },
  refusedRow: { backgroundColor: colors.warningSurface },
  code: { fontSize: 14, lineHeight: 20, fontWeight: '800', color: colors.textPrimary, letterSpacing: 0.5 },
  saved: { fontSize: 12, lineHeight: 17, color: colors.success, fontWeight: '600' },
  notApplied: { fontSize: 12, lineHeight: 17, color: colors.warningText, fontWeight: '600' },
  login: { minHeight: 44, justifyContent: 'center' },
  loginText: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textSecondary },
  error: { fontSize: 12, lineHeight: 17, color: colors.error },
});
