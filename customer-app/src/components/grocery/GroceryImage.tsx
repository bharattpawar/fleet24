import React, { useState } from 'react';
import { Image, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../../theme/appStyles';
import { colors } from '../../theme/tokens';
import { resolveImage } from '../../utils/imageRef';

const ICONS: [RegExp, keyof typeof Ionicons.glyphMap][] = [
  [/fruit|veg|potato|onion|tomato|banana/i, 'leaf-outline'],
  [/dairy|milk|egg|curd|butter/i, 'egg-outline'],
  [/oil|masala|powder|salt/i, 'flask-outline'],
  [/drink|juice|cola/i, 'wine-outline'],
  [/personal|soap|toothpaste/i, 'water-outline'],
  [/household|detergent|dishwash/i, 'home-outline'],
];

/** Fills its parent with the grocery photo, or an icon placeholder when there is none. */
export function GroceryImage({ source, name, iconSize = 34 }: { source: string | null; name: string; iconSize?: number }) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const image = source !== failedSource ? resolveImage(source) : null;
  if (image) {
    return <Image source={image} style={styles.image} resizeMode="contain" accessible={false} alt="" onError={() => setFailedSource(source)} />;
  }
  return (
    <View style={styles.placeholder}>
      <Ionicons name={ICONS.find(([pattern]) => pattern.test(name))?.[1] ?? 'basket-outline'} size={iconSize} color={colors.primary} />
    </View>
  );
}

const styles = appStyles({
  image: { width: '100%', height: '100%' },
  placeholder: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceGreen },
});
