import React, { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { appStyles } from '../theme/appStyles';
import { borderRadius, colors, spacing } from '../theme/tokens';

export const OTP_LENGTH = 6;

/** Six boxes drawn under one invisible field, so pasting and filling in from the SMS both work. */
export function OtpBoxes({ value, onChange, wrong }: { value: string; onChange: (text: string) => void; wrong: boolean }) {
  const [focused, setFocused] = useState(false);
  return (
    <View>
      <View style={styles.row} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {Array.from({ length: OTP_LENGTH }, (_, index) => (
          <View key={index} style={[styles.box, focused && index === Math.min(value.length, OTP_LENGTH - 1) && styles.active, wrong && styles.wrong]}>
            <Text style={styles.digit} maxFontSizeMultiplier={1.3}>{value[index] ?? ''}</Text>
          </View>
        ))}
      </View>
      <TextInput
        style={styles.field}
        value={value}
        onChangeText={onChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        accessibilityLabel="6-digit code"
        keyboardType="number-pad"
        autoComplete="sms-otp"
        textContentType="oneTimeCode"
        maxLength={OTP_LENGTH}
        caretHidden
        selectTextOnFocus
        autoFocus
      />
    </View>
  );
}

const styles = appStyles({
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  box: { flex: 1, maxWidth: 56, height: 56, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.controlBorder, borderRadius: borderRadius.md, backgroundColor: colors.surface },
  active: { borderWidth: 2, borderColor: colors.primary },
  wrong: { borderColor: colors.error },
  digit: { fontSize: 24, lineHeight: 30, fontWeight: '800', color: colors.textPrimary },
  // Invisible, but still the thing that is tapped, read out and typed into.
  field: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, opacity: 0.02, color: 'transparent' },
});
