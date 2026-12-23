import React, { useState } from 'react';
import { Text, TextInput, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../../theme/appStyles';
import { borderRadius, colors, spacing } from '../../theme/tokens';
import { PartnerWording } from '../../utils/partnerWording';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';

interface DeclineSheetProps {
  visible: boolean;
  orderNumber?: string;
  words: PartnerWording;
  reason: string;
  onReason: (reason: string) => void;
  onConfirm: () => void;
  onClose: () => void;
}

export function DeclineSheet({ visible, orderNumber, words, reason, onReason, onConfirm, onClose }: DeclineSheetProps) {
  // The number stays in the title while the sheet leaves.
  const [shownNumber, setShownNumber] = useState(orderNumber);
  if (orderNumber && orderNumber !== shownNumber) setShownNumber(orderNumber);
  const own = words.rejectionReasons.includes(reason) ? '' : reason;

  return (
    <BottomSheet
      visible={visible}
      title={`Decline order #${shownNumber ?? ''}?`}
      onClose={onClose}
      footer={
        <>
          <Button title="Decline order" variant="destructive" onPress={() => visible && onConfirm()} />
          <Button title="Go back" variant="secondary" onPress={onClose} />
        </>
      }
    >
      <Text style={styles.hint}>{words.rejectionHint}</Text>
      {words.rejectionReasons.map((option) => {
        const checked = option === reason;
        return (
          <TouchableOpacity
            key={option}
            style={styles.row}
            onPress={() => onReason(option)}
            accessibilityRole="radio"
            accessibilityState={{ checked }}
          >
            <Ionicons name={checked ? 'radio-button-on' : 'radio-button-off'} size={22} color={checked ? colors.primary : colors.controlBorder} />
            <Text style={[styles.option, checked && styles.optionChecked]}>{option}</Text>
          </TouchableOpacity>
        );
      })}
      <Text style={styles.label}>Another reason</Text>
      <TextInput
        style={styles.input}
        value={own}
        onChangeText={(text) => onReason(text || words.rejectionReasons[0])}
        placeholder="Write it here"
        placeholderTextColor={colors.textMuted}
        accessibilityLabel="Another reason"
      />
    </BottomSheet>
  );
}

const styles = appStyles({
  hint: { fontSize: 14, lineHeight: 20, color: colors.textSecondary, marginBottom: spacing.xs },
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  option: { flex: 1, fontSize: 16, lineHeight: 22, color: colors.textPrimary },
  optionChecked: { fontWeight: '600' },
  label: { marginTop: spacing.sm, marginBottom: 6, fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textPrimary },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.controlBorder, borderRadius: borderRadius.md, paddingHorizontal: spacing.md, fontSize: 16, color: colors.textPrimary },
});
