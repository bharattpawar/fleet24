import React, { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { appStyles } from '../../theme/appStyles';
import { borderRadius, colors, spacing } from '../../theme/tokens';

/**
 * One box per digit. A single see-through input lies over the boxes, so typing, pasting and the
 * phone's own code suggestion all work as in any other field.
 */
export function CodeInput({ value, onChange, onSubmit, length = 6, label, disabled = false, wrong = false }: {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  length?: number;
  label: string;
  disabled?: boolean;
  wrong?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View>
      <View style={styles.boxes} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {Array.from({ length }, (_, index) => (
          <View
            key={index}
            style={[
              styles.box,
              disabled && styles.disabled,
              wrong && styles.wrong,
              focused && index === Math.min(value.length, length - 1) && styles.current,
            ]}
          >
            <Text style={styles.digit} maxFontSizeMultiplier={1.6}>{value[index] ?? ''}</Text>
          </View>
        ))}
      </View>
      <TextInput
        accessibilityLabel={label}
        style={styles.input}
        value={value}
        onChangeText={(text) => onChange(text.replace(/\D/g, '').slice(0, length))}
        keyboardType="number-pad"
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        editable={!disabled}
        autoFocus
        caretHidden
        selectionColor="transparent"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onSubmitEditing={onSubmit}
      />
    </View>
  );
}

const styles = appStyles({
  boxes: { flexDirection: 'row', gap: spacing.sm },
  box: { flex: 1, minWidth: 0, minHeight: 56, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.controlBorder, borderRadius: borderRadius.md, backgroundColor: colors.surface },
  current: { borderWidth: 2, borderColor: colors.primary },
  wrong: { borderColor: colors.rejected },
  disabled: { backgroundColor: colors.surfaceMuted },
  digit: { fontSize: 22, lineHeight: 28, fontWeight: '800', color: colors.textPrimary },
  input: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, color: 'transparent', backgroundColor: 'transparent', fontSize: 16 },
});
