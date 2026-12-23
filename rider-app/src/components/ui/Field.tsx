import React, { useState } from 'react';
import { Text, TextInput, TextInputProps, View } from 'react-native';
import { appStyles } from '../../theme/appStyles';
import { borderRadius, colors, spacing } from '../../theme/tokens';

interface FieldProps extends Omit<TextInputProps, 'style'> {
  label: string;
  error?: string | null;
  /** Fixed text in front of the value, such as "+91" or "₹". */
  prefix?: string;
  /** For an amount or a phone number. */
  large?: boolean;
}

/** One labelled text field. The error takes the place under it, next to what has to be fixed. */
export function Field({ label, error, prefix, large = false, onFocus, onBlur, ...input }: FieldProps) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.box, focused && styles.boxFocused, !!error && styles.boxError]}>
        {prefix ? <Text style={[styles.prefix, large && styles.large]}>{prefix}</Text> : null}
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={colors.textMuted}
          autoCorrect={false}
          {...input}
          style={[styles.input, large && styles.large]}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
        />
      </View>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = appStyles({
  field: { gap: spacing.sm },
  label: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.textPrimary },
  box: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 56, paddingHorizontal: spacing.lg, borderRadius: borderRadius.md, borderWidth: 1.5, borderColor: colors.controlBorder, backgroundColor: colors.surface },
  boxFocused: { borderColor: colors.primary },
  boxError: { borderColor: colors.error },
  prefix: { fontSize: 18, fontWeight: '800', color: colors.textPrimary },
  // The box shows the focus. minWidth lets the field shrink next to its prefix.
  input: { flex: 1, minWidth: 0, minHeight: 54, paddingVertical: spacing.sm, fontSize: 18, color: colors.textPrimary, outlineWidth: 0 },
  large: { fontSize: 26, fontWeight: '800' },
  error: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.error },
});
