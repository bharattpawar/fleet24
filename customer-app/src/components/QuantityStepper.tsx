import { appStyles } from '../theme/appStyles';
import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { colors, borderRadius, spacing } from '../theme/tokens';

interface QuantityStepperProps {
  quantity: number;
  onIncrement: () => void;
  onDecrement: () => void;
  disabled?: boolean;
  /** Names the item for screen readers. */
  itemName?: string;
}

export const QuantityStepper: React.FC<QuantityStepperProps> = ({
  quantity,
  onIncrement,
  onDecrement,
  disabled = false,
  itemName,
}) => {
  return (
    <View style={styles.container}>
      <TouchableOpacity
        style={styles.btn}
        onPress={onDecrement}
        accessibilityRole={itemName ? 'button' : undefined}
        accessibilityLabel={itemName ? `Remove one ${itemName}` : undefined}
        disabled={disabled}
        activeOpacity={0.7}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 4 }}
      >
        <Text style={styles.btnText}>−</Text>
      </TouchableOpacity>
      <Text style={styles.quantityText}>{quantity}</Text>
      <TouchableOpacity
        style={styles.btn}
        onPress={onIncrement}
        accessibilityRole={itemName ? 'button' : undefined}
        accessibilityLabel={itemName ? `Add one more ${itemName}` : undefined}
        disabled={disabled}
        activeOpacity={0.7}
        hitSlop={{ top: 8, bottom: 8, left: 4, right: 8 }}
      >
        <Text style={styles.btnText}>+</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = appStyles({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderRadius: 20,
    height: 32,
    minWidth: 84,
    justifyContent: 'space-between',
    shadowColor: colors.charcoal,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
    paddingHorizontal: 4,
  },
  btn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: {
    color: colors.primary,
    fontSize: 16,
    fontWeight: '800',
    lineHeight: 18,
  },
  quantityText: {
    color: colors.charcoal,
    fontSize: 13,
    fontWeight: '800',
    minWidth: 18,
    textAlign: 'center',
  },
});
