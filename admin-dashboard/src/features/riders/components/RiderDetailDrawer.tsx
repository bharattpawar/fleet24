import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ridersApi } from '@/lib/api/riders';
import { ConfirmDialog, ReasonDialog, RecordDrawer } from '@/components/ui/Dialog';
import { Fields, Section } from '@/components/ui/Fields';
import { ErrorNote, LoadingNote } from '@/components/ui/ListTools';
import { ist, sentence } from '@/lib/format';
import { RiderStatusBadge } from './RiderStatusBadge';

interface RiderDetailDrawerProps {
  riderId: string;
  onClose: () => void;
}

export const RiderDetailDrawer: React.FC<RiderDetailDrawerProps> = ({
  riderId,
  onClose,
}) => {
  const queryClient = useQueryClient();
  const [ask, setAsk] = useState<'approve' | 'reject' | 'suspend' | 'reinstate' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data: rider, isLoading, isError, refetch } = useQuery({
    queryKey: ['admin', 'rider', riderId],
    queryFn: () => ridersApi.getRiderDetails(riderId),
  });

  const verifyMutation = useMutation({
    mutationFn: (payload: { verificationStatus: 'approved' | 'rejected'; rejectionReason?: string }) =>
      ridersApi.verifyRider(riderId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'rider', riderId] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'riders'] });
      setAsk(null);
      setActionError(null);
    },
    onError: (err: any) => {
      setActionError(err?.response?.data?.message || err?.message || 'Verification update failed');
    },
  });

  const suspendMutation = useMutation({
    mutationFn: (reason: string) =>
      ridersApi.suspendRider(riderId, { suspensionReason: reason }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'rider', riderId] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'riders'] });
      setAsk(null);
      setActionError(null);
    },
    onError: (err: any) => {
      setActionError(err?.response?.data?.message || err?.message || 'Failed to suspend rider');
    },
  });

  const unsuspendMutation = useMutation({
    mutationFn: () => ridersApi.unsuspendRider(riderId),
    onSuccess: () => {
      setAsk(null);
      queryClient.invalidateQueries({ queryKey: ['admin', 'rider', riderId] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'riders'] });
      setActionError(null);
    },
    onError: (err: any) => {
      setActionError(err?.response?.data?.message || err?.message || 'Failed to unsuspend rider');
    },
  });

  const isSuspended = !!rider?.suspensionReason;
  const isPending = rider?.verificationStatus === 'pending';
  const isApproved = rider?.verificationStatus === 'approved';

  const name = rider?.fullName || 'this rider';
  const openAsk = (next: NonNullable<typeof ask>) => { setActionError(null); setAsk(next); };
  const closeAsk = () => { setActionError(null); setAsk(null); };

  return (
    <RecordDrawer
      title={rider ? rider.fullName || 'Name not given' : 'Rider'}
      close={onClose}
      badges={rider && <>
        <RiderStatusBadge type="verification" status={rider.verificationStatus} />
        {isSuspended && <RiderStatusBadge type="suspension" status={true} />}
        <RiderStatusBadge type="availability" status={rider.availabilityStatus} />
      </>}
      subtitle={rider?.user?.phone}
      toolbar={rider && (isPending || isSuspended || isApproved) && (
        <div className="flex flex-wrap gap-2">
          {isPending && <>
            <button type="button" className="admin-primary" onClick={() => openAsk('approve')}>Approve KYC</button>
            <button type="button" className="admin-control admin-danger-outline" onClick={() => openAsk('reject')}>Reject</button>
          </>}
          {isSuspended ? <button type="button" className="admin-primary" onClick={() => openAsk('reinstate')}>Reinstate</button>
            : isApproved && <button type="button" className="admin-control admin-danger-outline" onClick={() => openAsk('suspend')}>Suspend</button>}
        </div>
      )}
    >
      {isLoading ? <LoadingNote>Loading rider…</LoadingNote>
        : isError || !rider ? <ErrorNote onRetry={() => refetch()}>This rider did not load.</ErrorNote>
          : <>
            {rider.suspensionReason && <Section title="Why the rider is suspended"><p className="text-sm">{rider.suspensionReason}</p></Section>}
            <Section title="Work now">
              <Fields fields={[
                ['Active deliveries', `${rider.currentActiveOrdersCount ?? '—'} of ${rider.maxActiveOrders ?? '—'} allowed`],
                ['App', rider.isOnline ? 'Online' : 'Offline'],
              ]} />
            </Section>
            <Section title="KYC" aside={<RiderStatusBadge type="verification" status={rider.verificationStatus} />}>
              <Fields fields={[
                ['Driving licence', rider.licenseNumber || 'Not given'],
                ['Date of birth', rider.dateOfBirth ? new Date(rider.dateOfBirth).toLocaleDateString('en-IN') : 'Not given'],
                ...(rider.approvedAt ? [
                  ['Approved on (IST)', ist(rider.approvedAt)],
                  ['Approved by', rider.approver?.fullName || rider.approver?.phone || '—'],
                ] as [string, string][] : []),
              ]} />
            </Section>
            <Section title="Contact and vehicle">
              <Fields fields={[
                ['Phone', rider.user?.phone || 'Not given'],
                ['Email', rider.user?.email || 'Not given'],
                ['Vehicle', sentence(rider.vehicleType)],
                ['Number plate', rider.vehicleNumber || 'Not given'],
                ['Joined (IST)', ist(rider.createdAt)],
              ]} />
            </Section>
          </>}

      {ask === 'approve' && (
        <ConfirmDialog title={`Approve ${name}?`} confirmLabel="Approve now" pendingLabel="Approving…" pending={verifyMutation.isPending} error={actionError}
          onConfirm={() => verifyMutation.mutate({ verificationStatus: 'approved' })} onCancel={closeAsk}>
          <p>The rider can then go online and get orders. Check the licence and number plate first.</p>
          {!rider?.licenseNumber && <p className="font-semibold text-[#6E4703]">No driving licence number is given.</p>}
        </ConfirmDialog>
      )}
      {ask === 'reinstate' && (
        <ConfirmDialog title={`Reinstate ${name}?`} confirmLabel="Reinstate now" pendingLabel="Reinstating…" pending={unsuspendMutation.isPending} error={actionError}
          onConfirm={() => unsuspendMutation.mutate()} onCancel={closeAsk}>
          <p>The suspension ends and the rider can go online again.</p>
        </ConfirmDialog>
      )}
      {ask === 'suspend' && (
        <ReasonDialog title={`Suspend ${name}?`} placeholder="For example: repeated cancellations, customer dispute" confirmLabel="Suspend now" pendingLabel="Suspending…" pending={suspendMutation.isPending} error={actionError}
          onConfirm={(reason) => suspendMutation.mutate(reason)} onCancel={closeAsk}>
          <p>The rider goes offline and gets no new orders.</p>
          {Boolean(rider?.currentActiveOrdersCount) && <p className="font-semibold text-[#6E4703]">This rider has {rider!.currentActiveOrdersCount} active {rider!.currentActiveOrdersCount === 1 ? 'delivery' : 'deliveries'} now.</p>}
        </ReasonDialog>
      )}
      {ask === 'reject' && (
        <ReasonDialog title={`Reject ${name}?`} placeholder="For example: licence not valid, documents expired" confirmLabel="Reject now" pendingLabel="Rejecting…" pending={verifyMutation.isPending} error={actionError}
          onConfirm={(rejectionReason) => verifyMutation.mutate({ verificationStatus: 'rejected', rejectionReason })} onCancel={closeAsk}>
          <p>Say what is wrong so the rider can fix it.</p>
        </ReasonDialog>
      )}
    </RecordDrawer>
  );
};
