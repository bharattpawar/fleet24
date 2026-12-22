import { VerticalBadge, VerticalFilter, verticalParam, type VerticalFilterValue } from '@/components/vertical/Vertical';
import { ridersApi } from '@/lib/api/riders';
import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { dispatchApi } from '@/lib/api/dispatch';
import { OrderStatusBadge } from '@/features/orders/components/OrderStatusBadge';
import type { ActiveDeliverySummary } from '@/types/dispatch';
import { 
  Send, 
  MapPin, 
  Bike, 
  Store, 
  RefreshCw, 
  AlertCircle, 
  CheckCircle2, 
  Navigation
} from 'lucide-react';

import { DispatchMap } from './DispatchMap';

const isValidCoord = (lat?: number | null, lng?: number | null): lat is number =>
  typeof lat === 'number' &&
  typeof lng === 'number' &&
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  (lat !== 0 || lng !== 0);

const getDeliveryId = (del: ActiveDeliverySummary | null): string | null =>
  del ? (del.id || del.deliveryId || del.orderId) : null;

const formatLocationSummary = (loc: ActiveDeliverySummary['location']): string => {
  if (!loc) return 'GPS: Missing / Offline';
  const fresh = loc.freshness === 'fresh' || loc.isFresh === true;
  const age = typeof loc.ageSeconds === 'number' && Number.isFinite(loc.ageSeconds)
    ? loc.ageSeconds
    : typeof loc.locationAgeSeconds === 'number' && Number.isFinite(loc.locationAgeSeconds)
      ? loc.locationAgeSeconds
      : null;
  const statusLabel = fresh ? 'FRESH' : 'STALE';
  return age !== null ? `GPS: ${statusLabel} (${age}s ago)` : `GPS: ${statusLabel} (age unknown)`;
};

export const LiveDispatchScreen: React.FC = () => {
  const queryClient = useQueryClient();
  const [view, setView] = useState<'active' | 'unassigned'>('active');
  const [page, setPage] = useState(1);
  const [vertical, setVertical] = useState<VerticalFilterValue>('all');
  const [selectedDelivery, setSelectedDelivery] = useState<ActiveDeliverySummary | null>(null);
  const [manualAssignOrderId, setManualAssignOrderId] = useState<string | null>(null);
  const [targetRiderId, setTargetRiderId] = useState<string>('');
  const [actionError, setActionError] = useState<string | null>(null);

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['admin', 'deliveries', 'active', view, page, vertical],
    queryFn: () => dispatchApi.getActiveDeliveries({ page, vertical: verticalParam(vertical), status: view === 'unassigned' ? 'unassigned' : undefined }),
    refetchInterval: 10000, // Poll active deliveries every 10s as real-time fallback
  });

  const retryDispatchMutation = useMutation({
    mutationFn: (orderId: string) => dispatchApi.retryDispatch(orderId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'deliveries', 'active'] });
      setActionError(null);
    },
    onError: (err: any) => {
      setActionError(err?.response?.data?.message || err?.message || 'Dispatch retry failed');
    },
  });

  const manualAssignMutation = useMutation({
    mutationFn: ({ orderId, riderId }: { orderId: string; riderId: string }) =>
      dispatchApi.assignRider(orderId, riderId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'deliveries', 'active'] });
      setManualAssignOrderId(null);
      setTargetRiderId('');
      setSelectedDelivery(null);
      queryClient.invalidateQueries({ queryKey: ['admin', 'dispatch', 'available-riders'] });
      setActionError(null);
    },
    onError: (err: any) => {
      setActionError(err?.response?.data?.message || err?.message || 'Manual assignment failed');
    },
  });

  const availableRiders = useQuery({
    queryKey: ['admin', 'dispatch', 'available-riders'],
    queryFn: () => ridersApi.listRiders({ availabilityStatus: 'available', verificationStatus: 'approved', limit: 25 }),
    refetchInterval: 10000,
  });
  const deliveries = [...(data?.data ?? [])].sort((a, b) =>
    Number(b.deliveryStatus === 'unassigned') - Number(a.deliveryStatus === 'unassigned'),
  );

  return (
    <div className="max-w-7xl mx-auto space-y-4 pb-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-3 border-b border-[#E0E9E2]">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="sr-only">
              Live Dispatch & Delivery Telemetry
            </h2>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#EAF2EC] text-[#24533F] text-[10px] tabular-nums border border-[#24533F]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#24533F] animate-pulse" />
              Live Telemetry Polling Active (10s)
            </span>
          </div>
        </div>

        <button
          onClick={() => refetch()}
          disabled={isFetching}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#EAF2EC] border border-[#24533F] text-xs font-medium text-[#24533F] hover:bg-[#EAF2EC] transition-colors disabled:opacity-50 cursor-pointer self-start md:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          <span>Sync Dispatch</span>
        </button>
      </div>

      {actionError && (
        <div className="p-3 rounded-lg bg-[#9A431F]/15 border border-[#9A431F]/30 flex items-center gap-2 text-xs text-[#9A431F]">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Split Operations Workspace */}
      <section className="admin-panel flex flex-wrap items-center gap-3 p-4">
        <h2 className="text-sm font-bold">Available riders</h2>
        <span className="text-sm text-slate-600">{availableRiders.isLoading ? 'Loading…' : availableRiders.isError ? 'Unavailable' : availableRiders.data?.pagination.total ?? 0}</span>
        {availableRiders.data?.data.slice(0, 4).map((rider) => (
          <span key={rider.id} className="rounded-md bg-[#EAF2EC] px-2 py-1 text-xs text-[#24533F]">{rider.fullName || rider.vehicleType}</span>
        ))}
      </section>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Active Deliveries Queue (1 col) */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2" aria-label="Delivery queue">
            {(['active', 'unassigned'] as const).map((option) => (
              <button key={option} type="button" aria-pressed={view === option}
                className={view === option ? 'admin-primary' : 'admin-control'}
                onClick={() => { setView(option); setPage(1); setSelectedDelivery(null); }}>
                {option === 'active' ? 'Active deliveries' : 'Unassigned'}
              </button>
            ))}
          </div>
          <VerticalFilter value={vertical} onChange={(v) => { setVertical(v); setPage(1); setSelectedDelivery(null); }} />
          <div className="flex items-center justify-between gap-2 text-xs">
            <button className="admin-control" disabled={page === 1} onClick={() => { setPage(page - 1); setSelectedDelivery(null); }}>Previous</button>
            <span>Page {page}{data?.totalPages ? ` of ${data.totalPages}` : ''}</span>
            <button className="admin-control" disabled={page >= (data?.totalPages ?? 1)} onClick={() => { setPage(page + 1); setSelectedDelivery(null); }}>Next</button>
          </div>

          <div className="space-y-3 max-h-[680px] overflow-y-auto pr-1">
            {isLoading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-28 bg-slate-100 animate-pulse rounded-xl" />
                ))}
              </div>
            ) : isError ? (
              <div className="p-4 rounded-xl bg-[#9A431F]/15 text-xs text-[#9A431F]">
                Failed to load active delivery stream.
              </div>
            ) : deliveries.length === 0 ? (
              <div className="p-8 text-center bg-[#FFFFFF] rounded-xl border border-dashed border-[#E0E9E2] space-y-2">
                <CheckCircle2 className="w-6 h-6 text-[#24533F] mx-auto" />
                <p className="text-xs text-slate-600 font-semibold">{view === 'unassigned' ? 'No unassigned deliveries on this page' : 'Zero In-Flight Deliveries'}</p>
                <p className="text-[11px] text-slate-600">
                  {view === 'unassigned' ? 'Orders waiting for a rider appear here.' : 'Active deliveries appear here.'}
                </p>
              </div>
            ) : (
              deliveries.map((del) => {
                const delKey = getDeliveryId(del) || del.orderId;
                const isSelected = getDeliveryId(selectedDelivery) === delKey;
                const isUnassigned = del.deliveryStatus === 'unassigned';

                return (
                  <div
                    key={delKey}
                    onClick={() => setSelectedDelivery(del)}
                    className={`p-4 rounded-xl border transition-all cursor-pointer space-y-2.5 ${
                      isSelected
                        ? 'bg-[#EAF2EC] border-[#24533F] shadow-lg'
                        : 'bg-[#FFFFFF] border-[#E0E9E2] hover:border-[#E0E9E2]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="tabular-nums font-bold text-xs text-[#17211B]">
                        #{del.orderNumber} <VerticalBadge vertical={del.vertical} />
                      </div>
                      <OrderStatusBadge type="delivery" status={del.deliveryStatus} />
                    </div>

                    <div className="space-y-1 text-xs">
                      <div className="flex items-center gap-1.5 text-slate-600">
                        <Store className="w-3.5 h-3.5 text-[#24533F] shrink-0" />
                        <span className="font-semibold truncate">{del.restaurant?.name || (del.vertical === 'grocery' ? 'Grocery shop' : 'Restaurant')}</span>
                        <span className="text-slate-600 text-[10px]">({del.restaurant?.outletName || 'Outlet'})</span>
                      </div>

                      <div className="flex items-center gap-1.5 text-slate-600">
                        <Bike className="w-3.5 h-3.5 text-[#24533F] shrink-0" />
                        {del.rider ? (
                          <span className="tabular-nums text-[11px] text-[#24533F]">
                            {del.rider.fullName || del.rider.name || 'Fleet Rider'} ({del.rider.vehicleType || 'rider'})
                          </span>
                        ) : (
                          <span className="text-[11px] tabular-nums text-amber-700 font-bold">
                            No Rider Assigned
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Telemetry info */}
                    <div className="pt-2 border-t border-[#E0E9E2] flex items-center justify-between text-[10px] tabular-nums text-slate-600">
                      <span>{formatLocationSummary(del.location)}</span>
                      {isUnassigned && (
                        <div className="flex flex-wrap justify-end gap-2">
                        <button className="admin-primary" onClick={(event) => {
                          event.stopPropagation();
                          setActionError(null);
                          setTargetRiderId('');
                          setManualAssignOrderId(del.orderId);
                        }}>Assign rider</button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            retryDispatchMutation.mutate(del.orderId);
                          }}
                          className="px-2 py-0.5 rounded bg-[#24533F] text-white font-bold hover:bg-[#24533F]/80 cursor-pointer"
                        >
                          Retry
                        </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Column: Live Telemetry Map & Controls (2 cols) */}
        <div className="lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold  text-slate-600">
              Live Coordinate Map & Dispatch Interventions
            </span>
            {selectedDelivery && (
              <span className="text-xs tabular-nums text-[#24533F]">
                Selected Order: #{selectedDelivery.orderNumber}
              </span>
            )}
          </div>

          <DispatchMap
            deliveries={deliveries}
            idleRiders={availableRiders.data?.data ?? []}
            selectedId={getDeliveryId(selectedDelivery)}
            onSelect={setSelectedDelivery}
          />
          {/* Coordinate Telemetry Details */}
          <div className="rounded-2xl border border-[#E0E9E2] bg-[#FFFFFF] p-5 flex flex-col justify-between relative overflow-hidden">
            {selectedDelivery ? (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-[#17211B] flex items-center gap-2">
                      <Navigation className="w-5 h-5 text-[#24533F]" />
                      <span>Order #{selectedDelivery.orderNumber} In-Flight Status</span>
                    </h3>
                    <p className="text-xs text-slate-600 mt-1">
                      {selectedDelivery.restaurant?.name || 'Restaurant'} · Outlet: {selectedDelivery.restaurant?.outletName || 'Outlet'}{selectedDelivery.restaurant?.address ? ` (${selectedDelivery.restaurant.address})` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setManualAssignOrderId(selectedDelivery.orderId)}
                      className="px-3 py-1.5 rounded-lg bg-[#24533F] text-white text-xs font-bold hover:bg-[#24533F]/80 transition-colors cursor-pointer"
                    >
                      Manual Rider Override
                    </button>
                    <button
                      disabled={retryDispatchMutation.isPending}
                      onClick={() => retryDispatchMutation.mutate(selectedDelivery.orderId)}
                      className="px-3 py-1.5 rounded-lg bg-[#F5F8F5] text-[#24533F] border border-[#24533F] text-xs font-semibold hover:bg-[#EAF2EC] transition-colors cursor-pointer"
                    >
                      Retry Dispatch
                    </button>
                  </div>
                </div>

                {/* Coordinate Telemetry Grid */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* Outlet Node */}
                  <div className="p-4 rounded-xl bg-[#F5F8F5] border border-[#E0E9E2] space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#17211B]">
                      <Store className="w-4 h-4 text-[#24533F]" />
                      <span>Kitchen Coordinates</span>
                    </div>
                    {isValidCoord(selectedDelivery.restaurantLocation?.latitude, selectedDelivery.restaurantLocation?.longitude) ? (
                      <div className="text-[11px] tabular-nums text-slate-600 space-y-0.5">
                        <div>Lat: {selectedDelivery.restaurantLocation!.latitude.toFixed(6)}</div>
                        <div>Lng: {selectedDelivery.restaurantLocation!.longitude.toFixed(6)}</div>
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-600">No outlet coordinates</div>
                    )}
                  </div>

                  {/* Rider Live Node */}
                  <div className="p-4 rounded-xl bg-[#F5F8F5] border border-[#E0E9E2] space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#17211B]">
                      <Bike className="w-4 h-4 text-[#24533F]" />
                      <span>Rider GPS Fix</span>
                    </div>
                    {selectedDelivery.location && isValidCoord(selectedDelivery.location.latitude, selectedDelivery.location.longitude) ? (
                      <div className="text-[11px] tabular-nums text-slate-600 space-y-0.5">
                        <div>Lat: {selectedDelivery.location.latitude.toFixed(6)}</div>
                        <div>Lng: {selectedDelivery.location.longitude.toFixed(6)}</div>
                        <div className="text-[#24533F] text-[10px]">
                          {formatLocationSummary(selectedDelivery.location)}
                        </div>
                      </div>
                    ) : (
                      <div className="text-[11px] text-[#9A431F]">No active GPS transmitted</div>
                    )}
                  </div>

                  {/* Customer Dropoff Node */}
                  <div className="p-4 rounded-xl bg-[#F5F8F5] border border-[#E0E9E2] space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#17211B]">
                      <MapPin className="w-4 h-4 text-[#9A431F]" />
                      <span>Dropoff Pin</span>
                    </div>
                    {isValidCoord(selectedDelivery.customerLocation?.latitude, selectedDelivery.customerLocation?.longitude) ? (
                      <div className="text-[11px] tabular-nums text-slate-600 space-y-0.5">
                        <div>Lat: {selectedDelivery.customerLocation!.latitude.toFixed(6)}</div>
                        <div>Lng: {selectedDelivery.customerLocation!.longitude.toFixed(6)}</div>
                        {selectedDelivery.customerLocation?.address ? (
                          <div className="text-[10px] text-slate-500 truncate">{selectedDelivery.customerLocation.address}</div>
                        ) : null}
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-600">No dropoff coordinates</div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center space-y-3 py-10">
                <Navigation className="w-10 h-10 text-slate-600" />
                <p className="text-sm font-semibold text-slate-600">
                  Select an In-Flight Delivery from the Left Panel
                </p>
                <p className="text-xs text-slate-600 max-w-sm">
                  Click any active order to inspect live rider GPS coordinates, pickup/dropoff coordinates, and manual dispatch interventions.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modal: Super Admin Manual Rider Assignment */}
      {manualAssignOrderId && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-60">
          <div className="bg-[#FFFFFF] border border-[#24533F] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2 text-[#24533F]">
              <Send className="w-5 h-5" />
              <h3 className="text-sm font-bold">Assign rider</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Manually assign a specific delivery partner to this order. The target rider must be verified, active, and not currently suspended.
            </p>
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-slate-600">
                Target Rider UUID
              </label>
              <input
                type="text"
                value={targetRiderId}
                onChange={(e) => setTargetRiderId(e.target.value)}
                placeholder="Enter rider UUID..."
                className="w-full text-xs p-2 rounded-lg bg-[#F5F8F5] border border-[#24533F] text-[#17211B] focus:outline-none focus:border-[#24533F] tabular-nums"
              />
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                onClick={() => setManualAssignOrderId(null)}
                className="px-3 py-1.5 text-xs text-slate-600 hover:text-[#17211B] cursor-pointer"
              >
                Cancel
              </button>
              <button
                disabled={!targetRiderId.trim() || manualAssignMutation.isPending}
                onClick={() =>
                  manualAssignMutation.mutate({
                    orderId: manualAssignOrderId,
                    riderId: targetRiderId.trim(),
                  })
                }
                className="px-4 py-1.5 rounded-lg bg-[#24533F] text-white text-xs font-bold hover:bg-[#24533F]/80 disabled:opacity-50 cursor-pointer"
              >
                {manualAssignMutation.isPending ? 'Assigning...' : 'Confirm Assignment'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
