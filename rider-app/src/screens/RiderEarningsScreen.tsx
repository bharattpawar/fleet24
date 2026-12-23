import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { mockRiderData } from '../api/mockData';
import { riderApi, RiderEarningRecord, RiderEarningsSummary } from '../api/riderApi';
import { Button } from '../components/ui/Button';
import { Skeleton, SkeletonGroup } from '../components/ui/Skeleton';
import { showToast } from '../components/ui/Toast';
import { WithdrawSheet } from '../components/WithdrawSheet';
import { useRiderAuth } from '../context/RiderAuthContext';
import { useRiderServiceArea } from '../hooks/useRiderServiceArea';
import { riderLocationService } from '../services/locationService';
import { appStyles } from '../theme/appStyles';
import { borderRadius, colors, spacing } from '../theme/tokens';
import { earningDetails, groupByDay } from '../utils/riderDisplay';

const rupees = (value: unknown) => `₹${Number(value).toFixed(2)}`;

export const RiderEarningsScreen: React.FC = () => {
  const { isMockSession } = useRiderAuth();
  const [position, setPosition] = useState<Awaited<ReturnType<typeof riderLocationService.getCurrentPosition>>>(null);
  const serviceArea = useRiderServiceArea(position);

  useEffect(() => {
    let active = true;
    void riderLocationService.getCurrentPosition().then((point) => {
      if (active) setPosition(point);
    });
    return () => { active = false; };
  }, [isMockSession]);

  // null means not loaded, which must never look like zero or "no deliveries".
  const [summary, setSummary] = useState<RiderEarningsSummary | null>(null);
  const [earnings, setEarnings] = useState<RiderEarningRecord[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const [isWithdrawing, setIsWithdrawing] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      if (isMockSession) {
        setSummary(mockRiderData.getSummary());
        setEarnings(mockRiderData.getRecentEarnings());
        return;
      }
      const [sum, list] = await Promise.all([riderApi.getEarningsSummary(), riderApi.getEarnings({ limit: 30 })]);
      const { items, data } = (list ?? {}) as { items?: RiderEarningRecord[]; data?: RiderEarningRecord[] };
      setSummary(sum);
      setEarnings(Array.isArray(items) ? items : Array.isArray(data) ? data : []);
      setHasFailed(false);
    } catch (e: any) {
      console.warn('Error fetching earnings:', e);
      setHasFailed(true);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [isMockSession]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const refresh = () => {
    setIsRefreshing(true);
    void fetchData();
  };

  const withdraw = async (amount: number) => {
    if (isMockSession) await new Promise((resolve) => setTimeout(resolve, 400));
    else await riderApi.requestPayout(amount);
    setIsWithdrawing(false);
    showToast({ message: isMockSession ? 'Preview only: no payout was requested.' : 'Payout request submitted to admin for processing!' });
    if (!isMockSession) void fetchData();
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>Earnings</Text>
        <Text style={styles.area}>{serviceArea}</Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={refresh} tintColor={colors.primary} />}
      >
        {hasFailed && (
          <View style={styles.failed} accessibilityRole="alert">
            <Text style={styles.failedText}>
              {summary ? 'Couldn’t update your earnings. These figures may be old.' : 'Couldn’t load your earnings. Check your internet and try again.'}
            </Text>
            <Button title="Try again" icon="refresh" variant="secondary" loading={isRefreshing} onPress={refresh} />
          </View>
        )}

        {summary ? (
          <>
            <View style={styles.balance}>
              <Text style={styles.balanceLabel}>Available balance</Text>
              <Text style={styles.balanceAmount}>{rupees(summary.availableBalance)}</Text>
              <Button title="Withdraw" icon="wallet-outline" variant="onDark" onPress={() => setIsWithdrawing(true)} />
            </View>
            <View style={styles.card}>
              <Total label="Total earned" value={rupees(summary.totalEarned)} />
              <Total label="Paid out" value={rupees(summary.totalDisbursed)} />
              <Total label="Pending payouts" value={rupees(summary.reservedPendingPayout)} />
              {/* The API layer turns a missing count into 0, so only a real count is shown. */}
              {!!summary.lifetimeCompletedDeliveries && <Total label="Completed trips" value={String(summary.lifetimeCompletedDeliveries)} />}
            </View>
          </>
        ) : isLoading ? <Loading /> : null}

        {earnings && (
          <View>
            <Text accessibilityRole="header" style={styles.section}>Delivery earnings</Text>
            {earnings.length === 0 && (
              <View style={[styles.card, styles.empty]}>
                <Ionicons name="receipt-outline" size={32} color={colors.textSecondary} />
                <Text style={styles.emptyTitle}>No delivery records yet</Text>
                <Text style={styles.emptyText}>Your pay for each delivery shows here.</Text>
              </View>
            )}
            {groupByDay(earnings).map((day) => (
              <View key={day.key} style={styles.day}>
                {day.label ? <Text accessibilityRole="header" style={styles.dayLabel}>{day.label}</Text> : null}
                <View style={styles.card}>
                  {day.items.map((item) => <Earning key={item.id} record={item} />)}
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      {summary && (
        <WithdrawSheet visible={isWithdrawing} available={Number(summary.availableBalance) || 0} onClose={() => setIsWithdrawing(false)} onSubmit={withdraw} />
      )}
    </SafeAreaView>
  );
};

function Total({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.total}>
      <Text style={styles.totalLabel}>{label}</Text>
      <Text style={styles.totalValue}>{value}</Text>
    </View>
  );
}

/** One delivery, with only the parts of the pay that the server sent. */
function Earning({ record }: { record: RiderEarningRecord }) {
  const { amount, orderNumber, distance, parts } = earningDetails(record);
  const created = new Date(record.createdAt);
  const time = Number.isNaN(created.getTime()) ? null : created.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  const facts = [time, distance].filter(Boolean).join(' · ');
  return (
    <View style={styles.earning}>
      <View style={styles.earningRow}>
        <Text style={styles.earningTitle}>{orderNumber ? `Order #${orderNumber}` : 'Delivery'}</Text>
        {amount && <Text style={styles.earningAmount}>₹{amount}</Text>}
      </View>
      {facts ? <Text style={styles.earningText}>{facts}</Text> : null}
      {parts.length > 0 && <Text style={styles.earningText}>{parts.map((part) => `${part.label} ₹${part.amount}`).join(' · ')}</Text>}
    </View>
  );
}

function Loading() {
  return (
    <SkeletonGroup style={styles.loading}>
      <Skeleton height={184} radius={borderRadius.xl} />
      <Skeleton height={150} radius={borderRadius.lg} />
      <Skeleton height={24} width="55%" />
      <Skeleton height={190} radius={borderRadius.lg} />
    </SkeletonGroup>
  );
}

const styles = appStyles({
  safeArea: { flex: 1, backgroundColor: colors.background },
  header: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, width: '100%', maxWidth: 680, alignSelf: 'center' },
  title: { fontSize: 26, lineHeight: 32, fontWeight: '800', color: colors.primaryDark },
  area: { fontSize: 15, lineHeight: 21, color: colors.textSecondary },
  scroll: { flex: 1 },
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxxl, gap: spacing.md, width: '100%', maxWidth: 680, alignSelf: 'center' },
  failed: { padding: spacing.lg, gap: spacing.md, borderRadius: borderRadius.lg, backgroundColor: colors.warningSurface },
  failedText: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.warningText },
  balance: { padding: spacing.xl, borderRadius: borderRadius.xl, backgroundColor: colors.primaryDark },
  balanceLabel: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.textWhite },
  balanceAmount: { fontSize: 32, lineHeight: 40, fontWeight: '800', color: colors.textWhite, marginBottom: spacing.lg },
  card: { paddingHorizontal: spacing.lg, paddingVertical: spacing.xs, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  total: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  totalLabel: { flex: 1, fontSize: 16, lineHeight: 22, color: colors.textSecondary },
  totalValue: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: colors.textPrimary },
  section: { fontSize: 20, lineHeight: 26, fontWeight: '800', color: colors.textPrimary, marginTop: spacing.sm },
  empty: { alignItems: 'center', gap: spacing.xs, marginTop: spacing.md, paddingVertical: spacing.xxl },
  emptyTitle: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: colors.textPrimary },
  emptyText: { fontSize: 16, lineHeight: 22, color: colors.textSecondary, textAlign: 'center' },
  day: { marginTop: spacing.md, gap: spacing.sm },
  dayLabel: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.textSecondary },
  earning: { paddingVertical: spacing.md },
  earningRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  earningTitle: { fontSize: 17, lineHeight: 23, fontWeight: '800', color: colors.textPrimary },
  earningAmount: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: colors.textOnline },
  earningText: { fontSize: 15, lineHeight: 21, color: colors.textSecondary, marginTop: 2 },
  loading: { gap: spacing.md },
});
