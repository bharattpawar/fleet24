import React from 'react';
import { View } from 'react-native';
import { appStyles } from '../../theme/appStyles';
import { borderRadius, colors, spacing } from '../../theme/tokens';
import { Skeleton, SkeletonGroup } from '../ui/Skeleton';

/** Order-shaped blocks for the first load only. A refresh keeps the orders on screen. */
export function OrdersSkeleton({ columns }: { columns: number }) {
  return (
    <SkeletonGroup style={styles.row}>
      {Array.from({ length: columns }, (_, column) => (
        <View key={column} style={styles.column}>
          {[0, 1].map((card) => (
            <View key={card} style={styles.card}>
              <Skeleton width="45%" height={20} />
              <Skeleton width="30%" height={14} />
              <Skeleton width="80%" height={18} />
              <Skeleton width="65%" height={18} />
              <Skeleton height={56} radius={borderRadius.lg} />
            </View>
          ))}
        </View>
      ))}
    </SkeletonGroup>
  );
}

const styles = appStyles({
  row: { flexDirection: 'row', gap: spacing.md, padding: spacing.md },
  column: { flex: 1, gap: spacing.md },
  card: { gap: spacing.md, padding: spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: borderRadius.lg, backgroundColor: colors.surface },
});
