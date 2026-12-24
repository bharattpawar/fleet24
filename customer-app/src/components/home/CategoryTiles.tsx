import React from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { appStyles } from '../../theme/appStyles';
import { home } from '../../theme/homeTheme';
import { PressableScale } from '../ui/PressableScale';

const PER_ROW = 4;
const MAX_TILES = 8;
const GAP = 8;
export const TILE_HEIGHT = 92;

/** What the grocery shops near you sell. There is no category artwork yet, so no picture pretends to be one. */
export function CategoryTiles({ categories, selected, onPress }: {
  /** The most common first. */
  categories: { id: string; name: string }[];
  selected: string;
  onPress: (id: string, name: string) => void;
}) {
  const { width, fontScale } = useWindowDimensions();
  if (!categories.length) return null;
  const perRow = width >= 600 ? MAX_TILES : fontScale > 1.15 ? PER_ROW - 1 : PER_ROW; // Larger text needs wider tiles.
  const tileWidth = Math.floor((width - home.gutter * 2 - GAP * (perRow - 1)) / perRow);
  return (
    <View style={styles.block}>
      <Text style={styles.title} accessibilityRole="header">Shop by category</Text>
      <View style={styles.tiles}>
        {categories.slice(0, MAX_TILES).map(({ id, name }) => {
          const on = id === selected;
          return (
            // Android draws a background added later without its round corners, so the chosen tile gets a new view.
            <PressableScale key={`${id}:${on}`} style={[styles.tile, { width: tileWidth }, on && styles.tileOn]} onPress={() => onPress(id, name)} accessibilityLabel={name} accessibilityState={{ selected: on }}>
              <View style={styles.icon}><Ionicons name={on ? 'basket' : 'basket-outline'} size={20} color={home.accent} /></View>
              <Text style={styles.label} numberOfLines={2} maxFontSizeMultiplier={1.2}>{name}</Text>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

const styles = appStyles({
  block: { marginTop: 24, marginHorizontal: home.gutter },
  title: { color: home.ink, fontSize: 20, lineHeight: 26, fontWeight: '800', letterSpacing: -0.3, marginBottom: 12 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  tile: { minHeight: TILE_HEIGHT, alignItems: 'center', gap: 6, paddingTop: 10, paddingBottom: 8, paddingHorizontal: 4, borderRadius: 16, borderWidth: 1, borderColor: home.hairline, backgroundColor: home.sheet },
  tileOn: { borderColor: home.accent, backgroundColor: home.accentSoft },
  icon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: home.accentSoft },
  label: { color: home.ink, fontSize: 12, lineHeight: 15, fontWeight: '600', textAlign: 'center' },
});
