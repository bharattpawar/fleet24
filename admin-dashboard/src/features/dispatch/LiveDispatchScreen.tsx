import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { dispatchApi } from '@/lib/api/dispatch';
import { ridersApi } from '@/lib/api/riders';
import { VerticalBadge, VerticalFilter, verticalParam, type VerticalFilterValue } from '@/components/vertical/Vertical';
import { OrderStatusBadge } from '@/features/orders/components/OrderStatusBadge';
import { ConfirmDialog, FormError } from '@/components/ui/Dialog';
import { EmptyNote, ErrorNote, FilterTabs, LoadingNote, Pager, RefreshButton } from '@/components/ui/ListTools';
import { sentence } from '@/lib/format';
import type { ActiveDeliverySummary } from '@/types/dispatch';
import { DispatchMap } from './DispatchMap';

const isValidCoord = (lat?: number | null, lng?: number | null): lat is number =>
  typeof lat === 'number' &&
  typeof lng === 'number' &&
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  (lat !== 0 || lng !== 0);

const getDeliveryId = (del: ActiveDeliverySummary | null): string | null =>
  del ? (del.id || del.deliveryId || del.orderId) : null;

const formatAge = (seconds: number): string => seconds < 60 ? `${Math.max(0, Math.round(seconds))} sec ago` : `${Math.round(seconds / 60)} min ago`;

const formatLocationSummary = (loc: ActiveDeliverySummary['location']): string => {
  if (!loc) return 'No GPS from rider';
  const fresh = loc.freshness === 'fresh' || loc.isFresh === true;
  const age = [loc.ageSeconds, loc.locationAgeSeconds].find((value): value is number => typeof value === 'number' && Number.isFinite(value));
  return `${fresh ? 'GPS live' : 'GPS old'}${age === undefined ? '' : ` · ${formatAge(age)}`}`;
};

const riderName = (rider: ActiveDeliverySummary['rider']) => rider?.fullName || rider?.name || 'Name not given';

export const LiveDispatchScreen: React.FC = () => {
  const queryClient = useQueryClient();
  const [view, setView] = useState<'active' | 'unassigned'>('active');
  const [page, setPage] = useState(1);
  const [vertical, setVertical] = useState<VerticalFilterValue>('all');
  const [selectedDelivery, setSelectedDelivery] = useState<ActiveDeliverySummary | null>(null);
  const [assigning, setAssigning] = useState<ActiveDeliverySummary | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [targetRiderId, setTargetRiderId] = useState<string>('');
  const [actionError, setActionError] = useState<string | null>(null);

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['admin', 'deliveries', 'active', view, page, vertical],
    queryFn: () => dispatchApi.getActiveDeliveries({ page, vertical: verticalParam(vertical), status: view === 'unassigned' ? 'unassigned' : undefined }),
    refetchInterval: 10000, // Poll active deliveries every 10s as real-time fallback
  });

  const retryDispatchMutation = useMutation({
    mutationFn: (orderId: string) => dispatchApi.retryDispatch(orderId),
    onSuccess: (result) => {
      setNotice(result?.message ?? null);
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
      setAssigning(null);
      setTargetRiderId('');
      setSelectedDelivery(null);
      setNotice('Rider assigned.');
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

  // The picked card keeps following the 10-second refresh while it is on this page.
  const selected = deliveries.find((del) => getDeliveryId(del) === getDeliveryId(selectedDelivery)) ?? selectedDelivery;

  const startAssign = (delivery: ActiveDeliverySummary) => {
    setActionError(null);
    setNotice(null);
    setTargetRiderId('');
    setAssigning(delivery);
  };
  const retry = (orderId: string) => {
    setActionError(null);
    setNotice(null);
    retryDispatchMutation.mutate(orderId);
  };
  const retrying = (orderId: string) => retryDispatchMutation.isPending && retryDispatchMutation.variables === orderId;

  return (
    <div className="space-y-3">
      <h2 className="sr-only">Live Dispatch & Delivery Telemetry</h2>
      <div className="flex flex-wrap items-center gap-2">
        <FilterTabs
          label="Delivery queue"
          tabs={[{ label: 'Active deliveries', value: 'active' }, { label: 'Unassigned', value: 'unassigned' }]}
          value={view}
          onChange={(value) => { setView(value); setPage(1); setSelectedDelivery(null); }}
        />
        <VerticalFilter value={vertical} onChange={(v) => { setVertical(v); setPage(1); setSelectedDelivery(null); }} />
        <span className="ml-auto text-xs text-[#5F6E66]">Updates every 10 seconds</span>
        <RefreshButton busy={isFetching} onClick={() => refetch()} />
      </div>

      {!assigning && <FormError>{actionError}</FormError>}
      {notice && <p role="status" className="rounded-lg border border-[#BBD6C6] bg-[#E6F1EA] px-3 py-2 text-sm text-[#1F4937]">{notice}</p>}

      <section className="admin-panel flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
        <h2 className="font-bold">Available riders</h2>
        <span className="text-[#5F6E66]">{availableRiders.isLoading ? 'Loading…' : availableRiders.isError ? 'Did not load' : availableRiders.data?.pagination.total ?? 0}</span>
        {availableRiders.data?.data.slice(0, 4).map((rider) => (
          <span key={rider.id} className="rounded-md bg-[#EAF2EC] px-2 py-0.5 text-xs text-[#24533F]">{rider.fullName || rider.user?.phone || sentence(rider.vehicleType)}</span>
        ))}
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="admin-panel overflow-hidden">
          {isLoading ? <LoadingNote>Loading deliveries…</LoadingNote>
            : isError && !data ? <ErrorNote onRetry={() => refetch()}>Deliveries did not load.</ErrorNote>
              : deliveries.length === 0 ? (
                <EmptyNote title={view === 'unassigned' ? 'No order is waiting for a rider' : 'No active deliveries'}>
                  {view === 'unassigned' ? 'Orders that need a rider appear here.' : 'Deliveries appear here once an order needs a rider.'}
                </EmptyNote>
              ) : (
                <ul className="divide-y divide-[#E0E9E2]">
                  {deliveries.map((del) => {
                    const delKey = getDeliveryId(del) || del.orderId;
                    const isSelected = getDeliveryId(selected) === delKey;
                    const isUnassigned = del.deliveryStatus === 'unassigned';
                    return (
                      <li key={delKey} className={isSelected ? 'bg-[#EAF2EC] shadow-[inset_3px_0_0_#24533F]' : ''}>
                        <button type="button" aria-pressed={isSelected} onClick={() => setSelectedDelivery(del)} className="block w-full cursor-pointer space-y-1 px-3 pt-3 pb-2 text-left -outline-offset-2 hover:bg-[#F3F7EE]">
                          <span className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold">#{del.orderNumber}</span>
                            <OrderStatusBadge type="delivery" status={del.deliveryStatus} />
                          </span>
                          <span className="flex items-center gap-2">
                            <span className="truncate font-semibold">{del.restaurant?.name}</span>
                            <VerticalBadge vertical={del.vertical} />
                          </span>
                          <span className="flex flex-wrap justify-between gap-x-3 text-xs text-[#5F6E66]">
                            <span>{del.rider ? `${riderName(del.rider)} · ${formatLocationSummary(del.location)}` : 'No rider yet'}</span>
                            {typeof del.deliveryAgeMinutes === 'number' && <span>{del.deliveryAgeMinutes} min old</span>}
                          </span>
                        </button>
                        {isUnassigned && (
                          <div className="flex gap-2 px-3 pb-3">
                            <button type="button" className="admin-primary admin-small" onClick={() => startAssign(del)}>Assign rider</button>
                            <button type="button" className="admin-control admin-small" title="Offer this order to riders again" disabled={retrying(del.orderId)} onClick={() => retry(del.orderId)}>{retrying(del.orderId) ? 'Retrying…' : 'Retry'}</button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
          <Pager page={page} totalPages={data?.totalPages ?? 1} onPage={(next) => { setPage(next); setSelectedDelivery(null); }} />
        </div>

        <div className="space-y-3 lg:sticky lg:top-0 lg:col-span-2">
          <DispatchMap
            deliveries={deliveries}
            idleRiders={availableRiders.data?.data ?? []}
            selectedId={getDeliveryId(selected)}
            onSelect={setSelectedDelivery}
          />
          <div className="admin-panel p-4">
            {selected ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <h3 className="text-base font-bold">Order #{selected.orderNumber}</h3>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="admin-primary" onClick={() => startAssign(selected)}>Choose a rider</button>
                    <button type="button" className="admin-control" disabled={retrying(selected.orderId)} onClick={() => retry(selected.orderId)}>{retrying(selected.orderId) ? 'Retrying…' : 'Retry dispatch'}</button>
                  </div>
                </div>
                <dl className="grid gap-4 text-sm md:grid-cols-3">
                  <Stop label="Pickup" point={selected.restaurantLocation} missing="No outlet coordinates">
                    <p className="font-semibold">{selected.restaurant?.name}</p>
                    <p>{selected.restaurant?.outletName}</p>
                    <p className="text-[#5F6E66]">{selected.restaurant?.address}</p>
                  </Stop>
                  <Stop label="Rider" point={selected.location} missing={selected.rider ? 'No GPS from this rider' : ''}>
                    {selected.rider ? <>
                      <p className="font-semibold">{riderName(selected.rider)}</p>
                      <p>{[selected.rider.phone, sentence(selected.rider.vehicleType ?? '')].filter(Boolean).join(' · ')}</p>
                      {selected.location && <p className="text-[#5F6E66]">{formatLocationSummary(selected.location)}</p>}
                    </> : <p>No rider yet</p>}
                  </Stop>
                  <Stop label="Drop-off" point={selected.customerLocation} missing="No dropoff coordinates">
                    {selected.customerLocation?.address && <p>{selected.customerLocation.address}</p>}
                  </Stop>
                </dl>
              </div>
            ) : (
              <EmptyNote title="Pick a delivery from the list">Its pickup, rider and drop-off show here.</EmptyNote>
            )}
          </div>
        </div>
      </div>

      {assigning && (
        <ConfirmDialog
          title="Assign rider"
          confirmLabel="Confirm Assignment"
          pendingLabel="Assigning…"
          pending={manualAssignMutation.isPending}
          disabled={!targetRiderId.trim()}
          error={actionError}
          onConfirm={() => manualAssignMutation.mutate({ orderId: assigning.orderId, riderId: targetRiderId.trim() })}
          onCancel={() => { setAssigning(null); setActionError(null); }}
        >
          <p>
            Order #{assigning.orderNumber}{assigning.restaurant?.name ? `, ${assigning.restaurant.name}` : ''}.
            {assigning.rider && <> Current rider: <strong>{riderName(assigning.rider)}</strong>.</>}
          </p>
          {availableRiders.isError ? <p>Available riders did not load. You can still use a rider ID.</p> : availableRiders.data?.data.length ? (
            <fieldset className="max-h-56 overflow-y-auto rounded-lg border border-[#E0E9E2]">
              <legend className="sr-only">Available riders</legend>
              {availableRiders.data.data.map((rider) => (
                <label key={rider.id} className="flex cursor-pointer items-center gap-3 border-b border-[#E0E9E2] px-3 py-2 last:border-b-0 hover:bg-[#F3F7EE]">
                  <input type="radio" name="rider" checked={targetRiderId === rider.id} onChange={() => setTargetRiderId(rider.id)} />
                  <span>
                    <span className="block font-semibold">{rider.fullName || 'Name not given'}</span>
                    <span className="block text-xs text-[#5F6E66]">{[rider.user?.phone, sentence(rider.vehicleType), rider.lastLocation ? `GPS ${formatAge(rider.lastLocation.ageSeconds)}` : 'No GPS'].filter(Boolean).join(' · ')}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          ) : <p>No rider is available right now.</p>}
          <label className="block font-semibold">
            Or use a rider ID
            <input type="text" value={targetRiderId} onChange={(e) => setTargetRiderId(e.target.value)} placeholder="Paste the rider ID" className="admin-control mt-1 w-full font-normal" />
          </label>
          <p className="text-xs text-[#5F6E66]">The rider must be approved and not suspended.</p>
        </ConfirmDialog>
      )}
    </div>
  );
};

function Stop({ label, point, missing, children }: { label: string; point?: { latitude: number; longitude: number } | null; missing: string; children?: React.ReactNode }) {
  return (
    <div>
      <dt className="mb-1 text-xs font-semibold text-[#5F6E66]">{label}</dt>
      <dd className="space-y-0.5">
        {children}
        <p className="text-xs text-[#5F6E66]">{isValidCoord(point?.latitude, point?.longitude) ? `${point!.latitude.toFixed(5)}, ${point!.longitude.toFixed(5)}` : missing}</p>
      </dd>
    </div>
  );
}
