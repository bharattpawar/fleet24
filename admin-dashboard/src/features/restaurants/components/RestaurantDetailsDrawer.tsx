import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { restaurantsApi } from '@/lib/api/restaurants';
import { VerticalBadge } from '@/components/vertical/Vertical';
import { ConfirmDialog, ReasonDialog, RecordDrawer } from '@/components/ui/Dialog';
import { Fields, Section } from '@/components/ui/Fields';
import { ErrorNote, FilterTabs, LoadingNote } from '@/components/ui/ListTools';
import { KycDocumentReview } from './KycDocumentReview';
import { ApplicationDetailsCard } from './ApplicationDetailsCard';
import { OutletManagementTable } from './OutletManagementTable';
import { MenuManagementTab } from './MenuManagementTab';
import { EditRestaurantModal } from './EditRestaurantModal';
import { AddOutletModal } from './AddOutletModal';
import { RestaurantStatusBadge } from './RestaurantStatusBadge';

interface RestaurantDetailsDrawerProps {
  initialTab?: 'info' | 'outlets';
  restaurantId: string;
  onClose: () => void;
}

export const RestaurantDetailsDrawer: React.FC<RestaurantDetailsDrawerProps> = ({
  restaurantId,
  initialTab = 'info',
  onClose,
}) => {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'info' | 'outlets' | 'menu' | 'documents'>(initialTab);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [addOutletModalOpen, setAddOutletModalOpen] = useState(false);
  const [ask, setAsk] = useState<'approve' | 'reject' | 'suspend' | 'reinstate' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['admin', 'restaurant', restaurantId],
    queryFn: () => restaurantsApi.getRestaurantDetails(restaurantId),
  });

  const verifyRestaurantMutation = useMutation({
    mutationFn: (payload: { verificationStatus: 'approved' | 'rejected'; rejectionReason?: string }) =>
      restaurantsApi.verifyRestaurant(restaurantId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'restaurant', restaurantId] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'restaurants'] });
      setAsk(null);
      setActionError(null);
    },
    onError: (err: any) => {
      setActionError(err?.response?.data?.message || err?.message || 'Verification update failed');
    },
  });

  const suspendMutation = useMutation({
    mutationFn: (reason: string) =>
      restaurantsApi.suspendRestaurant(restaurantId, { suspensionReason: reason }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'restaurant', restaurantId] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'restaurants'] });
      setAsk(null);
      setActionError(null);
    },
    onError: (err: any) => {
      setActionError(err?.response?.data?.message || err?.message || 'Failed to suspend restaurant');
    },
  });

  const unsuspendMutation = useMutation({
    mutationFn: () => restaurantsApi.unsuspendRestaurant(restaurantId),
    onSuccess: () => {
      setAsk(null);
      queryClient.invalidateQueries({ queryKey: ['admin', 'restaurant', restaurantId] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'restaurants'] });
      setActionError(null);
    },
    onError: (err: any) => {
      setActionError(err?.response?.data?.message || err?.message || 'Failed to reinstate restaurant');
    },
  });

  const restaurant = data?.restaurant;
  const owner = data?.owner;
  const outlets = data?.outlets || [];
  const documents = data?.documents || [];

  const isSuspended = restaurant?.verificationStatus === 'suspended';
  const isPending = restaurant?.verificationStatus === 'pending';
  const isApproved = restaurant?.verificationStatus === 'approved';

  const openAsk = (next: NonNullable<typeof ask>) => { setActionError(null); setAsk(next); };
  const closeAsk = () => { setActionError(null); setAsk(null); };
  const unverified = documents.filter((document) => document.verificationStatus !== 'verified').length;

  return (
    <RecordDrawer
      wide
      title={restaurant?.name ?? 'Restaurant'}
      close={onClose}
      badges={restaurant && <><RestaurantStatusBadge status={restaurant.verificationStatus} /><VerticalBadge vertical={restaurant.vertical} /></>}
      subtitle={restaurant && `/${restaurant.slug}`}
      toolbar={restaurant && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {isPending && <>
              <button type="button" className="admin-primary" onClick={() => openAsk('approve')}>Approve</button>
              <button type="button" className="admin-control admin-danger-outline" onClick={() => openAsk('reject')}>Reject</button>
            </>}
            {isSuspended && <button type="button" className="admin-primary" onClick={() => openAsk('reinstate')}>Reinstate</button>}
            {isApproved && <button type="button" className="admin-control admin-danger-outline" onClick={() => openAsk('suspend')}>Suspend</button>}
            <button type="button" className="admin-control" onClick={() => setEditModalOpen(true)}>Edit profile</button>
          </div>
          <FilterTabs label="Restaurant details" value={activeTab} onChange={setActiveTab} tabs={[
            { label: 'Profile', value: 'info' },
            { label: `Outlets (${outlets.length})`, value: 'outlets' },
            { label: 'Menu', value: 'menu' },
            { label: `Documents (${documents.length})`, value: 'documents' },
          ]} />
        </div>
      )}
    >
      {isLoading ? <LoadingNote>Loading details…</LoadingNote>
        : isError || !restaurant ? <ErrorNote onRetry={() => refetch()}>These details did not load.</ErrorNote>
          : <>
            {activeTab === 'info' && <>
              {restaurant.suspensionReason && <Section title="Why it is suspended"><p className="text-sm">{restaurant.suspensionReason}</p></Section>}
              {restaurant.rejectionReason && <Section title="Why it was rejected"><p className="text-sm">{restaurant.rejectionReason}</p></Section>}
              <Section title="Profile">
                <Fields fields={[
                  ['Name', restaurant.name],
                  ['Slug', `/${restaurant.slug}`],
                  ['Description', restaurant.description || 'Not given'],
                ]} />
              </Section>
              <Section title="Owner">
                {owner ? <Fields fields={[
                  ['Name', owner.fullName || 'Not given'],
                  ['Phone', owner.phone],
                  ['Email', owner.email || 'Not given'],
                ]} /> : <p className="text-sm text-[#5F6E66]">No owner account linked.</p>}
              </Section>
              {data?.application && <ApplicationDetailsCard application={data.application} />}
            </>}
            {activeTab === 'outlets' && <>
              <div className="flex justify-end"><button type="button" className="admin-primary" onClick={() => setAddOutletModalOpen(true)}>Add outlet</button></div>
              <OutletManagementTable restaurantId={restaurantId} isRestaurantSuspended={isSuspended} outlets={outlets} />
            </>}
            {activeTab === 'menu' && <MenuManagementTab restaurantId={restaurantId} outlets={outlets} />}
            {activeTab === 'documents' && <KycDocumentReview restaurantId={restaurantId} documents={documents} />}
          </>}

      {editModalOpen && restaurant && (
        <EditRestaurantModal
          isOpen={editModalOpen}
          onClose={() => setEditModalOpen(false)}
          restaurant={{ id: restaurant.id, name: restaurant.name, description: restaurant.description, logoUrl: restaurant.logoUrl, ownerId: restaurant.ownerId }}
        />
      )}
      {addOutletModalOpen && restaurant && (
        <AddOutletModal isOpen={addOutletModalOpen} onClose={() => setAddOutletModalOpen(false)} restaurantId={restaurant.id} restaurantName={restaurant.name} />
      )}

      {ask === 'approve' && (
        <ConfirmDialog title={`Approve ${restaurant?.name}?`} confirmLabel="Approve now" pendingLabel="Approving…" pending={verifyRestaurantMutation.isPending} error={actionError}
          onConfirm={() => verifyRestaurantMutation.mutate({ verificationStatus: 'approved' })} onCancel={closeAsk}>
          <p>It joins Fleet24 as an approved partner. Check the FSSAI licence, PAN and bank details first.</p>
          {unverified > 0 && <p className="font-semibold text-[#6E4703]">{unverified} of {documents.length} documents are not verified yet.</p>}
          {documents.length === 0 && <p className="font-semibold text-[#6E4703]">No documents are uploaded.</p>}
        </ConfirmDialog>
      )}
      {ask === 'reinstate' && (
        <ConfirmDialog title={`Reinstate ${restaurant?.name}?`} confirmLabel="Reinstate now" pendingLabel="Reinstating…" pending={unsuspendMutation.isPending} error={actionError}
          onConfirm={() => unsuspendMutation.mutate()} onCancel={closeAsk}>
          <p>The suspension ends. Then check in Outlets that each outlet accepts orders as it should.</p>
        </ConfirmDialog>
      )}
      {ask === 'suspend' && (
        <ReasonDialog title={`Suspend ${restaurant?.name}?`} placeholder="For example: food quality complaints, legal dispute" confirmLabel="Suspend now" pendingLabel="Suspending…" pending={suspendMutation.isPending} error={actionError}
          onConfirm={(reason) => suspendMutation.mutate(reason)} onCancel={closeAsk}>
          <p>All its outlets stop taking new orders at once.</p>
        </ReasonDialog>
      )}
      {ask === 'reject' && (
        <ReasonDialog title={`Reject ${restaurant?.name}?`} placeholder="For example: FSSAI licence not valid, duplicate restaurant" confirmLabel="Reject now" pendingLabel="Rejecting…" pending={verifyRestaurantMutation.isPending} error={actionError}
          onConfirm={(rejectionReason) => verifyRestaurantMutation.mutate({ verificationStatus: 'rejected', rejectionReason })} onCancel={closeAsk}>
          <p>The application is turned down. Say what is wrong so it can be fixed.</p>
        </ReasonDialog>
      )}
    </RecordDrawer>
  );
};
