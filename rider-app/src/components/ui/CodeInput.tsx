import React, { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { appStyles } from '../../theme/appStyles';
import { borderRadius, colors, spacing } from '../../theme/tokens';

export const CODE_LENGTH = 6;

/** Six boxes drawn under one invisible field, so paste and SMS autofill work as usual. */
export function CodeInput({ value, onChange, hasError }: { value: string; onChange: (value: string) => void; hasError: boolean }) {
  const [focused, setFocused] = useState(false);
  const next = Math.min(value.length, CODE_LENGTH - 1);
  return (
    <View>
      <View style={styles.boxes} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {Array.from({ length: CODE_LENGTH }, (_, index) => (
          <View key={index} style={[styles.box, focused && index === next && styles.boxNext, hasError && styles.boxError]}>
            <Text style={styles.digit}>{value[index] ?? ''}</Text>
          </View>
        ))}
      </View>
      <TextInput
        accessibilityLabel="6-digit code"
        style={styles.input}
        value={value}
        onChangeText={(text) => onChange(text.replace(/\D/g, '').slice(0, CODE_LENGTH))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        keyboardType="number-pad"
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        autoFocus
        caretHidden
      />
    </View>
  );
}

const styles = appStyles({
  boxes: { flexDirection: 'row', gap: spacing.sm },
  box: { flex: 1, height: 60, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md, borderWidth: 1.5, borderColor: colors.controlBorder, backgroundColor: colors.surface },
  boxNext: { borderWidth: 2.5, borderColor: colors.primary },
  boxError: { borderColor: colors.error },
  digit: { fontSize: 26, lineHeight: 34, fontWeight: '800', color: colors.textPrimary },
  // Transparent, not hidden: a hidden field takes no touches and gets no autofill.
  input: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, opacity: 0.02, color: 'transparent', fontSize: 26 },
});
