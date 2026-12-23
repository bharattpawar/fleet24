import React from 'react';
import { View } from 'react-native';
import { appStyles } from '../../theme/appStyles';
import { colors } from '../../theme/tokens';

/** The green or red food mark used across India. */
export function VegMark({ veg }: { veg: boolean }) {
  const color = veg ? colors.vegGreen : colors.nonVegRed;
  return (
    <View style={[styles.box, { borderColor: color }]} accessible accessibilityLabel={veg ? 'Veg' : 'Non-veg'}>
      <View style={[styles.dot, { backgroundColor: color }]} />
    </View>
  );
}

const styles = appStyles({
  box: { width: 16, height: 16, borderWidth: 1.5, borderRadius: 3, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  dot: { width: 7, height: 7, borderRadius: 4 },
});
