import React from 'react';
import { ScrollView, View } from 'react-native';
import { appStyles } from '../../theme/appStyles';
import { home } from '../../theme/homeTheme';
import { Skeleton, SkeletonGroup } from '../ui/Skeleton';
import { TILE_HEIGHT } from './CategoryTiles';
import { CIRCLE, LIST_PHOTO } from './HomeSections';

/** The shape of Home below its header while the first reply is on its way. */
export function HomeSkeleton({ cuisines }: { cuisines: boolean }) {
  return (
    <SkeletonGroup>
      {cuisines && (
        <View style={styles.block}>
          <Skeleton width={190} height={20} />
          <ScrollView horizontal scrollEnabled={false} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.circles}>
            {[0, 1, 2, 3, 4].map((index) => (
              <View key={index} style={styles.circle}>
                <Skeleton width={CIRCLE} height={CIRCLE} radius={CIRCLE / 2} />
                <Skeleton width={52} height={11} />
              </View>
            ))}
          </ScrollView>
        </View>
      )}
      {!cuisines && (
        <View style={styles.block}>
          <Skeleton width={190} height={20} />
          <View style={styles.tiles}>{[0, 1, 2, 3].map((index) => <View key={index} style={styles.tile}><Skeleton height={TILE_HEIGHT} radius={16} /></View>)}</View>
        </View>
      )}
      <View style={styles.block}>
        <Skeleton width={220} height={20} />
        {[0, 1, 2, 3].map((index) => (
          <View key={index} style={styles.row}>
            <Skeleton width={LIST_PHOTO.width} height={LIST_PHOTO.height} radius={14} />
            <View style={styles.lines}>
              <Skeleton width="82%" height={16} />
              <Skeleton width="56%" height={12} />
              <Skeleton width="68%" height={12} />
            </View>
          </View>
        ))}
      </View>
    </SkeletonGroup>
  );
}

const styles = appStyles({
  block: { marginTop: 24, paddingHorizontal: home.gutter, gap: 12 },
  circles: { gap: 12 },
  circle: { width: CIRCLE, alignItems: 'center', gap: 8 },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1 },
  row: { flexDirection: 'row', gap: 12, padding: 10, borderRadius: 18, borderWidth: 1, borderColor: home.hairline },
  lines: { flex: 1, justifyContent: 'center', gap: 12 },
});
