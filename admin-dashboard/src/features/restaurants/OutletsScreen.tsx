import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { restaurantsApi } from '@/lib/api/restaurants';
import { VerticalBadge, VerticalFilter, verticalParam, partnerLabel, type VerticalFilterValue } from '@/components/vertical/Vertical';
import { EmptyNote, ErrorNote, LoadingNote, Pager } from '@/components/ui/ListTools';
import { OutletManagementTable } from './components/OutletManagementTable';
import { RestaurantDetailsDrawer } from './components/RestaurantDetailsDrawer';

export function OutletsScreen() {
  const [page, setPage] = useState(1);
  const [vertical, setVertical] = useState<VerticalFilterValue>('all');
  const [restaurantId, setRestaurantId] = useState('');
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const directory = useQuery({
    queryKey: ['admin', 'restaurants', 'outlet-directory', page, vertical],
    queryFn: () => restaurantsApi.listRestaurants({ page, limit: 25, vertical: verticalParam(vertical) }),
  });
  const restaurants = directory.data?.data ?? [];
  const restaurant = restaurants.find(({ id }) => id === restaurantId) ?? restaurants[0];
  const outlets = useQuery({
    queryKey: ['admin', 'restaurant', restaurant?.id, 'outlets'],
    queryFn: () => restaurantsApi.listOutlets(restaurant!.id),
    enabled: Boolean(restaurant),
  });

  return (
    <div className="space-y-3">
      <div className="admin-panel flex flex-wrap items-center gap-2 p-3">
        <VerticalFilter value={vertical} onChange={(v) => { setVertical(v); setPage(1); setRestaurantId(''); }} />
        <label htmlFor="outlet-restaurant" className="text-sm font-semibold">{partnerLabel(vertical)}</label>
        <select id="outlet-restaurant" className="admin-control max-w-full" value={restaurant?.id ?? ''} onChange={(event) => setRestaurantId(event.target.value)}>
          {restaurants.map(({ id, name, vertical: v }) => <option key={id} value={id}>{name}{vertical === 'all' && v === 'grocery' ? ' (Grocery)' : ''}</option>)}
        </select>
        {restaurant && <VerticalBadge vertical={restaurant.vertical} />}
        {restaurant && <button className="admin-control cursor-pointer" onClick={() => setDrawerId(restaurant.id)}>{partnerLabel(restaurant.vertical ?? 'restaurant')} details</button>}
      </div>
      {directory.isError || outlets.isError ? (
        <div className="admin-panel"><ErrorNote onRetry={() => directory.isError ? directory.refetch() : outlets.refetch()}>Outlets did not load.</ErrorNote></div>
      ) : directory.isLoading || outlets.isLoading ? (
        <div className="admin-panel"><LoadingNote>Loading outlets…</LoadingNote></div>
      ) : restaurant ? (
        <OutletManagementTable restaurantId={restaurant.id} isRestaurantSuspended={restaurant.verificationStatus === 'suspended'} outlets={outlets.data ?? []} />
      ) : (
        <div className="admin-panel"><EmptyNote title={`No ${partnerLabel(vertical, true).toLowerCase()} here yet`} /></div>
      )}
      {(directory.data?.totalPages ?? 0) > 1 && (
        <div className="admin-panel">
          <Pager page={page} totalPages={directory.data!.totalPages} count="25 restaurants in the list above" onPage={(next) => { setPage(next); setRestaurantId(''); }} />
        </div>
      )}
      {drawerId && <RestaurantDetailsDrawer restaurantId={drawerId} onClose={() => setDrawerId(null)} initialTab="outlets" />}
    </div>
  );
}
