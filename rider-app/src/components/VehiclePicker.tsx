import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../theme/appStyles';
import { borderRadius, colors, spacing } from '../theme/tokens';
import { VEHICLE_OPTIONS, type RiderVehicleType } from '../utils/riderOnboarding';

/** The vehicle types the server accepts, one row each. */
export function VehiclePicker({ value, onChange, disabled }: { value: string; onChange: (value: RiderVehicleType) => void; disabled?: boolean }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Vehicle type" style={styles.list}>
      {VEHICLE_OPTIONS.map((option) => {
        const isSelected = option.value === value;
        return (
          <TouchableOpacity
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ checked: isSelected, disabled }}
            disabled={disabled}
            activeOpacity={0.8}
            onPress={() => onChange(option.value)}
            style={[styles.option, isSelected && styles.optionSelected]}
          >
            <Text style={[styles.label, isSelected && styles.labelSelected]}>{option.label}</Text>
            <Ionicons name={isSelected ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={isSelected ? colors.primary : colors.controlBorder} />
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = appStyles({
  list: { gap: spacing.sm },
  option: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingHorizontal: spacing.lg, borderRadius: borderRadius.md, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface },
  optionSelected: { borderColor: colors.primary, backgroundColor: colors.surfaceGreen },
  label: { flex: 1, fontSize: 17, lineHeight: 23, fontWeight: '600', color: colors.textPrimary },
  labelSelected: { fontWeight: '800', color: colors.primary },
});
