import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ordersApi } from '@/lib/api/orders';
import { VerticalBadge } from '@/components/vertical/Vertical';
import { ConfirmDialog, FormError, RecordDrawer } from '@/components/ui/Dialog';
import { Fields, Section } from '@/components/ui/Fields';
import { ErrorNote, LoadingNote } from '@/components/ui/ListTools';
import { ist, money, orderAddress, sentence } from '@/lib/format';
import { OrderStatusBadge } from './OrderStatusBadge';

interface OrderDetailDrawerProps {
  orderId: string;
  readOnly?: boolean;
  onClose: () => void;
}

export const OrderDetailDrawer: React.FC<OrderDetailDrawerProps> = ({
  orderId,
  onClose,
  readOnly = false,
}) => {
  const queryClient = useQueryClient();
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const { data: order, isLoading, isError, refetch } = useQuery({
    queryKey: ['admin', 'order', orderId],
    queryFn: () => ordersApi.getOrderDetails(orderId),
  });

  const cancelMutation = useMutation({
    mutationFn: (reason: string) => ordersApi.cancelOrder(orderId, { reason }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'order', orderId] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'orders'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'deliveries', 'active'] });
      setCancelModalOpen(false);
      setCancelReason('');
      setActionError(null);
    },
    onError: (err: any) => {
      setActionError(err?.response?.data?.message || err?.message || 'Failed to cancel order');
    },
  });

  const retryDispatchMutation = useMutation({
    mutationFn: () => ordersApi.retryDispatch(orderId),
    onSuccess: (result) => {
      setNotice(result?.message ?? null);
      queryClient.invalidateQueries({ queryKey: ['admin', 'order', orderId] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'orders'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'deliveries', 'active'] });
      setActionError(null);
    },
    onError: (err: any) => {
      setActionError(err?.response?.data?.message || err?.message || 'Dispatch retry failed');
    },
  });

  const isCancellable = order && order.status !== 'delivered' && order.status !== 'cancelled';
  const isDispatchRetryEligible =
    order &&
    ['confirmed', 'preparing', 'ready_for_pickup'].includes(order.status) &&
    (!order.delivery || order.delivery.status === 'unassigned');

  const address = orderAddress(order?.deliveryAddress);
  const extraCharges = (order?.packagingCharge || 0) + (order?.taxes || 0);
  const payment = order?.payment;
  const captured = payment && ['captured', 'refunded', 'partially_refunded'].includes(payment.status);
  const canRetry = !readOnly && isDispatchRetryEligible;
  const canCancel = !readOnly && isCancellable;

  return (
    <RecordDrawer
      wide
      title={order ? `#${order.orderNumber}` : 'Order'}
      close={onClose}
      badges={order && <><OrderStatusBadge type="order" status={order.status} /><VerticalBadge vertical={order.vertical} /></>}
      subtitle={order && `Placed ${ist(order.createdAt)} IST`}
      toolbar={order && (
        <div className="flex flex-wrap items-center gap-2">
          {canRetry && (
            <button type="button" className="admin-primary" disabled={retryDispatchMutation.isPending} onClick={() => { setNotice(null); retryDispatchMutation.mutate(); }}>
              {retryDispatchMutation.isPending ? 'Looking for a rider…' : 'Retry Dispatch Matching'}
            </button>
          )}
          {canCancel && (
            <button type="button" className="admin-control admin-danger-outline" onClick={() => { setActionError(null); setCancelModalOpen(true); }}>Administrative Cancel & Refund</button>
          )}
          <Link className="admin-control" to={`/finance/ledger?orderId=${orderId}`}>View ledger entries</Link>
          <div className="ml-auto text-right">
            <div className="text-xs text-[#5F6E66]">Order total</div>
            <div className="text-base font-bold">{money(order.totalPayable)}</div>
          </div>
        </div>
      )}
    >
      {!cancelModalOpen && <FormError>{actionError}</FormError>}
      {notice && <p role="status" className="rounded-lg border border-[#BBD6C6] bg-[#E6F1EA] px-3 py-2 text-sm text-[#1F4937]">{notice}</p>}
      {isLoading ? <LoadingNote>Loading order…</LoadingNote>
        : isError ? <ErrorNote onRetry={() => refetch()}>This order did not load.</ErrorNote>
          : order ? <>
            {(order.cancellationReason || order.cancelledAt) && (
              <Section title="Cancellation">
                <Fields fields={[
                  ['Reason', order.cancellationReason || '—'],
                  ['Cancelled at (IST)', ist(order.cancelledAt)],
                ]} />
              </Section>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              <Section title="Outlet">
                <p className="text-sm font-semibold">{order.restaurant.name}</p>
                <p className="text-sm">{order.restaurant.outletName}</p>
                <p className="mt-1 text-sm text-[#5F6E66]">{order.restaurant.address}</p>
                {order.restaurant.outletPhone && <p className="text-sm text-[#5F6E66]">{order.restaurant.outletPhone}</p>}
              </Section>
              <Section title="Customer">
                <p className="text-sm font-semibold">{order.customer.fullName || 'Name not given'}</p>
                <p className="text-sm">{order.customer.phone}</p>
                <p className="mt-1 text-sm text-[#5F6E66]">{address || 'No address text was saved with this order.'}</p>
                {order.deliveryInstructions && <p className="mt-2 rounded-md bg-[#F5F8F5] px-2 py-1.5 text-sm"><strong>Note:</strong> {order.deliveryInstructions}</p>}
              </Section>
            </div>

            <Section title={`Items (${order.items?.length ?? 0})`}>
              <ul className="divide-y divide-[#E0E9E2] text-sm">
                {order.items?.map((item) => (
                  <li key={item.id} className="flex justify-between gap-3 py-2">
                    <span><span className="font-semibold">{item.name}</span> <span className="text-[#5F6E66]">× {item.quantity}</span></span>
                    <span className="shrink-0">{money(item.totalPrice)}</span>
                  </li>
                ))}
              </ul>
              <dl className="mt-1 space-y-1 border-t border-[#C9D8CE] pt-2 text-sm">
                <Amount label="Items" value={order.itemSubtotal} />
                <Amount label="Delivery" value={order.deliveryCharge} />
                {extraCharges > 0 && <Amount label="Taxes" value={extraCharges} />}
                {order.discountAmount > 0 && <Amount label="Discount" value={-order.discountAmount} />}
                <div className="flex justify-between gap-3 border-t border-[#E0E9E2] pt-2 font-bold"><dt>Total</dt><dd>{money(order.totalPayable)}</dd></div>
              </dl>
            </Section>

            {order.delivery && (
              <Section title="Delivery" aside={<OrderStatusBadge type="delivery" status={order.delivery.status} />}>
                {order.delivery.rider ? (
                  <Fields fields={[
                    ['Rider', order.delivery.rider.fullName || 'Name not given'],
                    ['Phone', order.delivery.rider.phone],
                    ['Vehicle', [sentence(order.delivery.rider.vehicleType ?? ''), order.delivery.rider.vehicleNumber].filter(Boolean).join(' · ') || '—'],
                    ['Picked up (IST)', ist(order.delivery.pickedUpAt)],
                    ['Delivered (IST)', ist(order.delivery.completedAt)],
                  ]} />
                ) : <p className="text-sm text-[#5F6E66]">No rider on this order.</p>}
              </Section>
            )}

            <Section title="Payment" aside={payment && <OrderStatusBadge type="payment" status={payment.status} />}>
              {payment ? <>
                <Fields fields={[
                  [captured ? 'Captured amount' : 'Payment amount', money(payment.amount, payment.currency)],
                  ['Paid at (IST)', payment.paidAt ? ist(payment.paidAt) : '—'],
                  ['Provider', payment.provider],
                  ['Provider order reference', <span className="break-all">{payment.providerOrderId || '—'}</span>],
                  ['Provider payment reference', <span className="break-all">{payment.providerPaymentId || '—'}</span>],
                  ['Payment record', <Link className="text-[#24533F] underline" to={`/finance/payments?record=${payment.id}`}>Open payment</Link>],
                ]} />
                {payment.refunds.length > 0 && (
                  <div className="mt-2 border-t border-[#E0E9E2] pt-3 text-sm">
                    <h4 className="font-bold">Refunds</h4>
                    {payment.refunds.map((refund) => (
                      <div key={refund.id} className="mt-2 rounded-lg border border-[#E0E9E2] p-3">
                        <p className="font-semibold">{money(refund.amount, payment.currency)} · {refund.status}</p>
                        <p>{refund.reason}</p>
                        <p className="text-[#5F6E66]">Created {ist(refund.createdAt)} IST</p>
                        {refund.providerRefundId && <p className="break-all text-[#5F6E66]">Provider reference {refund.providerRefundId}</p>}
                        {refund.isManualReviewRequired && <p className="font-semibold text-amber-800">Manual review required</p>}
                        <Link className="text-[#24533F] underline" to={`/finance/refunds?record=${refund.id}`}>Open refund</Link>
                      </div>
                    ))}
                  </div>
                )}
              </> : <p className="text-sm text-[#5F6E66]">No payment record</p>}
            </Section>

            {order.timeline?.length > 0 && (
              <Section title="Timeline">
                <ol className="space-y-3 border-l-2 border-[#E0E9E2] pl-4 text-sm">
                  {order.timeline.map((event) => (
                    <li key={event.id}>
                      <div className="flex flex-wrap justify-between gap-x-3">
                        <span className="font-semibold">{sentence(event.eventType)}</span>
                        <time className="text-[#5F6E66]" dateTime={event.timestamp} title={`${ist(event.timestamp)} IST`}>{new Date(event.timestamp).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })}</time>
                      </div>
                      {event.description && <p className="text-[#5F6E66]">{event.description}</p>}
                    </li>
                  ))}
                </ol>
              </Section>
            )}
          </> : null}

      {cancelModalOpen && (
        <ConfirmDialog
          danger
          title="Cancel Order & Release Fleet"
          confirmLabel="Confirm Cancellation"
          pendingLabel="Cancelling…"
          cancelLabel="Keep Order"
          pending={cancelMutation.isPending}
          disabled={!cancelReason.trim()}
          error={actionError}
          onConfirm={() => cancelMutation.mutate(cancelReason)}
          onCancel={() => { setCancelModalOpen(false); setActionError(null); }}
        >
          <p>This frees the rider, tells the kitchen, and starts a refund if the customer has already paid. It cannot be undone.</p>
          <label className="block font-semibold">
            Reason (required)
            <textarea
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Reason (e.g. restaurant unable to prepare, customer address unreachable)..."
              rows={3}
              className="admin-control mt-1 w-full font-normal"
            />
          </label>
        </ConfirmDialog>
      )}
    </RecordDrawer>
  );
};

function Amount({ label, value }: { label: string; value: number }) {
  return <div className="flex justify-between gap-3"><dt className="text-[#5F6E66]">{label}</dt><dd>{money(value || 0)}</dd></div>;
}
