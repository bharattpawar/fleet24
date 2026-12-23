import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ridersApi } from '@/lib/api/riders';
import type { RiderVerificationStatus, RiderAvailabilityStatus } from '@/types/riders';
import { EmptyNote, ErrorNote, FilterTabs, LoadingNote, Pager, RefreshButton, SearchBox } from '@/components/ui/ListTools';
import { sentence } from '@/lib/format';
import { RiderStatusBadge } from './components/RiderStatusBadge';
import { RiderDetailDrawer } from './components/RiderDetailDrawer';

const VERIFICATION_TABS: Array<{ label: string; value: RiderVerificationStatus }> = [
  { label: 'All', value: 'all' },
  { label: 'Pending KYC', value: 'pending' },
  { label: 'Approved', value: 'approved' },
  { label: 'Rejected', value: 'rejected' },
];

export const RiderManagementScreen: React.FC = () => {
  const [selectedVerificationStatus, setSelectedVerificationStatus] =
    useState<RiderVerificationStatus>('all');
  const [selectedAvailabilityStatus, setSelectedAvailabilityStatus] =
    useState<RiderAvailabilityStatus>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [params, setParams] = useSearchParams();
  const selectedRiderId = params.get('record');
  const setSelectedRiderId = (id: string | null) => setParams((previous) => {
    const next = new URLSearchParams(previous);
    if (id) next.set('record', id);
    else next.delete('record');
    return next;
  });

  const { data, isLoading, isError, refetch, isFetching, isPlaceholderData } = useQuery({
    placeholderData: keepPreviousData,
    queryKey: [
      'admin',
      'riders',
      {
        verificationStatus: selectedVerificationStatus,
        availabilityStatus: selectedAvailabilityStatus,
        search: searchTerm,
        page,
      },
    ],
    queryFn: () =>
      ridersApi.listRiders({
        verificationStatus:
          selectedVerificationStatus === 'all' ? undefined : selectedVerificationStatus,
        availabilityStatus:
          selectedAvailabilityStatus === 'all' ? undefined : selectedAvailabilityStatus,
        search: searchTerm.trim() || undefined,
        page,
        limit: 15,
      }),
  });

  return (
    <div className="space-y-3">
      <h2 className="sr-only">Delivery Fleet Management & KYC</h2>
      <div className="flex flex-wrap items-center gap-2">
        <FilterTabs label="KYC status" tabs={VERIFICATION_TABS} value={selectedVerificationStatus} onChange={(value) => { setSelectedVerificationStatus(value); setPage(1); }} />
        <select
          aria-label="Availability"
          className="admin-control"
          value={selectedAvailabilityStatus}
          onChange={(e) => { setSelectedAvailabilityStatus(e.target.value as RiderAvailabilityStatus); setPage(1); }}
        >
          <option value="all">Any availability</option>
          <option value="available">Available</option>
          <option value="busy">On delivery</option>
          <option value="offline">Offline</option>
        </select>
        <SearchBox label="Search riders" placeholder="Search name, plate or licence" value={searchTerm} onChange={(value) => { setSearchTerm(value); setPage(1); }} />
        <span className="ml-auto"><RefreshButton busy={isFetching} onClick={() => refetch()} /></span>
      </div>

      <div className="admin-panel overflow-hidden">
        {isError && !data ? <ErrorNote onRetry={() => refetch()}>Riders did not load.</ErrorNote>
          : isLoading ? <LoadingNote>Loading riders…</LoadingNote>
            : !data?.data.length ? <EmptyNote title="No riders match these filters">Try another status or clear the search.</EmptyNote>
              : (
                <div className={`overflow-x-auto ${isPlaceholderData ? 'opacity-60' : ''}`} aria-busy={isPlaceholderData}>
                  <table className="w-full text-left">
                    <thead>
                      <tr><th>Rider</th><th>Vehicle</th><th>Licence</th><th>KYC</th><th>Now</th><th>Account</th><th><span className="sr-only">Action</span></th></tr>
                    </thead>
                    <tbody>
                      {data.data.map((r) => (
                        <tr key={r.id} onClick={() => setSelectedRiderId(r.id)} className="cursor-pointer">
                          <td>
                            <div className="font-bold">{r.fullName || 'Name not given'}</div>
                            <div className="text-xs text-[#5F6E66]">{r.user?.phone}</div>
                          </td>
                          <td>
                            <div>{sentence(r.vehicleType)}</div>
                            <div className="text-xs text-[#5F6E66]">{r.vehicleNumber || 'No plate given'}</div>
                          </td>
                          <td>{r.licenseNumber || '—'}</td>
                          <td><RiderStatusBadge type="verification" status={r.verificationStatus} /></td>
                          <td><RiderStatusBadge type="availability" status={r.availabilityStatus} /></td>
                          <td><RiderStatusBadge type="suspension" status={r.isSuspended} /></td>
                          <td className="text-right">
                            <button type="button" className="admin-control admin-small" aria-label={`Manage ${r.fullName || 'rider'}`} onClick={(e) => { e.stopPropagation(); setSelectedRiderId(r.id); }}>Manage</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
        {data && data.pagination.totalPages > 1 && <Pager page={page} totalPages={data.pagination.totalPages} count={`${data.pagination.total} riders`} onPage={setPage} />}
      </div>

      {selectedRiderId && <RiderDetailDrawer riderId={selectedRiderId} onClose={() => setSelectedRiderId(null)} />}
    </div>
  );
};
