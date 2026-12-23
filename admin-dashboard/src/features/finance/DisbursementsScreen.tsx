import { useState, type ChangeEvent, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { apiErrorMessage, disbursementsApi, type Payout, type Settlement } from '@/lib/api/disbursements';
import { restaurantsApi } from '@/lib/api/restaurants';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { ConfirmDialog, FormError, Modal, ReasonDialog, RecordDrawer } from '@/components/ui/Dialog';
import { Fields, FormRow, Section } from '@/components/ui/Fields';
import { EmptyNote, ErrorNote, LoadingNote, Pager } from '@/components/ui/ListTools';
import { ist, money, sentence } from '@/lib/format';

const settlementStatuses = ['pending', 'approved', 'processing', 'settled', 'failed'];
const payoutStatuses = ['requested', 'approved', 'rejected', 'processing', 'processed', 'failed'];
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const istStart = (day: string) => Date.parse(`${day}T00:00:00+05:30`);

const TONES: Record<string, BadgeTone> = {
  pending: 'wait', requested: 'wait', approved: 'info', processing: 'info', settled: 'good', processed: 'good', failed: 'bad', rejected: 'bad',
};
const StatusBadge = ({ status }: { status: string }) => <Badge tone={TONES[status]}>{sentence(status)}</Badge>;

function TransferReference({ value }: { value: string | null }) {
  if (!value) return <>—</>;
  return <span className="break-all">
    {value}{' '}
    {value.startsWith('sbx_xfer_') && <Badge tone="wait">Sandbox transfer</Badge>}
    {value.startsWith('manual:') && <Badge tone="good">Paid manually</Badge>}
  </span>;
}

function RiderEarnings({ riderId }: { riderId: string }) {
  const [page, setPage] = useState(1);
  const balance = useQuery({ queryKey: ['finance', 'balance', riderId], queryFn: () => disbursementsApi.balance(riderId) });
  const earnings = useQuery({ queryKey: ['finance', 'earnings', riderId, page], queryFn: () => disbursementsApi.earnings(riderId, page) });
  const current = balance.data;
  return <>
    <Section title="Rider balance now">
      {balance.isPending && <LoadingNote>Loading balance…</LoadingNote>}
      {balance.isError && <ErrorNote onRetry={() => balance.refetch()}>The balance did not load.</ErrorNote>}
      {current && <Fields fields={[
        ['Available balance', money(current.availableBalance, current.currency)],
        ['Total earned', money(current.totalEarned, current.currency)],
        ['Total withdrawn', money(current.totalWithdrawn, current.currency)],
        ['Reserved for pending payouts', money(current.reservedPending, current.currency)],
      ]} />}
    </Section>
    <Section title="Rider earnings">
      {earnings.isPending && <LoadingNote>Loading earnings…</LoadingNote>}
      {earnings.isError && <ErrorNote onRetry={() => earnings.refetch()}>Earnings did not load.</ErrorNote>}
      {earnings.data && <>
        {earnings.data.items.length === 0 && <p className="pb-3 text-sm text-[#5F6E66]">No earnings on this page.</p>}
        <ul className="divide-y divide-[#E0E9E2]">
          {earnings.data.items.map((item) => <li key={item.id} className="flex flex-wrap justify-between gap-x-3 py-2 text-sm">
            <div>{sentence(item.entryType)}<div className="break-all text-xs text-[#5F6E66]">{ist(item.createdAt)} IST{item.orderId && ` · Order ${item.orderId}`}</div></div>
            <strong>{money(item.amount, item.currency)}</strong>
          </li>)}
        </ul>
        <Pager page={page} totalPages={earnings.data.pagination.totalPages} onPage={setPage} />
      </>}
    </Section>
  </>;
}

/**
 * Approve / reject / pay actions for one payout or settlement.
 * "Record bank payment" is for money already sent by bank transfer/UPI: the bank reference (UTR)
 * is stored as the transfer reference and the ledger is debited.
 */
function DisbursementActions({ kind, record, onDone }: {
  kind: 'payout' | 'settlement';
  record: Payout | Settlement;
  onDone: (updated: Payout | Settlement) => void;
}) {
  const queryClient = useQueryClient();
  const [reference, setReference] = useState('');
  const [ask, setAsk] = useState<'approve' | 'reject' | 'record' | 'provider' | null>(null);
  const [error, setError] = useState('');
  const mutation = useMutation({
    mutationFn: async ({ action, reason }: { action: 'approve' | 'reject' | 'record' | 'provider'; reason?: string }) => {
      if (kind === 'payout') {
        if (action === 'approve') return disbursementsApi.approvePayout(record.id);
        if (action === 'reject') return disbursementsApi.rejectPayout(record.id, (reason ?? '').trim());
        return disbursementsApi.processPayout(record.id, action === 'record' ? reference.trim() : undefined);
      }
      if (action === 'approve') return disbursementsApi.approveSettlement(record.id);
      return disbursementsApi.processSettlement(record.id, action === 'record' ? reference.trim() : undefined);
    },
    onSuccess: (updated) => {
      setError('');
      setAsk(null);
      queryClient.invalidateQueries({ queryKey: ['finance'] });
      if (updated && typeof updated === 'object' && 'id' in updated) onDone({ ...record, ...updated } as Payout | Settlement);
    },
    onError: (err) => setError(apiErrorMessage(err)),
  });
  const run = (action: 'approve' | 'reject' | 'record' | 'provider', reason?: string) => {
    setError('');
    mutation.mutate({ action, reason });
  };
  const open = (next: NonNullable<typeof ask>) => { setError(''); setAsk(next); };
  const close = () => { setError(''); setAsk(null); };
  const amount = money('riderId' in record ? record.amount : record.netPayableAmount, record.currency);
  const payee = ('riderId' in record ? record.riderName : record.restaurantName) || 'this account';
  const needsApproval = kind === 'payout' ? record.status === 'requested' : record.status === 'pending';
  const canPay = record.status === 'approved';
  if (!needsApproval && !canPay) return null;

  return <Section title={needsApproval ? 'Waiting for approval' : 'Ready to pay'}>
    {needsApproval && <div className="flex flex-wrap gap-2">
      <button type="button" className="admin-primary" onClick={() => open('approve')}>Approve</button>
      {kind === 'payout' && <button type="button" className="admin-control admin-danger-outline" onClick={() => open('reject')}>Reject</button>}
    </div>}
    {canPay && <div className="space-y-3">
      <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); open('record'); }}>
        <FormRow label="Bank reference (UTR)" hint="For money you have already sent by bank transfer or UPI.">
          <input className="admin-control w-full" required maxLength={90} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UTR 412345678901" />
        </FormRow>
        <button className="admin-primary" disabled={!reference.trim()}>Record bank payment</button>
      </form>
      <p className="text-sm text-[#5F6E66]">
        Or <button type="button" className="cursor-pointer underline" onClick={() => open('provider')}>send through the payout provider</button>. This only works once a payout provider is connected.
      </p>
    </div>}

    {ask === 'approve' && (
      <ConfirmDialog title={`Approve ${amount}?`} confirmLabel="Approve now" pendingLabel="Approving…" pending={mutation.isPending} error={error} onConfirm={() => run('approve')} onCancel={close}>
        <p>For <strong>{payee}</strong>. No money moves yet: after this you pay and record the payment.</p>
      </ConfirmDialog>
    )}
    {ask === 'reject' && (
      <ReasonDialog title={`Reject ${amount}?`} placeholder="For example: bank details do not match" confirmLabel="Confirm rejection" pendingLabel="Rejecting…" pending={mutation.isPending} error={error} onConfirm={(reason) => run('reject', reason)} onCancel={close}>
        <p>The rider sees this reason.</p>
      </ReasonDialog>
    )}
    {ask === 'record' && (
      <ConfirmDialog title={`Record ${amount} as paid?`} confirmLabel="Yes, it is paid" pending={mutation.isPending} error={error} onConfirm={() => run('record')} onCancel={close}>
        <p>To <strong>{payee}</strong>, bank reference <strong className="break-all">{reference.trim()}</strong>.</p>
        <p>This is written to the ledger. Do it only after the bank transfer is done.</p>
      </ConfirmDialog>
    )}
    {ask === 'provider' && (
      <ConfirmDialog title={`Send ${amount} now?`} confirmLabel="Send money" pendingLabel="Sending…" pending={mutation.isPending} error={error} onConfirm={() => run('provider')} onCancel={close}>
        <p>The payout provider sends real money to <strong>{payee}</strong>.</p>
      </ConfirmDialog>
    )}
  </Section>;
}

function GenerateSettlementForm() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [restaurantId, setRestaurantId] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const restaurants = useQuery({
    queryKey: ['finance', 'settlement-restaurants'],
    queryFn: () => restaurantsApi.listRestaurants({ page: 1, limit: 100, verificationStatus: 'approved' }),
    enabled: open,
  });
  const mutation = useMutation({
    mutationFn: () => disbursementsApi.generateSettlement({
      restaurantId,
      periodStart: new Date(istStart(start)).toISOString(),
      periodEnd: new Date(istStart(end) + 86399999).toISOString(),
    }),
    onSuccess: (settlement) => {
      queryClient.invalidateQueries({ queryKey: ['finance'] });
      setMessage(`Settlement created${settlement?.netPayableAmount ? ` · net payable ${money(settlement.netPayableAmount, settlement.currency || 'INR')}` : ''}. Approve it, pay the restaurant, then record the payment.`);
    },
    onError: (err) => setError(apiErrorMessage(err)),
  });
  const close = () => { setOpen(false); setMessage(''); setError(''); };
  const badDates = Boolean(start && end && start > end);
  return <>
    <button type="button" className="admin-primary" onClick={() => setOpen(true)}>Generate settlement</button>
    {open && <Modal title="Generate settlement" close={close} locked={mutation.isPending}>
      <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); setMessage(''); setError(''); mutation.mutate(); }}>
        <FormRow label="Restaurant">
          <select className="admin-control w-full" required value={restaurantId} onChange={(e) => setRestaurantId(e.target.value)}>
            <option value="">{restaurants.isPending ? 'Loading…' : 'Choose restaurant'}</option>
            {restaurants.data?.data.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </FormRow>
        {restaurants.isError && <ErrorNote onRetry={() => restaurants.refetch()}>Restaurants did not load.</ErrorNote>}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormRow label="Orders from"><input type="date" required className="admin-control w-full" value={start} onChange={(e) => setStart(e.target.value)} /></FormRow>
          <FormRow label="Orders through"><input type="date" required className="admin-control w-full" value={end} onChange={(e) => setEnd(e.target.value)} /></FormRow>
        </div>
        <FormError>{badDates ? 'The start date must be on or before the end date.' : error}</FormError>
        {message && <p role="status" className="rounded-lg border border-[#BBD6C6] bg-[#E6F1EA] px-3 py-2 text-sm text-[#1F4937]">{message}</p>}
        <div className="flex justify-end gap-2 border-t border-[#E0E9E2] pt-4">
          <button type="button" className="admin-control" disabled={mutation.isPending} onClick={close}>{message ? 'Done' : 'Cancel'}</button>
          <button className="admin-primary" disabled={mutation.isPending || !restaurantId || !start || !end || badDates}>{mutation.isPending ? 'Generating…' : 'Generate'}</button>
        </div>
      </form>
    </Modal>}
  </>;
}

function SettlementDetails({ record, close, onChange }: { record: Settlement; close: () => void; onChange: (r: Settlement) => void }) {
  return <RecordDrawer title={record.restaurantName || 'Restaurant settlement'} badges={<StatusBadge status={record.status} />} subtitle={record.settlementReference} close={close}
    toolbar={<Link className="admin-control" to={`/restaurants?record=${record.restaurantId}`}>Open restaurant</Link>}>
    <DisbursementActions kind="settlement" record={record} onDone={(r) => onChange(r as Settlement)} />
    {record.failureReason && <FormError>Failed: {record.failureReason}</FormError>}
    <Section title="Amount">
      <Fields fields={[
        ['Gross amount', money(record.grossOrderAmount, record.currency)], ['Tax recorded', money(record.taxAmount, record.currency)],
        ['Commission', money(record.commissionAmount, record.currency)], ['Refund deductions', money(record.refundDeductions, record.currency)],
        ['Net payable', <strong>{money(record.netPayableAmount, record.currency)}</strong>],
        ['Transfer reference', <TransferReference value={record.providerTransferId} />],
      ]} />
    </Section>
    <Section title="Dates (IST)">
      <Fields fields={[
        ['Period start', ist(record.periodStart)], ['Period end', ist(record.periodEnd)],
        ['Created', ist(record.createdAt)], ['Approved', ist(record.approvedAt)],
        ['Settled', ist(record.settledAt)], ['Last updated', ist(record.updatedAt)],
      ]} />
    </Section>
  </RecordDrawer>;
}

function PayoutDetails({ record, close, onChange }: { record: Payout; close: () => void; onChange: (r: Payout) => void }) {
  return <RecordDrawer title={`Payout · ${money(record.amount, record.currency)}`} badges={<StatusBadge status={record.status} />} subtitle={record.riderName || record.riderId} close={close}
    toolbar={<Link className="admin-control" to={`/riders?record=${record.riderId}`}>Open rider profile</Link>}>
    <DisbursementActions kind="payout" record={record} onDone={(r) => onChange(r as Payout)} />
    {record.failureReason && <FormError>Failed: {record.failureReason}</FormError>}
    <Section title="Payout (IST)">
      <Fields fields={[
        ['Requested', ist(record.requestedAt)], ['Approved', ist(record.approvedAt)],
        ...(record.rejectedAt || record.rejectionReason ? [['Rejected', ist(record.rejectedAt)], ['Rejection reason', record.rejectionReason]] as [string, string | null][] : []),
        ['Processed', ist(record.processedAt)], ['Last updated', ist(record.updatedAt)],
        ['Transfer reference', <TransferReference value={record.providerTransferId} />],
      ]} />
    </Section>
    <RiderEarnings key={record.riderId} riderId={record.riderId} />
  </RecordDrawer>;
}

export function DisbursementsScreen({ mode }: { mode: 'settlements' | 'payouts' }) {
  const [page, setPage] = useState(1);
  const [entity, setEntity] = useState('');
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [selected, setSelected] = useState<Settlement | Payout | null>(null);
  const settlements = mode === 'settlements';
  const invalidEntity = Boolean(entity.trim() && !uuid.test(entity.trim()));
  const invalidDates = Boolean(from && to && from > to);
  const enabled = !invalidEntity && !invalidDates;
  const filters = {
    page, status: status || undefined,
    from: from ? new Date(istStart(from)).toISOString() : undefined,
    to: to ? new Date(istStart(to) + 86399999).toISOString() : undefined,
  };
  const settlementQuery = useQuery({ queryKey: ['finance', 'settlements', filters, entity.trim()],
    queryFn: () => disbursementsApi.settlements({ ...filters, restaurantId: entity.trim() || undefined }), enabled: enabled && settlements });
  const payoutQuery = useQuery({ queryKey: ['finance', 'payouts', filters, entity.trim()],
    queryFn: () => disbursementsApi.payouts({ ...filters, riderId: entity.trim() || undefined }), enabled: enabled && !settlements });
  const query = settlements ? settlementQuery : payoutQuery;
  const change = (setter: (value: string) => void) => (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setter(event.target.value);
    setPage(1);
  };
  const amountHeadings = ['Gross', 'Commission', 'Refunds', 'Net payable', 'Amount'];
  const headings = settlements
    ? ['Restaurant', 'Period (IST)', 'Gross', 'Commission', 'Refunds', 'Net payable', 'Status', '']
    : ['Rider', 'Amount', 'Status', 'Requested (IST)', 'Transfer reference', ''];
  const day = (date: string) => new Date(date).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' });

  return <div className="space-y-3">
    <div className="admin-panel p-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs font-semibold">{settlements ? 'Restaurant ID' : 'Rider ID'}
          <input className="admin-control" value={entity} onChange={change(setEntity)} />
        </label>
        <label className="grid gap-1 text-xs font-semibold">Status
          <select className="admin-control" value={status} onChange={change(setStatus)}>
            <option value="">All statuses</option>
            {(settlements ? settlementStatuses : payoutStatuses).map((value) => <option key={value} value={value}>{sentence(value)}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-semibold">Created from<input type="date" className="admin-control" value={from} onChange={change(setFrom)} /></label>
        <label className="grid gap-1 text-xs font-semibold">Created through<input type="date" className="admin-control" value={to} onChange={change(setTo)} /></label>
        {settlements && <div className="ml-auto"><GenerateSettlementForm /></div>}
      </div>
      <p className="mt-2 text-xs text-[#5F6E66]">Dates are in IST.</p>
    </div>
    {!enabled ? <FormError>{invalidEntity ? 'Enter a valid ID.' : 'The start date must be on or before the end date.'}</FormError>
      : <div className="admin-panel overflow-hidden">
        {query.isPending ? <LoadingNote>Loading {mode}…</LoadingNote>
          : query.isError ? <ErrorNote onRetry={() => query.refetch()}>The {mode} did not load.</ErrorNote>
          : <>
            {query.data.items.length === 0 ? <EmptyNote title={`No ${mode} match these filters`}>Try another status or a wider date range.</EmptyNote>
              : <div className="overflow-x-auto"><table className="w-full text-left">
                <thead><tr>{headings.map((heading) => <th key={heading} scope="col" className={amountHeadings.includes(heading) ? 'num' : undefined}>{heading || <span className="sr-only">Details</span>}</th>)}</tr></thead>
                <tbody>{query.data.items.map((row) => <tr key={row.id}>
                  {'restaurantId' in row ? <>
                    <td className="font-semibold">{row.restaurantName}</td><td className="whitespace-nowrap">{day(row.periodStart)} – {day(row.periodEnd)}</td>
                    <td className="num">{money(row.grossOrderAmount, row.currency)}</td><td className="num">{money(row.commissionAmount, row.currency)}</td>
                    <td className="num">{money(row.refundDeductions, row.currency)}</td><td className="num font-bold">{money(row.netPayableAmount, row.currency)}</td>
                    <td><StatusBadge status={row.status} /></td>
                  </> : <>
                    <td className="font-semibold">{row.riderName || row.riderId}</td><td className="num font-bold">{money(row.amount, row.currency)}</td>
                    <td><StatusBadge status={row.status} /></td><td>{ist(row.requestedAt)}</td>
                    <td><TransferReference value={row.providerTransferId} /></td>
                  </>}
                  <td className="text-right"><button type="button" className="admin-control admin-small whitespace-nowrap" onClick={() => setSelected(row)}>View details</button></td>
                </tr>)}</tbody>
              </table></div>}
            <Pager page={page} totalPages={query.data.pagination.totalPages} onPage={setPage} />
          </>}
      </div>}
    {selected && ('restaurantId' in selected
      ? <SettlementDetails record={selected} close={() => setSelected(null)} onChange={setSelected} />
      : <PayoutDetails record={selected} close={() => setSelected(null)} onChange={setSelected} />)}
  </div>;
}
