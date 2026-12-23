import React, { useState } from 'react';
import { Text, TextInput, TextInputProps, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../../theme/appStyles';
import { borderRadius, colors, spacing } from '../../theme/tokens';

/** Label above, then the control, then what is wrong with it or a hint. */
export function FieldShell({ label, hint, error, children }: { label?: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <View style={styles.shell}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      {children}
      {error ? (
        <View style={styles.errorRow} accessibilityRole="alert">
          <Ionicons name="alert-circle" size={16} color={colors.rejectedDark} />
          <Text style={styles.error}>{error}</Text>
        </View>
      ) : hint ? (
        <Text style={styles.hint}>{hint}</Text>
      ) : null}
    </View>
  );
}

export interface FieldProps extends Omit<TextInputProps, 'style'> {
  label: string;
  hint?: string;
  error?: string;
  inputRef?: React.Ref<React.ComponentRef<typeof TextInput>>;
}

export function Field({ label, hint, error, inputRef, onFocus, onBlur, multiline, ...rest }: FieldProps) {
  const [focused, setFocused] = useState(false);
  return (
    <FieldShell label={label} hint={hint} error={error}>
      <TextInput
        ref={inputRef}
        accessibilityLabel={error ? `${label}. ${error}` : label}
        placeholderTextColor={colors.textMuted}
        multiline={multiline}
        {...rest}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        style={[styles.input, multiline && styles.multiline, focused && styles.focused, Boolean(error) && styles.wrong]}
      />
    </FieldShell>
  );
}

const styles = appStyles({
  shell: { gap: 6 },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textPrimary },
  input: { minHeight: 50, borderWidth: 1, borderColor: colors.controlBorder, borderRadius: borderRadius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, backgroundColor: colors.surface, fontSize: 16, color: colors.textPrimary },
  multiline: { minHeight: 88, textAlignVertical: 'top' },
  // The border grows inwards, so nothing moves on focus.
  focused: { borderColor: colors.primary, borderWidth: 2, paddingHorizontal: spacing.md - 1, paddingVertical: spacing.sm - 1 },
  wrong: { borderColor: colors.rejected },
  errorRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  error: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.rejectedDark },
  hint: { fontSize: 13, lineHeight: 18, color: colors.textSecondary },
});
