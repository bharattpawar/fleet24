import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { restaurantsApi } from '@/lib/api/restaurants';
import { apiErrorMessage } from '@/lib/api/disbursements';
import type { RestaurantVerificationStatus } from '@/types/restaurants';
import { VerticalBadge, VerticalFilter, verticalParam, partnerLabel, type VerticalFilterValue } from '@/components/vertical/Vertical';
import { EmptyNote, ErrorNote, FilterTabs, LoadingNote, Pager, RefreshButton, SearchBox } from '@/components/ui/ListTools';
import { RestaurantStatusBadge } from './components/RestaurantStatusBadge';
import { RestaurantDetailsDrawer } from './components/RestaurantDetailsDrawer';
import { AddRestaurantModal } from './components/AddRestaurantModal';

const STATUS_TABS: Array<{ label: string; value: RestaurantVerificationStatus }> = [
  { label: 'All', value: 'all' },
  { label: 'Pending', value: 'pending' },
  { label: 'Approved', value: 'approved' },
  { label: 'Suspended', value: 'suspended' },
  { label: 'Rejected', value: 'rejected' },
];

export const RestaurantManagementScreen: React.FC = () => {
  const [selectedStatus, setSelectedStatus] = useState<RestaurantVerificationStatus>('all');
  const [vertical, setVertical] = useState<VerticalFilterValue>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [params, setParams] = useSearchParams();
  const selectedRestaurantId = params.get('record');
  const setSelectedRestaurantId = (id: string | null) => setParams((previous) => {
    const next = new URLSearchParams(previous);
    if (id) next.set('record', id);
    else next.delete('record');
    return next;
  });
  const [addModalOpen, setAddModalOpen] = useState<boolean>(false);

  const { data, isLoading, isError, error, refetch, isFetching, isPlaceholderData } = useQuery({
    queryKey: ['admin', 'restaurants', { status: selectedStatus, vertical, search: searchTerm, page }],
    placeholderData: keepPreviousData,
    queryFn: () =>
      restaurantsApi.listRestaurants({
        verificationStatus: selectedStatus,
        vertical: verticalParam(vertical),
        search: searchTerm.trim() || undefined,
        page,
        limit: 15,
      }),
  });

  const partners = partnerLabel(vertical, true).toLowerCase();

  return (
    <div className="space-y-3">
      <h2 className="sr-only">Restaurant & Outlet Management</h2>
      <div className="flex flex-wrap items-center gap-2">
        <FilterTabs label="Status" tabs={STATUS_TABS} value={selectedStatus} onChange={(value) => { setSelectedStatus(value); setPage(1); }} />
        <VerticalFilter value={vertical} onChange={(v) => { setVertical(v); setPage(1); }} />
        <SearchBox label="Search restaurants and shops" placeholder="Search name or slug" value={searchTerm} onChange={(value) => { setSearchTerm(value); setPage(1); }} />
        <div className="ml-auto flex gap-2">
          <RefreshButton busy={isFetching} onClick={() => refetch()} />
          <button type="button" className="admin-primary" onClick={() => setAddModalOpen(true)}><Plus size={14} aria-hidden="true" />Add restaurant</button>
        </div>
      </div>

      <div className="admin-panel overflow-hidden">
        {isError && !data ? <ErrorNote onRetry={() => refetch()}>The list did not load. {apiErrorMessage(error)}</ErrorNote>
          : isLoading ? <LoadingNote>Loading {partners}…</LoadingNote>
            : !data?.data?.length ? <EmptyNote title={`No ${partners} match these filters`}>Try another status or clear the search.</EmptyNote>
              : (
                <div className={`overflow-x-auto ${isPlaceholderData ? 'opacity-60' : ''}`} aria-busy={isPlaceholderData}>
                  <table className="w-full text-left">
                    <thead>
                      <tr>
                        <th>Name</th><th>Owner</th><th className="num">Outlets</th><th className="num">Documents</th><th>Status</th><th>Joined (IST)</th><th><span className="sr-only">Action</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.data.map((r) => (
                        <tr key={r.id} onClick={() => setSelectedRestaurantId(r.id)} className="cursor-pointer">
                          <td>
                            <div className="flex flex-wrap items-center gap-2"><span className="font-bold">{r.name}</span><VerticalBadge vertical={r.vertical} /></div>
                            <div className="text-xs text-[#5F6E66]">/{r.slug}</div>
                          </td>
                          <td>
                            <div className="font-semibold">{r.owner ? r.owner.fullName || 'Name not given' : 'No owner linked'}</div>
                            <div className="text-xs text-[#5F6E66]">{r.owner?.phone}</div>
                          </td>
                          <td className="num">{r.outletCount}</td>
                          <td className="num">{r.documentCount}</td>
                          <td><RestaurantStatusBadge status={r.verificationStatus} /></td>
                          <td>{new Date(r.createdAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</td>
                          <td className="text-right">
                            <button type="button" className="admin-control admin-small" aria-label={`Manage ${r.name}`} onClick={(e) => { e.stopPropagation(); setSelectedRestaurantId(r.id); }}>Manage</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
        {data && data.totalPages > 1 && <Pager page={page} totalPages={data.totalPages} count={`${data.total} partners`} onPage={setPage} />}
      </div>

      {selectedRestaurantId && <RestaurantDetailsDrawer restaurantId={selectedRestaurantId} onClose={() => setSelectedRestaurantId(null)} />}
      {addModalOpen && <AddRestaurantModal isOpen={addModalOpen} onClose={() => setAddModalOpen(false)} />}
    </div>
  );
};
