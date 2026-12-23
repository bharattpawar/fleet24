import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiErrorMessage } from '@/lib/api/disbursements';
import { Link, useSearchParams } from 'react-router-dom';
import { directoryApi, type LedgerEntry, type CustomerFilters } from '@/lib/api/directory';
import { OrderDetailDrawer } from '@/features/orders/components/OrderDetailDrawer';
import { Badge } from '@/components/ui/Badge';
import { ConfirmDialog, FormError, ReasonDialog, RecordDrawer } from '@/components/ui/Dialog';
import { Fields, Section } from '@/components/ui/Fields';
import { EmptyNote, ErrorNote, LoadingNote, Pager } from '@/components/ui/ListTools';
import { ist, money, sentence } from '@/lib/format';

const entryTypes = ['order_payment', 'rider_delivery_earning', 'rider_incentive', 'rider_payout', 'rider_payout_reversal',
  'restaurant_order_credit', 'restaurant_commission_debit', 'restaurant_settlement', 'restaurant_settlement_reversal',
  'customer_refund_debit', 'manual_adjustment'];
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const istStart = (date: string) => new Date(`${date}T00:00:00+05:30`);
const AMOUNTS = ['Orders', 'Delivered order total', 'Amount'];
const AccountBadge = ({ status }: { status: string }) => <Badge tone={status === 'blocked' ? 'bad' : 'good'}>{sentence(status)}</Badge>;
/** The start of a long ID; the full one shows on hover and in the details. */
const ShortId = ({ id }: { id: string }) => <span title={id}>{id.length > 12 ? `${id.slice(0, 8)}…` : id}</span>;

function DirectoryTable({ headings, children }: { headings: string[]; children: ReactNode }) {
  return <div className="overflow-x-auto"><table className="w-full text-left">
    <thead><tr>{headings.map((heading) =>
      <th key={heading} scope="col" className={AMOUNTS.includes(heading) ? 'num' : undefined}>{heading || <span className="sr-only">Details</span>}</th>)}</tr></thead>
    <tbody>{children}</tbody>
  </table></div>;
}

function CustomerDrawer({ id, close }: { id: string; close: () => void }) {
  const query = useQuery({ queryKey: ['admin', 'customer', id], queryFn: () => directoryApi.customer(id) });
  const detail = query.data;
  const blocked = detail?.customer.accountStatus === 'blocked';
  return <RecordDrawer title={detail?.customer.fullName || 'Customer profile'} badges={detail && <AccountBadge status={detail.customer.accountStatus} />} subtitle={detail?.customer.phone} close={close}
    toolbar={detail && <div className="flex flex-wrap gap-2">
      <Link className="admin-primary" to={`/orders?customerId=${id}`}>View all orders</Link>
      <CustomerAccessControl id={id} name={detail.customer.fullName || 'this customer'} blocked={blocked} />
    </div>}>
    {query.isPending && <LoadingNote>Loading profile…</LoadingNote>}
    {query.isError && <ErrorNote onRetry={() => query.refetch()}>This profile did not load.</ErrorNote>}
    {detail && <>
      {blocked && <Section title="Why the account is blocked">
        <Fields fields={[['Reason', detail.customer.blockedReason], ['Blocked at (IST)', ist(detail.customer.blockedAt)]]} />
      </Section>}
      <Section title="Contact">
        <Fields fields={[['Name', detail.customer.fullName], ['Phone', detail.customer.phone], ['Email', detail.customer.email], ['Registered (IST)', ist(detail.customer.createdAt)]]} />
      </Section>
      <Section title="Orders">
        <Fields fields={[
          ['Orders', detail.orderSummary.totalOrders], ['Delivered', detail.orderSummary.completedOrders], ['Cancelled', detail.orderSummary.cancelledOrders],
          ['Delivered order total', money(detail.orderSummary.totalSpentAmount, 'INR')],
        ]} />
      </Section>
    </>}
  </RecordDrawer>;
}

/** Block (with a reason) or unblock a customer account. Both ask first. */
function CustomerAccessControl({ id, name, blocked }: { id: string; name: string; blocked: boolean }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const mutation = useMutation({
    mutationFn: (reason: string) => (blocked ? directoryApi.unblockCustomer(id) : directoryApi.blockCustomer(id, reason.trim())),
    onSuccess: () => {
      setError('');
      setOpen(false);
      queryClient.invalidateQueries({ queryKey: ['admin', 'customer', id] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'customers'] });
    },
    onError: (err) => setError(apiErrorMessage(err)),
  });
  const close = () => { setOpen(false); setError(''); };
  return <>
    <button type="button" className={blocked ? 'admin-control' : 'admin-control admin-danger-outline'} onClick={() => setOpen(true)}>{blocked ? 'Unblock customer' : 'Block customer'}</button>
    {open && (blocked
      ? <ConfirmDialog title={`Unblock ${name}?`} confirmLabel="Unblock" pending={mutation.isPending} error={error} onConfirm={() => mutation.mutate('')} onCancel={close}>
        <p>The customer can sign in and order again.</p>
      </ConfirmDialog>
      : <ReasonDialog title={`Block ${name}?`} placeholder="For example: repeated false refund claims" confirmLabel="Block" pendingLabel="Blocking…" pending={mutation.isPending} error={error} onConfirm={(reason) => mutation.mutate(reason)} onCancel={close}>
        <p>The customer will be signed out within 15 minutes and cannot place orders. The reason is kept on record.</p>
      </ReasonDialog>)}
  </>;
}

export function DirectoryRecordsScreen({ mode }: { mode: 'customers' | 'ledger' }) {
  const customers = mode === 'customers';
  const [params, setParams] = useSearchParams();
  const scopedOrder = params.get('orderId') ?? '';
  return <DirectoryList key={scopedOrder} customers={customers} scopedOrder={scopedOrder} params={params} setParams={setParams} />;
}

function DirectoryList({ customers, scopedOrder, params, setParams }: {
  customers: boolean; scopedOrder: string; params: URLSearchParams; setParams: ReturnType<typeof useSearchParams>[1];
}) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('created_at:desc');
  const [entityType, setEntityType] = useState('');
  const [entityId, setEntityId] = useState('');
  const [entryType, setEntryType] = useState('');
  const [orderId, setOrderId] = useState(scopedOrder);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const invalidDates = Boolean(from && to && from > to);
  const invalidOrder = !customers && Boolean(orderId.trim() && !uuid.test(orderId.trim()));
  const dates = {
    from: from ? istStart(from).toISOString() : undefined,
    to: to ? new Date(istStart(to).getTime() + 86400000 - (customers ? 0 : 1)).toISOString() : undefined,
  };
  const customerFilters: CustomerFilters = {
    page, ...dates, search: search.trim() || undefined, status: (status || undefined) as CustomerFilters['status'],
    sortBy: sort.startsWith('order_count') ? 'order_count' : 'created_at',
    sortOrder: sort.endsWith(':asc') ? 'asc' : 'desc',
  };
  const ledgerFilters = { page, ...dates, orderId: orderId.trim() || undefined,
    entityType: entityType || undefined, entityId: entityId.trim() || undefined, entryType: entryType || undefined };
  const customerQuery = useQuery({ queryKey: ['admin', 'customers', customerFilters], queryFn: () => directoryApi.customers(customerFilters), enabled: customers && !invalidDates });
  const ledgerQuery = useQuery({ queryKey: ['admin', 'ledger', ledgerFilters], queryFn: () => directoryApi.ledger(ledgerFilters), enabled: !customers && !invalidDates && !invalidOrder });
  const query = customers ? customerQuery : ledgerQuery;
  const pagination = customers ? customerQuery.data : ledgerQuery.data?.pagination;
  const selected = params.get('record');
  const orderDrawer = params.get('order');
  const entry = ledgerQuery.data?.items.find((row) => row.id === selected);

  function changeParam(key: string, value?: string) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    });
  }
  const change = (setter: (value: string) => void) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setter(event.target.value);
    setPage(1);
  };
  const input = (name: string, value: string, setter: (value: string) => void, type = 'text') =>
    <label className="grid gap-1 text-xs font-semibold">{name}<input className="admin-control" type={type} value={value} onChange={change(setter)} /></label>;
  const select = (name: string, value: string, setter: (value: string) => void, options: [string, string][]) =>
    <label className="grid gap-1 text-xs font-semibold">{name}<select className="admin-control" value={value} onChange={change(setter)}>
      {options.map(([key, title]) => <option key={key} value={key}>{title}</option>)}
    </select></label>;

  return <div className="space-y-3">
    <div className="admin-panel p-3">
      <div className="flex flex-wrap items-end gap-3">
        {customers ? <>
          {input('Search name, phone or email', search, setSearch)}
          {select('Account status', status, setStatus, [['', 'All statuses'], ['active', 'Active'], ['blocked', 'Blocked']])}
          {select('Sort', sort, setSort, [['created_at:desc', 'Newest registered'], ['created_at:asc', 'Oldest registered'], ['order_count:desc', 'Most orders'], ['order_count:asc', 'Fewest orders']])}
        </> : <>
          {select('Entity type', entityType, setEntityType, [['', 'All entities'], ...['rider', 'restaurant', 'platform', 'customer'].map((value): [string, string] => [value, sentence(value)])])}
          {input('Entity ID', entityId, setEntityId)}
          {input('Order ID', orderId, setOrderId)}
          {select('Entry type', entryType, setEntryType, [['', 'All entries'], ...entryTypes.map((value): [string, string] => [value, sentence(value)])])}
        </>}
        {input('From', from, setFrom, 'date')}{input('Through', to, setTo, 'date')}
      </div>
      <p className="mt-2 text-xs text-[#5F6E66]">{customers ? 'Dates are the registration date in IST.' : 'Dates are when the entry was made, in IST.'}</p>
    </div>
    {invalidDates || invalidOrder ? <FormError>{invalidOrder ? 'Enter a full order ID.' : 'The start date must be on or before the end date.'}</FormError>
      : <div className="admin-panel overflow-hidden">
        {query.isPending ? <LoadingNote>{customers ? 'Loading customers…' : 'Loading ledger…'}</LoadingNote>
          : query.isError ? <ErrorNote onRetry={() => query.refetch()}>{customers ? 'Customers did not load.' : 'The ledger did not load.'}</ErrorNote>
          : <>
            {!pagination?.total || (customers ? !customerQuery.data?.data.length : !ledgerQuery.data?.items.length) ? (
              <EmptyNote title={customers ? 'No customers match these filters' : orderId ? 'No ledger entries match this order and the filters' : 'No ledger entries match these filters'}>Clear a filter or use a wider date range.</EmptyNote>
            ) : customers ? (
              <DirectoryTable headings={['Customer', 'Contact', 'Status', 'Registered (IST)', 'Orders', 'Delivered order total', '']}>
                {customerQuery.data?.data.map((row) => <tr key={row.id}>
                  <td className="font-semibold">{row.fullName || 'Name not given'}</td><td>{row.phone || '—'}<div className="text-xs text-[#5F6E66]">{row.email}</div></td>
                  <td><AccountBadge status={row.accountStatus} /></td><td>{ist(row.createdAt)}</td>
                  <td className="num">{row.totalOrders}</td><td className="num">{money(row.totalSpentAmount, 'INR')}</td>
                  <td className="text-right"><button type="button" className="admin-control admin-small whitespace-nowrap" onClick={() => changeParam('record', row.id)}>View profile</button></td>
                </tr>)}
              </DirectoryTable>
            ) : (
              <DirectoryTable headings={['Created (IST)', 'Entry type', 'Entity', 'Order', 'Direction', 'Amount', 'Reference', '']}>
                {ledgerQuery.data?.items.map((row) => <tr key={row.id}>
                  <td>{ist(row.createdAt)}</td><td>{sentence(row.entryType)}</td><td>{sentence(row.entityType)}<div className="text-xs text-[#5F6E66]"><ShortId id={row.entityId} /></div></td>
                  <td>{row.orderId ? <button type="button" className="cursor-pointer text-[#24533F] underline" onClick={() => changeParam('order', row.orderId!)}><ShortId id={row.orderId} /></button> : '—'}</td>
                  <td><Badge tone={row.direction === 'credit' ? 'good' : 'none'}>{sentence(row.direction)}</Badge></td><td className="num font-semibold">{money(row.amount, row.currency)}</td>
                  <td className="max-w-48 truncate" title={row.transactionReference || row.sourceReference || undefined}>{row.transactionReference || row.sourceReference || '—'}</td>
                  <td className="text-right"><button type="button" className="admin-control admin-small whitespace-nowrap" onClick={() => changeParam('record', row.id)}>View entry</button></td>
                </tr>)}
              </DirectoryTable>
            )}
            <Pager page={page} totalPages={pagination?.totalPages ?? 1} count={`${pagination?.total ?? 0} records`} onPage={setPage} />
          </>}
      </div>}
    {orderDrawer ? <OrderDetailDrawer orderId={orderDrawer} readOnly onClose={() => changeParam('order')} />
      : customers && selected ? <CustomerDrawer key={selected} id={selected} close={() => changeParam('record')} />
      : entry && <LedgerDrawer entry={entry} close={() => changeParam('record')} openOrder={(id) => changeParam('order', id)} />}
  </div>;
}

function LedgerDrawer({ entry, close, openOrder }: { entry: LedgerEntry; close: () => void; openOrder: (id: string) => void }) {
  return <RecordDrawer title="Ledger entry" close={close}>
    <Fields fields={[
      ['Entry ID', entry.id], ['Created (IST)', ist(entry.createdAt)], ['Entry type', sentence(entry.entryType)],
      ['Entity', `${sentence(entry.entityType)} · ${entry.entityId}`], ['Direction', sentence(entry.direction)], ['Amount', money(entry.amount, entry.currency)],
      ['Transaction reference', entry.transactionReference], ['Source reference', entry.sourceReference],
    ]} />
    <div className="flex flex-wrap gap-3">
      {entry.orderId && <button className="admin-control" onClick={() => openOrder(entry.orderId!)}>Open order</button>}
      {entry.paymentId && <Link className="admin-control" to={`/finance/payments?record=${entry.paymentId}`}>Open payment</Link>}
      {entry.refundId && <Link className="admin-control" to={`/finance/refunds?record=${entry.refundId}`}>Open refund</Link>}
    </div>
  </RecordDrawer>;
}
