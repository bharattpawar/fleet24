import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../../theme/appStyles';
import { colors } from '../../theme/tokens';
import type { GroceryProduct } from '../../api/grocery';
import { useGroceryCart } from '../../context/GroceryCartContext';
import { toCartProduct, useGroceryCartActions } from '../../hooks/useGroceryCartActions';
import { QuantityStepper } from '../QuantityStepper';

/** Add button that turns into a − / + stepper once the product is in the grocery cart. */
export function GroceryAddControl({ product, onRequireAuth }: { product: GroceryProduct; onRequireAuth: () => void }) {
  const { quantityOf } = useGroceryCart();
  const { change } = useGroceryCartActions(onRequireAuth);
  const quantity = quantityOf(product.id);
  const line = toCartProduct(product);

  return (
    <View style={styles.slot}>
      {quantity > 0 ? (
        <QuantityStepper
          itemName={product.name}
          quantity={quantity}
          onIncrement={() => change(line, 1)}
          onDecrement={() => change(line, -1)}
        />
      ) : product.isAvailable ? (
        <TouchableOpacity style={styles.add} activeOpacity={0.85} onPress={() => change(line, 1)} accessibilityRole="button" accessibilityLabel={`Add ${product.name} to cart`}>
          <Text style={styles.addText}>Add</Text>
          <Ionicons name="add" size={14} color={colors.primary} />
        </TouchableOpacity>
      ) : (
        <View style={styles.unavailable}><Text style={styles.unavailableText}>Unavailable</Text></View>
      )}
    </View>
  );
}

const styles = appStyles({
  slot: { minHeight: 44, justifyContent: 'center' },
  add: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: '#D8E5DC', backgroundColor: colors.surface, boxShadow: '0px 3px 10px rgba(20, 55, 30, 0.09)' },
  addText: { fontSize: 15, fontWeight: '800', color: colors.primary },
  unavailable: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.surfaceMuted },
  unavailableText: { fontSize: 12, color: colors.textSecondary },
});
