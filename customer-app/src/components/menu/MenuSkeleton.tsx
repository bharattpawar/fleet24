import React from 'react';
import { View } from 'react-native';
import { appStyles } from '../../theme/appStyles';
import { borderRadius, colors, spacing } from '../../theme/tokens';
import { Skeleton, SkeletonGroup } from '../ui/Skeleton';
import { DISH_PHOTO } from '../MenuItemCard';

/** Dish rows, or a grid of packs, while the menu is on its way. */
export function MenuSkeleton({ gridItemWidth }: { gridItemWidth?: number }) {
  if (gridItemWidth) {
    return (
      <SkeletonGroup style={styles.grid}>
        {[0, 1, 2, 3].map(index => (
          <View key={index} style={{ width: gridItemWidth, gap: spacing.sm }}>
            <Skeleton height={gridItemWidth} radius={borderRadius.lg} />
            <Skeleton width="80%" height={14} />
            <Skeleton width="40%" height={14} />
          </View>
        ))}
      </SkeletonGroup>
    );
  }
  return (
    <SkeletonGroup style={styles.rows}>
      <Skeleton width={160} height={20} />
      {[0, 1, 2].map(index => (
        <View key={index} style={styles.row}>
          <View style={styles.lines}>
            <Skeleton width="80%" height={16} />
            <Skeleton width="30%" height={14} />
            <Skeleton width="95%" height={12} />
          </View>
          <Skeleton width={DISH_PHOTO.width} height={DISH_PHOTO.height} radius={borderRadius.md} />
        </View>
      ))}
    </SkeletonGroup>
  );
}

const styles = appStyles({
  rows: { paddingHorizontal: spacing.lg, paddingTop: spacing.xl, gap: spacing.md },
  row: { flexDirection: 'row', gap: spacing.lg, padding: spacing.md, paddingBottom: spacing.xxxl, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  lines: { flex: 1, gap: spacing.md, paddingTop: spacing.xl },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, paddingHorizontal: spacing.lg, paddingTop: spacing.xl },
});
