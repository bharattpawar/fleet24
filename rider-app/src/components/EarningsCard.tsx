import React from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, colors, spacing } from '../theme/tokens';
import type { RiderEarningsSummary } from '../api/riderApi';
import { appStyles } from '../theme/appStyles';
import { PressableScale } from './ui/PressableScale';
import { Skeleton, SkeletonGroup } from './ui/Skeleton';

interface EarningsCardProps {
  summary: RiderEarningsSummary | null;
  /** The balance could not be loaded; never shown as ₹0. */
  failed: boolean;
  onViewDetails: () => void;
}

/** The balance the rider can withdraw. The server sends no figures for today, so none are shown. */
export function EarningsCard({ summary, failed, onViewDetails }: EarningsCardProps) {
  return (
    <PressableScale onPress={onViewDetails} accessibilityHint="Opens Earnings" style={styles.card}>
      <Ionicons name="wallet-outline" size={26} color={colors.primary} />
      <View style={styles.copy}>
        <Text style={styles.label}>Available balance</Text>
        {summary ? (
          <Text style={styles.amount}>₹{Number(summary.availableBalance).toFixed(2)}</Text>
        ) : failed ? (
          <Text style={styles.failed}>Couldn’t load it. Tap to try again.</Text>
        ) : (
          <SkeletonGroup><Skeleton width={120} height={28} /></SkeletonGroup>
        )}
      </View>
      <Ionicons name="chevron-forward" size={22} color={colors.textSecondary} />
    </PressableScale>
  );
}

const styles = appStyles({
  card: { minHeight: 84, flexDirection: 'row', alignItems: 'center', gap: spacing.lg, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: colors.surface, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  label: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.textSecondary },
  amount: { fontSize: 24, lineHeight: 30, fontWeight: '800', color: colors.textPrimary },
  failed: { fontSize: 15, lineHeight: 21, color: colors.textPrimary },
});
