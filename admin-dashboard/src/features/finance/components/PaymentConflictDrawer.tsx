import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ordersApi } from '@/lib/api/orders';
import { ConfirmDialog, FormError, RecordDrawer } from '@/components/ui/Dialog';
import { Fields, FormRow, Section } from '@/components/ui/Fields';
import { ErrorNote, LoadingNote } from '@/components/ui/ListTools';
import { ist, money, sentence } from '@/lib/format';
import { ConflictStatusBadge } from './ConflictStatusBadge';

interface PaymentConflictDrawerProps {
  orderId: string | null;
  onClose: () => void;
  onRefundApproved?: () => void;
}

export const PaymentConflictDrawer: React.FC<PaymentConflictDrawerProps> = ({
  orderId,
  onClose,
  onRefundApproved,
}) => {
  const queryClient = useQueryClient();
  const [showConfirm, setShowConfirm] = useState(false);
  const [adminNote, setAdminNote] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const { data: conflict, isLoading, isError, refetch } = useQuery({
    queryKey: ['admin', 'payment-conflict', orderId],
    queryFn: () => ordersApi.getPaymentConflictDetails(orderId!),
    enabled: !!orderId,
  });

  const approveMutation = useMutation({
    mutationFn: () =>
      ordersApi.approveConflictRefund(orderId!, {
        reason: adminNote.trim() || undefined,
      }),
    onSuccess: () => {
      setShowConfirm(false);
      setAdminNote('');
      setActionError(null);
      queryClient.invalidateQueries({ queryKey: ['admin', 'payment-conflicts'] });
      refetch();
      if (onRefundApproved) onRefundApproved();
    },
    onError: (err: any) => {
      const msg = err.response?.data?.message || err.message || 'Refund approval failed';
      setActionError(msg);
    },
  });

  if (!orderId) return null;

  const isEligibleForRefund =
    conflict &&
    conflict.status === 'payment_conflict' &&
    (!conflict.refund || conflict.refund.status === 'failed');

  const paid = conflict && money(conflict.payment?.amount ?? conflict.totalPayable);
  const other = conflict?.conflictDetails?.conflictingActiveOrder;

  return (
    <RecordDrawer
      title="Payment conflict"
      close={onClose}
      badges={conflict && <ConflictStatusBadge status={conflict.authoritativeStatus} />}
      subtitle={conflict && `Order #${conflict.orderNumber}`}
      toolbar={isEligibleForRefund && <button type="button" className="admin-primary" onClick={() => { setActionError(null); setShowConfirm(true); }}>Approve full refund</button>}
    >
      {isLoading && <LoadingNote>Loading conflict…</LoadingNote>}
      {isError && <ErrorNote onRetry={() => refetch()}>This conflict did not load.</ErrorNote>}
      {conflict && <>
        <Section title="What happened">
          <p className="text-sm">
            The customer paid for this order while another order was still active. The payment is received, and this order
            is held back from the kitchen until an admin approves the refund.
          </p>
          {other && <p className="mt-2 text-sm">Active order: <strong>#{other.orderNumber}</strong> · {sentence(other.status)}</p>}
        </Section>

        <Section title="Payment received">
          <Fields fields={[
            ['Amount', <strong>{paid}</strong>],
            ['Status', conflict.payment?.status ? sentence(conflict.payment.status) : '—'],
            ['Paid at (IST)', ist(conflict.payment?.paidAt)],
            ['Provider', conflict.payment?.provider ? sentence(conflict.payment.provider) : '—'],
            ['Payment ID', <span className="break-all">{conflict.payment?.providerPaymentId || '—'}</span>],
            ['Provider order ID', <span className="break-all">{conflict.payment?.providerOrderId || '—'}</span>],
          ]} />
        </Section>

        {(conflict.refund || conflict.conflictDetails?.approvedByAdminUserId) && (
          <Section title="Refund" aside={<ConflictStatusBadge status={conflict.authoritativeStatus} />}>
            <Fields fields={[
              ...(conflict.refund ? [
                ['Amount', money(conflict.refund.amount)],
                ['Provider refund ID', conflict.refund.providerRefundId || 'Not received yet'],
                ['Attempts', conflict.refund.attemptCount],
              ] as [string, React.ReactNode][] : []),
              ...(conflict.conflictDetails?.approvedByAdminUserId ? [
                ['Approved at (IST)', ist(conflict.conflictDetails.approvedAt)],
                ['Approved by (admin ID)', conflict.conflictDetails.approvedByAdminUserId],
              ] as [string, React.ReactNode][] : []),
            ]} />
            {conflict.refund?.lastErrorMessage && <div className="mt-2"><FormError>Last try failed: {conflict.refund.lastErrorMessage}</FormError></div>}
          </Section>
        )}

        <Section title="Customer and restaurant">
          <Fields fields={[
            ['Customer', conflict.customer.name], ['Phone', conflict.customer.phone],
            ['Restaurant', conflict.restaurant.name], ['Outlet', conflict.restaurant.outletName],
          ]} />
        </Section>

        <Section title="History (IST)">
          {conflict.auditEvents?.length ? (
            <ul className="divide-y divide-[#E0E9E2] text-sm">
              {conflict.auditEvents.map((evt) => (
                <li key={evt.id} className="py-2">
                  <div className="flex flex-wrap justify-between gap-2"><span className="font-semibold">{sentence(evt.action)}</span><span className="text-xs text-[#5F6E66]">{ist(evt.createdAt)}</span></div>
                  {evt.details && <p className="break-all text-xs text-[#5F6E66]">{typeof evt.details === 'string' ? evt.details : JSON.stringify(evt.details)}</p>}
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-[#5F6E66]">Nothing recorded yet.</p>}
        </Section>
      </>}

      {showConfirm && conflict && (
        <ConfirmDialog title={`Refund ${money(conflict.totalPayable)} in full?`} confirmLabel="Refund in full" pendingLabel="Starting refund…" pending={approveMutation.isPending} error={actionError}
          onConfirm={() => approveMutation.mutate()} onCancel={() => { setShowConfirm(false); setActionError(null); }}>
          <p>The money goes back to <strong>{conflict.customer.name}</strong> through the gateway that took the payment. Your name is recorded.</p>
          <FormRow label="Note (optional)">
            <input type="text" value={adminNote} onChange={(e) => setAdminNote(e.target.value)} placeholder="Confirmed duplicate order with customer" className="admin-control w-full" />
          </FormRow>
        </ConfirmDialog>
      )}
    </RecordDrawer>
  );
};
