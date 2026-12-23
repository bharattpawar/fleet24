import React, { useState, useEffect, useRef, useCallback } from 'react';
import { View, Text, ScrollView, Switch, Vibration, Platform, useWindowDimensions } from 'react-native';
import { colors, spacing, borderRadius } from '../theme/tokens';
import { useRestaurantAuth } from '../context/RestaurantAuthContext';
import { restaurantApi } from '../api/restaurantApi';
import { restaurantNotificationService } from '../services/restaurantNotificationService';
import {
  RestaurantOrder,
  OrderOverviewStats,
} from '../types';
import { BottomSheet } from '../components/ui/BottomSheet';
import { Button } from '../components/ui/Button';
import { CountTab, CountTabs } from '../components/ui/CountTabs';
import { StateView } from '../components/ui/StateView';
import { Strip } from '../components/ui/Strip';
import { BOARD_COLUMNS, BOARD_MIN_WIDTH, groupForBoard, liveOrderCount } from '../utils/kitchenBoard';
import { KitchenHeader } from '../components/KitchenHeader';
import { KitchenOrderCard } from '../components/KitchenOrderCard';
import { DeclineSheet } from '../components/orders/DeclineSheet';
import { NewOrderStrip } from '../components/orders/NewOrderStrip';
import { OrderFocus, OrderList } from '../components/orders/OrderList';
import { OrdersSkeleton } from '../components/orders/OrdersSkeleton';
import {
  getRestaurantSocket,
  RESTAURANT_WS_EVENTS,
  OrderCreatedSocketPayload,
  subscribeOutlet,
  unsubscribeOutlet,
} from '../api/restaurantSocket';
import { Socket } from 'socket.io-client';
import { appStyles } from '../theme/appStyles';
import { boardLabel, partnerWording } from '../utils/partnerWording';

type FilterTab = 'placed' | 'preparing' | 'ready_for_pickup' | 'history';

const EMPTY_QUEUE = {
  placed: 'Orders waiting for acceptance will appear here.',
  ready_for_pickup: 'Orders waiting for rider pickup will appear here.',
};

/** Two missed refreshes and a bit: from here on the orders on screen may be old. */
const STALE_AFTER_MS = 40000;
/** A reconnect this quick is not worth a warning. */
const SHOW_OFFLINE_AFTER_MS = 4000;

export const RestaurantOrdersScreen: React.FC<{ onNavigateToOutlets?: () => void }> = ({
  onNavigateToOutlets,
}) => {
  const { width } = useWindowDimensions();
  const isWide = width >= 1000;
  // Kitchen display: New / Preparing / Ready side by side on large tablets and screens.
  const isBoard = width >= BOARD_MIN_WIDTH;

  const { activeOutlet, permissions, vertical } = useRestaurantAuth();
  const words = partnerWording(vertical);
  const emptyQueue: Record<FilterTab, string> = { ...EMPTY_QUEUE, preparing: words.preparingEmpty, history: words.historyEmpty };
  const [selectedTab, setSelectedTab] = useState<FilterTab>('placed');
  const [selection, setSelection] = useState<{ outletId: string; orderId: string | null }>();
  const [loadedOutletId, setLoadedOutletId] = useState<string>();
  const [orders, setOrders] = useState<RestaurantOrder[]>([]);
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const [overview, setOverview] = useState<OrderOverviewStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ outletId: string | undefined; message: string } | null>(null);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);

  // Connection & Sync Diagnostics
  const [connectionStatus, setConnectionStatus] = useState<'Connected' | 'Reconnecting' | 'Offline'>('Offline');
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [newOrderBanner, setNewOrderBanner] = useState<{
    orderNumber: string;
    itemCount: number;
    totalAmount: string;
  } | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);

  useEffect(() => {
    restaurantNotificationService.setSoundEnabled(soundEnabled);
  }, [soundEnabled]);

  const [focus, setFocus] = useState<OrderFocus | null>(null);
  const [alertsSheetVisible, setAlertsSheetVisible] = useState(false);
  const [offlineShown, setOfflineShown] = useState(false);
  useEffect(() => {
    setOfflineShown(false);
    if (connectionStatus === 'Connected') return;
    const timer = setTimeout(() => setOfflineShown(true), SHOW_OFFLINE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [connectionStatus]);

  // Decline sheet
  const [rejectModalVisible, setRejectModalVisible] = useState(false);
  const [orderToReject, setOrderToReject] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');

  // Socket, Polling, and In-Flight Request References
  const socketRef = useRef<Socket | null>(null);
  const pollingIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const seenOrderIdsRef = useRef<Set<string>>(new Set());
  const actionLock = useRef(false);
  const activeOutletIdRef = useRef(activeOutlet?.id);
  activeOutletIdRef.current = activeOutlet?.id;
  const currentReqRef = useRef<number>(0);

  /**
   * 1. Fetch Orders and Overview from Authoritative Backend REST API
   */
  const fetchOrdersAndOverview = useCallback(
    async (isSilent = false) => {
      if (!activeOutlet?.id) {
        setLoading(false);
        setRefreshing(false);
        return;
      }

      const reqId = ++currentReqRef.current;
      if (!isSilent) {
        setLoading(true);
        setFetchError(null);
      }

      try {
        const [ordersRes, overviewRes] = await Promise.all([
          restaurantApi.listOrders({
            outletId: activeOutlet.id,
          }),
          restaurantApi.getOrdersOverview(activeOutlet.id),
        ]);

        if (reqId !== currentReqRef.current) return;

        const rawOrders = Array.isArray(ordersRes)
          ? ordersRes
          : Array.isArray((ordersRes as any)?.orders)
          ? (ordersRes as any).orders
          : [];

        setOrders(rawOrders);
        setLoadedOutletId(activeOutlet.id);
        setOverview(overviewRes);
        setLastSyncedAt(new Date());
        setFetchError(null);

        for (const ord of rawOrders) {
          seenOrderIdsRef.current.add(ord.id);
        }
      } catch (err: any) {
        if (reqId === currentReqRef.current) {
          console.warn('[Kitchen] Failed to fetch orders/overview:', err?.message);
          if (!isSilent) {
            setFetchError(err?.message || 'Failed to fetch kitchen orders. Please check connection.');
          }
        }
      } finally {
        if (reqId === currentReqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [activeOutlet?.id],
  );

  /**
   * 2. Initial Fetch & Outlet Isolation
   */
  useEffect(() => {
    currentReqRef.current++;
    setOrders([]);
    setLoadedOutletId(undefined);
    setSelection(undefined);
    setRejectModalVisible(false);
    setOrderToReject(null);
    setOverview(null);
    setFetchError(null);
    seenOrderIdsRef.current.clear();
    setNewOrderBanner(null);

    if (activeOutlet?.id) {
      fetchOrdersAndOverview(false);
    } else {
      setLoading(false);
      setConnectionStatus('Offline');
    }
  }, [activeOutlet?.id, fetchOrdersAndOverview]);

  /**
   * 3. Socket.IO Real-Time Connection
   */
  useEffect(() => {
    if (!activeOutlet?.id) {
      setConnectionStatus('Offline');
      return;
    }

    let isMounted = true;
    const currentOutletId = activeOutlet.id;
    let boundSocket: Socket | null = null;

    const handleConnect = () => {
      if (!isMounted) return;
      setConnectionStatus('Connected');
    };

    const handleDisconnect = (reason: string) => {
      if (!isMounted) return;
      setConnectionStatus(reason === 'io server disconnect' ? 'Reconnecting' : 'Offline');
    };

    const handleConnectError = () => {
      if (!isMounted) return;
      setConnectionStatus('Reconnecting');
    };

    const handleOrderCreated = (payload: OrderCreatedSocketPayload) => {
      if (!isMounted || !currentOutletId) return;
      if (payload && payload.outletId === currentOutletId) {
        setNewOrderBanner({
          orderNumber: payload.orderNumber,
          itemCount: payload.itemCount || 1,
          totalAmount: payload.totalAmount || '0.00',
        });

        if (soundEnabled) {
          Vibration.vibrate(Platform.OS === 'android' ? [0, 250, 150, 250] : 400);
        }

        fetchOrdersAndOverview(true);
      }
    };

    const handleStatusUpdated = () => {
      if (isMounted) {
        fetchOrdersAndOverview(true);
      }
    };

    const updateStatus = (socket: Socket) => {
      if (!isMounted) return;
      setConnectionStatus(socket.connected ? 'Connected' : 'Reconnecting');
    };

    async function setupSocket() {
      try {
        const socket = await getRestaurantSocket();
        if (!isMounted || !socket) {
          if (isMounted) setConnectionStatus('Offline');
          return;
        }
        boundSocket = socket;
        socketRef.current = socket;

        socket.on('connect', handleConnect);
        socket.on('disconnect', handleDisconnect);
        socket.on('connect_error', handleConnectError);
        socket.on(RESTAURANT_WS_EVENTS.ORDER_CREATED, handleOrderCreated);
        socket.on(RESTAURANT_WS_EVENTS.STATUS_UPDATED, handleStatusUpdated);

        subscribeOutlet(currentOutletId);
        if (!socket.connected && !socket.active) {
          socket.connect();
        }
        updateStatus(socket);
      } catch (err: any) {
        if (isMounted) {
          console.warn('[Kitchen] Socket initialization failed:', err?.message);
          setConnectionStatus('Offline');
        }
      }
    }

    setupSocket();

    pollingIntervalRef.current = setInterval(() => {
      fetchOrdersAndOverview(true);
    }, 15000);

    return () => {
      isMounted = false;
      if (pollingIntervalRef.current) {
        clearInterval(pollingIntervalRef.current);
        pollingIntervalRef.current = null;
      }

      unsubscribeOutlet(currentOutletId);
      if (boundSocket) {
        boundSocket.off(RESTAURANT_WS_EVENTS.ORDER_CREATED, handleOrderCreated);
        boundSocket.off(RESTAURANT_WS_EVENTS.STATUS_UPDATED, handleStatusUpdated);
        boundSocket.off('connect', handleConnect);
        boundSocket.off('disconnect', handleDisconnect);
        boundSocket.off('connect_error', handleConnectError);
      }
    };
  }, [activeOutlet?.id, fetchOrdersAndOverview, soundEnabled]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchOrdersAndOverview(false);
  };

  /**
   * 5. Order State Machine Transitions
   */
  const handleUpdateStatus = async (
    orderId: string,
    status: 'confirmed' | 'preparing' | 'ready_for_pickup' | 'rejected',
    reason?: string,
  ) => {
    if (actionLock.current) return;
    actionLock.current = true;
    setActionError(null);
    setActionLoadingId(orderId);

    try {
      await restaurantApi.updateOrderStatus(orderId, status, reason);
      if (activeOutletIdRef.current === activeOutlet?.id) await fetchOrdersAndOverview(true);
    } catch (err: any) {
      setActionError({ outletId: activeOutlet?.id, message: err?.message || 'Could not update order status.' });
    } finally {
      actionLock.current = false;
      setActionLoadingId(null);
    }
  };

  const openRejectModal = (orderId: string) => {
    setOrderToReject(orderId);
    setRejectionReason(words.rejectionReasons[0]);
    setRejectModalVisible(true);
  };

  const confirmRejection = async () => {
    if (!orderToReject) return;
    const targetId = orderToReject;
    setRejectModalVisible(false);
    await handleUpdateStatus(targetId, 'rejected', rejectionReason || words.rejectionReasons[0]);
    setOrderToReject(null);
  };

  const outletId = activeOutlet?.id;
  const loaded = loadedOutletId === outletId;
  const outletOrders = loaded ? orders : [];
  const boardMode = isBoard && selectedTab !== 'history';
  const visibleOrders = outletOrders.filter(({ status }) => {
    if (selectedTab === 'preparing') return status === 'confirmed' || status === 'preparing';
    if (selectedTab === 'history') return ['out_for_delivery', 'delivered', 'rejected', 'cancelled'].includes(status);
    return status === selectedTab;
  });
  const selectedOrder = (
    selection?.outletId === outletId
      ? (boardMode ? outletOrders : visibleOrders).find(order => order.id === selection?.orderId)
      : undefined
  ) ?? (isWide && !boardMode ? visibleOrders[0] : undefined);

  useEffect(() => {
    // The board has no detail pane, so nothing has to stay selected there.
    if (!outletId || boardMode || (!isWide && !selection?.orderId)) return;
    if (selection?.outletId === outletId && selectedOrder?.id === (selection.orderId ?? undefined)) return;
    setSelection({ outletId, orderId: selectedOrder?.id ?? null });
  }, [boardMode, isWide, outletId, selection, selectedOrder?.id]);

  const tabs: CountTab<FilterTab>[] = [
    { key: 'placed', label: 'New', count: overview?.counts.newOrders },
    { key: 'preparing', label: words.preparing, count: overview ? overview.counts.confirmed + overview.counts.preparing : undefined },
    { key: 'ready_for_pickup', label: words.ready, count: overview?.counts.readyForPickup },
    { key: 'history', label: 'History' },
  ];
  const boardTabs: CountTab<FilterTab>[] = [{ key: 'placed', label: 'Live board', count: loaded ? liveOrderCount(outletOrders) : undefined }, tabs[3]];

  const boardTone: Record<string, [string, string]> = {
    placed: [colors.pendingDark, colors.pendingLight],
    preparing: [colors.confirmedDark, colors.confirmedLight],
    ready_for_pickup: [colors.readyDark, colors.readyLight],
  };
  const boardOrders = groupForBoard(outletOrders);

  // Answered orders, here or on another device, need no alert.
  const newOrderAlert = newOrderBanner && outletOrders.some(({ orderNumber, status }) => orderNumber === newOrderBanner.orderNumber && status !== 'placed')
    ? null
    : newOrderBanner;

  const viewNewOrder = () => {
    if (!newOrderBanner || !outletId) return;
    const order = outletOrders.find(({ orderNumber }) => orderNumber === newOrderBanner.orderNumber);
    setSelectedTab('placed');
    setSelection(isWide && order ? { outletId, orderId: order.id } : undefined);
    setFocus({ orderNumber: newOrderBanner.orderNumber, at: Date.now() });
    setNewOrderBanner(null);
  };

  const renderOrder = (item: RestaurantOrder, detail = false) => (
    <KitchenOrderCard now={clock} vertical={vertical}
      order={item}
      mode={detail ? 'detail' : isWide && !boardMode ? 'queue' : 'accordion'}
      selected={selectedOrder?.id === item.id}
      onPressDetails={detail ? undefined : () => setSelection({
        outletId: item.outletId,
        orderId: (!isWide || boardMode) && selectedOrder?.id === item.id ? null : item.id,
      })}
      actionLoading={actionLoadingId === item.id}
      actionsDisabled={Boolean(actionLoadingId)}
      onAccept={permissions.canAcceptOrders ? () => handleUpdateStatus(item.id, 'confirmed') : undefined}
      onReject={permissions.canAcceptOrders ? () => openRejectModal(item.id) : undefined}
      onStartPreparing={permissions.canUpdateKitchenStatus ? () => handleUpdateStatus(item.id, 'preparing') : undefined}
      onMarkReady={permissions.canUpdateKitchenStatus ? () => handleUpdateStatus(item.id, 'ready_for_pickup') : undefined}
    />
  );

  const listProps = {
    renderOrder,
    actingId: actionLoadingId,
    highlight: newOrderBanner?.orderNumber,
    focus,
    refreshing,
    onRefresh,
  };

  const syncedAt = lastSyncedAt?.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const isStale = loaded && Boolean(fetchError || (lastSyncedAt && clock - lastSyncedAt.getTime() > STALE_AFTER_MS));

  return (
    <View style={styles.container}>
      <View>
        <KitchenHeader
          onOutletPress={onNavigateToOutlets}
          connection={connectionStatus}
          connectionLabel={`${words.connection}: ${connectionStatus}`}
          onMenuPress={() => setAlertsSheetVisible(true)}
          muted={!soundEnabled}
        />
        <NewOrderStrip alert={newOrderAlert} onView={viewNewOrder} onDismiss={() => setNewOrderBanner(null)} />
      </View>

      {/* One line at most: old orders matter more than the live connection. */}
      {isStale ? (
        <Strip icon="time-outline" actionLabel="Try again" onAction={() => fetchOrdersAndOverview(false)}>{`Not updated since ${syncedAt}`}</Strip>
      ) : offlineShown && loaded ? (
        <Strip icon="cloud-offline-outline">Live updates are off. Orders still refresh every 15 seconds.</Strip>
      ) : null}
      {actionError && actionError.outletId === activeOutlet?.id && (
        <Strip tone="error" icon="alert-circle-outline" actionLabel="OK" onAction={() => setActionError(null)}>{actionError.message}</Strip>
      )}

      <CountTabs
        tabs={isBoard ? boardTabs : tabs}
        selected={boardMode ? 'placed' : selectedTab}
        onSelect={(tab) => {
          setSelectedTab(tab);
          setSelection(undefined);
          setFocus(null);
        }}
      />

      {/* Main Body */}
      {!activeOutlet ? (
        <StateView
          icon="storefront-outline"
          title={words.chooseOutlet}
          message="Select the outlet you are running to see its live orders."
          actionLabel={onNavigateToOutlets ? 'Select outlet' : undefined}
          onAction={onNavigateToOutlets}
        />
      ) : !loaded && fetchError ? (
        <StateView
          tone="error"
          icon="cloud-offline-outline"
          title="Could not load orders"
          message="Check your network and try again."
          actionLabel="Try again"
          onAction={() => fetchOrdersAndOverview(false)}
        />
      ) : !loaded ? (
        <OrdersSkeleton columns={boardMode ? 3 : isWide ? 2 : 1} />
      ) : boardMode ? (
        <ScrollView horizontal style={styles.boardScroll} contentContainerStyle={styles.board} showsHorizontalScrollIndicator={false}>
          {BOARD_COLUMNS.map(column => {
            const columnOrders = boardOrders[column.key];
            const [tone, toneLight] = boardTone[column.key];
            return (
              <View key={column.key} style={styles.boardColumn} accessibilityLabel={`${boardLabel(column.key, vertical)}, ${columnOrders.length} orders`}>
                <View style={[styles.boardHeader, { borderTopColor: tone }]}>
                  <Text accessibilityRole="header" style={styles.boardTitle}>{boardLabel(column.key, vertical)}</Text>
                  <View style={[styles.boardCount, { backgroundColor: toneLight }]}>
                    <Text style={[styles.boardCountText, { color: tone }]}>{columnOrders.length}</Text>
                  </View>
                </View>
                <OrderList
                  key={`${outletId}:${column.key}`}
                  {...listProps}
                  orders={columnOrders}
                  empty={<StateView compact icon="checkmark-done-outline" title="Nothing here" message={column.empty} />}
                />
              </View>
            );
          })}
        </ScrollView>
      ) : (
        <View style={[styles.queueLayout, isWide && styles.queueLayoutWide]}>
          <OrderList
            key={`${outletId}:${selectedTab}`}
            {...listProps}
            orders={visibleOrders}
            style={isWide ? styles.queuePanel : undefined}
            empty={<StateView compact icon="receipt-outline" title={selectedTab === 'history' ? 'No past orders yet' : 'No orders here'} message={emptyQueue[selectedTab]} />}
          />
          {isWide && selectedOrder && (
            <ScrollView style={styles.detailPanel} contentContainerStyle={styles.detailContent}>
              {renderOrder(selectedOrder, true)}
            </ScrollView>
          )}
        </View>
      )}

      <DeclineSheet
        visible={rejectModalVisible}
        orderNumber={orders.find(({ id }) => id === orderToReject)?.orderNumber}
        words={words}
        reason={rejectionReason}
        onReason={setRejectionReason}
        onConfirm={confirmRejection}
        onClose={() => setRejectModalVisible(false)}
      />

      <BottomSheet
        visible={alertsSheetVisible}
        title="Sound and refresh"
        onClose={() => setAlertsSheetVisible(false)}
        footer={<Button title="Refresh orders" icon="refresh" variant="secondary" loading={refreshing} disabled={!activeOutlet} onPress={onRefresh} />}
      >
        <View style={styles.settingRow}>
          <View style={styles.settingText}>
            <Text style={styles.settingTitle}>Sound for new orders</Text>
            <Text style={styles.settingHint}>{soundEnabled ? 'You hear a sound when an order comes in.' : 'Off. You only see the alert on screen.'}</Text>
          </View>
          <Switch
            value={soundEnabled}
            onValueChange={setSoundEnabled}
            accessibilityLabel="Sound for new orders"
            trackColor={{ false: colors.offline, true: colors.primary }}
            thumbColor={colors.textWhite}
          />
        </View>
        {loaded && syncedAt ? <Text style={styles.settingHint}>{`Orders last updated at ${syncedAt}`}</Text> : null}
      </BottomSheet>
    </View>
  );
};

const styles = appStyles({
  container: { flex: 1, backgroundColor: colors.background },
  queueLayout: { flex: 1, width: '100%', maxWidth: 1600, alignSelf: 'center' },
  queueLayoutWide: { flexDirection: 'row' },
  queuePanel: { flex: 2 },
  detailPanel: { flex: 3, borderLeftWidth: 1, borderColor: colors.border },
  detailContent: { padding: spacing.md },
  boardScroll: { flex: 1 },
  // A set width: otherwise long text inside a card widens its column. Three columns fit from BOARD_MIN_WIDTH up.
  board: { width: '100%', minWidth: 1060, gap: spacing.md, padding: spacing.md },
  boardColumn: { flex: 1, minWidth: 0, backgroundColor: colors.surfaceMuted, borderRadius: borderRadius.lg, overflow: 'hidden' },
  boardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderTopWidth: 4, backgroundColor: colors.surface },
  boardTitle: { color: colors.textPrimary, fontSize: 18, lineHeight: 24, fontWeight: '800' },
  boardCount: { minWidth: 32, minHeight: 28, borderRadius: borderRadius.full, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.sm },
  boardCountText: { fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  settingRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md },
  settingText: { flex: 1 },
  settingTitle: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.textPrimary },
  settingHint: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
});
