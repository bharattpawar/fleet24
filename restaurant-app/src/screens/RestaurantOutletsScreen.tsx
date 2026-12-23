import React, { useState, useMemo } from 'react';
import { View, Text, FlatList, TouchableOpacity, Switch, TextInput, RefreshControl, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, borderRadius } from '../theme/tokens';
import { useRestaurantAuth } from '../context/RestaurantAuthContext';
import { OperatingOutlet } from '../types';
import { appStyles } from '../theme/appStyles';
import { EditOutletSheet } from '../components/outlets/EditOutletSheet';
import { HoursSheet } from '../components/outlets/HoursSheet';
import { Button } from '../components/ui/Button';
import { Chip } from '../components/ui/Chip';
import { StateView } from '../components/ui/StateView';
import { Strip } from '../components/ui/Strip';
import { showToast } from '../components/ui/Toast';

interface RestaurantOutletsScreenProps {
  onOutletSelected?: () => void;
}

export const RestaurantOutletsScreen: React.FC<RestaurantOutletsScreenProps> = ({ onOutletSelected }) => {
  const { width } = useWindowDimensions();
  const isWide = width >= 768;

  const {
    outlets,
    activeOutlet,
    setActiveOutlet,
    toggleOrderAcceptance,
    refreshProfile,
    permissions,
  } = useRestaurantAuth();

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'paused'>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [togglingOutletId, setTogglingOutletId] = useState<string | null>(null);
  const [selectError, setSelectError] = useState<string | null>(null);

  // The open sheet. The outlet stays after closing, so the sheet can leave with its content.
  const [sheet, setSheet] = useState<{ kind: 'edit' | 'hours'; outlet: OperatingOutlet; opened: number } | null>(null);
  const [sheetVisible, setSheetVisible] = useState(false);
  const openSheet = (kind: 'edit' | 'hours', outlet: OperatingOutlet) => {
    setSheet({ kind, outlet, opened: Date.now() });
    setSheetVisible(true);
  };

  // Refresh
  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshProfile();
    } finally {
      setRefreshing(false);
    }
  };

  // Filtered outlets
  const filteredOutlets = useMemo(() => {
    return outlets.filter((item) => {
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        q === '' ||
        item.name.toLowerCase().includes(q) ||
        item.restaurantName.toLowerCase().includes(q) ||
        item.address.toLowerCase().includes(q) ||
        item.phone.includes(q);

      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'open' && item.isAcceptingOrders) ||
        (statusFilter === 'paused' && !item.isAcceptingOrders);

      return matchesSearch && matchesStatus;
    });
  }, [outlets, searchQuery, statusFilter]);

  // Switch Active Outlet
  const handleSelectOutlet = async (outlet: OperatingOutlet) => {
    if (activeOutlet?.id === outlet.id) return;
    setSelectError(null);
    try {
      await setActiveOutlet(outlet);
      onOutletSelected?.();
    } catch (err: any) {
      setSelectError(err?.message || 'Could not change the outlet. Please try again.');
    }
  };

  // Toggle Order Acceptance. The auth context moves the switch at once and puts it back on failure.
  const handleToggleAcceptance = async (outlet: OperatingOutlet, nextVal: boolean) => {
    if (togglingOutletId || !permissions.canToggleOrderAcceptance) return;
    setTogglingOutletId(outlet.id);
    try {
      await toggleOrderAcceptance(nextVal, outlet.id);
    } finally {
      setTogglingOutletId(null);
    }
  };

  const several = outlets.length > 1;
  const filters = [
    { key: 'all', label: 'All', count: outlets.length },
    { key: 'open', label: 'Accepting', count: outlets.filter((outlet) => outlet.isAcceptingOrders).length },
    { key: 'paused', label: 'Paused', count: outlets.filter((outlet) => !outlet.isAcceptingOrders).length },
  ] as const;

  const renderOutlet = (outlet: OperatingOutlet) => {
    const inUse = activeOutlet?.id === outlet.id;
    const accepting = outlet.isActive && outlet.isAcceptingOrders;
    return (
      <View style={[styles.card, inUse && several && styles.cardInUse]}>
        <View>
          {inUse && several && (
            <View style={styles.inUseRow}>
              <Ionicons name="checkmark-circle" size={18} color={colors.primary} />
              <Text style={styles.inUse}>You are using this outlet</Text>
            </View>
          )}
          <Text style={styles.name}>{outlet.name}</Text>
          {outlet.address ? <Text style={styles.address}>{outlet.address}</Text> : null}
        </View>

        <View style={[styles.status, accepting ? styles.statusOn : outlet.isActive ? styles.statusPaused : styles.statusOff]}>
          <View style={styles.statusWords}>
            <Text style={[styles.statusText, !accepting && (outlet.isActive ? styles.statusTextPaused : styles.statusTextOff)]}>
              {!outlet.isActive ? 'Not active' : accepting ? 'Accepting orders' : 'Paused'}
            </Text>
            <Text style={styles.statusHint}>
              {!outlet.isActive ? 'Fleet24 has to turn this outlet on.' : accepting ? 'Customers can order now.' : 'Customers cannot order now.'}
            </Text>
          </View>
          <Switch
            accessibilityLabel={`${outlet.name} is accepting orders`}
            value={accepting}
            onValueChange={(value) => handleToggleAcceptance(outlet, value)}
            disabled={Boolean(togglingOutletId) || !outlet.isActive || !permissions.canToggleOrderAcceptance}
            trackColor={{ false: colors.offline, true: colors.primary }}
            thumbColor={colors.textWhite}
          />
        </View>

        {!inUse && <Button title="Use this outlet" accessibilityLabel={`Use ${outlet.name}`} onPress={() => handleSelectOutlet(outlet)} />}
        <View style={styles.actions}>
          <Button title="Hours" icon="time-outline" variant="secondary" style={styles.action} accessibilityLabel={`Hours of ${outlet.name}`} onPress={() => openSheet('hours', outlet)} />
          {permissions.canManageOutletInfo && (
            <Button title="Edit" icon="create-outline" variant="secondary" style={styles.action} accessibilityLabel={`Edit ${outlet.name}`} onPress={() => openSheet('edit', outlet)} />
          )}
        </View>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.top}>
        <Text accessibilityRole="header" style={styles.title}>{several ? 'Outlets' : 'Outlet'}</Text>
        {several && (
          <>
            <View style={styles.search}>
              <Ionicons name="search" size={20} color={colors.textSecondary} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search by name, address or phone"
                placeholderTextColor={colors.textMuted}
                accessibilityLabel="Search outlets"
                value={searchQuery}
                onChangeText={setSearchQuery}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity style={styles.searchClear} onPress={() => setSearchQuery('')} accessibilityRole="button" accessibilityLabel="Clear search">
                  <Ionicons name="close-circle" size={20} color={colors.textSecondary} />
                </TouchableOpacity>
              )}
            </View>
            <View style={styles.filters}>
              {filters.map(({ key, label, count }) => (
                <Chip key={key} role="tab" label={`${label} (${count})`} selected={statusFilter === key} onPress={() => setStatusFilter(key)} />
              ))}
            </View>
          </>
        )}
      </View>
      {selectError && <Strip tone="error" icon="alert-circle-outline" actionLabel="OK" onAction={() => setSelectError(null)}>{selectError}</Strip>}

      <FlatList
        key={isWide ? 'grid-2' : 'list-1'}
        data={filteredOutlets}
        keyExtractor={(item) => item.id}
        numColumns={isWide ? 2 : 1}
        columnWrapperStyle={isWide ? styles.gridRow : undefined}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.primary} colors={[colors.primary]} />}
        ListEmptyComponent={
          outlets.length === 0 ? (
            <StateView compact icon="storefront-outline" title="No outlets yet" message="No outlet is linked to your number. Please contact Fleet24." actionLabel="Check again" onAction={handleRefresh} />
          ) : (
            <StateView
              compact
              icon="search-outline"
              title={searchQuery.trim() ? `No results for “${searchQuery.trim()}”` : 'No outlets here'}
              actionLabel="Show all outlets"
              onAction={() => {
                setSearchQuery('');
                setStatusFilter('all');
              }}
            />
          )
        }
        renderItem={({ item }) => <View style={isWide && styles.gridCol}>{renderOutlet(item)}</View>}
      />

      {sheet?.kind === 'edit' && (
        <EditOutletSheet
          key={sheet.opened}
          visible={sheetVisible}
          outlet={sheet.outlet}
          onClose={() => setSheetVisible(false)}
          onSaved={async () => {
            await refreshProfile();
            setSheetVisible(false);
            showToast({ message: 'Outlet saved' });
          }}
        />
      )}
      {sheet?.kind === 'hours' && (
        <HoursSheet
          key={sheet.opened}
          visible={sheetVisible}
          outlet={sheet.outlet}
          canEdit={permissions.canUpdateOperatingHours}
          onClose={() => setSheetVisible(false)}
          onSaved={() => {
            setSheetVisible(false);
            showToast({ message: 'Hours saved' });
            refreshProfile();
          }}
        />
      )}
    </View>
  );
};

const styles = appStyles({
  container: { flex: 1, backgroundColor: colors.background },
  top: { width: '100%', maxWidth: 1200, alignSelf: 'center', padding: spacing.md, paddingBottom: 0, gap: spacing.md },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '800', color: colors.textPrimary },
  search: { minHeight: 48, paddingLeft: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderWidth: 1, borderColor: colors.controlBorder, borderRadius: borderRadius.md, backgroundColor: colors.surface },
  searchInput: { flex: 1, minHeight: 48, fontSize: 16, color: colors.textPrimary },
  searchClear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  list: { width: '100%', maxWidth: 1200, alignSelf: 'center', gap: spacing.md, padding: spacing.md, paddingBottom: spacing.xxl },
  gridRow: { gap: spacing.md },
  gridCol: { flex: 1, minWidth: 0, maxWidth: '50%' },
  card: { gap: spacing.md, padding: spacing.lg, borderWidth: 1, borderColor: colors.border, borderRadius: borderRadius.lg, backgroundColor: colors.surface },
  cardInUse: { borderColor: colors.primary },
  inUseRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: spacing.xs },
  inUse: { fontSize: 13, lineHeight: 18, fontWeight: '800', color: colors.primary },
  name: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: colors.textPrimary },
  address: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  status: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderRadius: borderRadius.md },
  statusOn: { backgroundColor: colors.surfaceGreen },
  statusPaused: { backgroundColor: colors.warningSurface },
  statusOff: { backgroundColor: colors.surfaceMuted },
  statusWords: { flex: 1 },
  statusText: { fontSize: 20, lineHeight: 26, fontWeight: '800', color: colors.primary },
  statusTextPaused: { color: colors.warningText },
  statusTextOff: { color: colors.textSecondary },
  statusHint: { fontSize: 13, lineHeight: 18, color: colors.textPrimary },
  actions: { flexDirection: 'row', gap: spacing.sm },
  action: { flex: 1 },
});
