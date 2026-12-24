import { appStyles } from '../theme/appStyles';
import React from 'react';
import { View } from 'react-native';
import { colors, borderRadius } from '../theme/tokens';

interface VegBadgeProps {
  isVeg: boolean;
  size?: number;
}

/** A dot for veg, a triangle for non-veg, so the mark does not depend on its colour. */
export const VegBadge: React.FC<VegBadgeProps> = ({ isVeg, size = 16 }) => {
  const color = isVeg ? colors.veg : colors.nonVeg;

  return (
    <View
      accessible
      accessibilityLabel={isVeg ? 'Veg' : 'Non-veg'}
      style={[
        styles.outer,
        {
          width: size,
          height: size,
          borderColor: color,
        },
      ]}
    >
      {isVeg
        ? <View style={[styles.dot, { width: size / 2, height: size / 2, backgroundColor: color }]} />
        : <View style={{ borderLeftWidth: size * 0.3, borderRightWidth: size * 0.3, borderBottomWidth: size * 0.5, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: color }} />}
    </View>
  );
};

const styles = appStyles({
  outer: {
    borderWidth: 1.5,
    borderRadius: borderRadius.sm - 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    borderRadius: 999,
  },
});
