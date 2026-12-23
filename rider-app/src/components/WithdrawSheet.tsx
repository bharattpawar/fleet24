import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { appStyles } from '../theme/appStyles';
import { borderRadius, colors, spacing } from '../theme/tokens';
import { payoutProblem } from '../utils/riderDisplay';
import { BottomSheet } from './ui/BottomSheet';
import { Button } from './ui/Button';
import { Field } from './ui/Field';

const QUICK_AMOUNTS = [100, 250, 500];

interface WithdrawSheetProps {
  visible: boolean;
  available: number;
  onClose: () => void;
  /** Rejects with a message the rider can read. */
  onSubmit: (amount: number) => Promise<void>;
}

export function WithdrawSheet({ visible, available, onClose, onSubmit }: WithdrawSheetProps) {
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  const change = (value: string) => {
    setAmount(value);
    setError(null);
  };
  const close = () => {
    // Closing now would hide whether the request went through.
    if (isSending) return;
    setError(null);
    onClose();
  };
  const submit = async () => {
    if (isSending || !visible) return;
    const problem = payoutProblem(amount, available);
    setError(problem);
    if (problem) return;
    setIsSending(true);
    try {
      await onSubmit(parseFloat(amount));
      setAmount('');
    } catch (err: any) {
      setError(err?.message || 'Failed to submit payout request');
    } finally {
      setIsSending(false);
    }
  };

  const chips = [
    ...QUICK_AMOUNTS.filter((value) => value < available).map((value) => ({ label: `₹${value}`, value: String(value) })),
    ...(available > 0 ? [{ label: 'All', value: available.toFixed(2) }] : []),
  ];

  return (
    <BottomSheet visible={visible} title="Withdraw earnings" onClose={close} footer={<Button title="Confirm withdrawal" height={64} loading={isSending} onPress={submit} />}>
      <Text style={styles.text}>Available balance: ₹{available.toFixed(2)}. Payouts are transferred to your registered bank account / UPI.</Text>
      <Field label="Amount" prefix="₹" large value={amount} onChangeText={change} keyboardType="decimal-pad" placeholder="0" error={error} editable={!isSending} autoFocus onSubmitEditing={submit} />
      <View style={styles.chips}>
        {chips.map((chip) => (
          <TouchableOpacity
            key={chip.label}
            accessibilityRole="button"
            accessibilityLabel={chip.label === 'All' ? `All, ₹${chip.value}` : chip.label}
            disabled={isSending}
            onPress={() => change(chip.value)}
            style={[styles.chip, amount === chip.value && styles.chipSelected]}
          >
            <Text style={styles.chipText}>{chip.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </BottomSheet>
  );
}

const styles = appStyles({
  text: { fontSize: 16, lineHeight: 23, color: colors.textPrimary, marginBottom: spacing.lg },
  chips: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  chip: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surfaceGreen },
  chipSelected: { borderColor: colors.primary },
  chipText: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.primary },
});
