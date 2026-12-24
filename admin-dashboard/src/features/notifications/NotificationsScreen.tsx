import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  notificationsApi, type Audience, type NotificationInput, type NotificationKind, type NotificationLink, type SentNotification,
} from '@/lib/api/notifications';
import { apiErrorMessage } from '@/lib/api/disbursements';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { ConfirmDialog, FormActions, FormError, Modal } from '@/components/ui/Dialog';
import { FormRow } from '@/components/ui/Fields';
import { EmptyNote, ErrorNote, LoadingNote, Pager } from '@/components/ui/ListTools';
import { ist } from '@/lib/format';

const TITLE_MAX = 65;
const BODY_MAX = 240;

const AUDIENCE_LABEL: Record<Audience, string> = { customers: 'Customers', riders: 'Riders', restaurants: 'Restaurants' };
const LINK_LABEL: Record<NotificationLink, string> = { home: 'Home', grocery: 'Grocery', orders: 'Orders', outlet: 'One restaurant or shop' };
const STATUS: Record<SentNotification['status'], { label: string; tone: BadgeTone }> = {
  sending: { label: 'Sending', tone: 'info' },
  sent: { label: 'Sent', tone: 'good' },
  failed: { label: 'Failed', tone: 'bad' },
  stopped: { label: 'Stopped midway', tone: 'wait' },
};

type FormState = Omit<NotificationInput, 'phone' | 'outletId'> & { onePerson: boolean; phone: string; outletId: string };

const emptyForm = (): FormState => ({
  id: crypto.randomUUID(), audience: 'customers', kind: 'offer', onePerson: false, phone: '', title: '', body: '', link: 'home', outletId: '',
});

function validate(form: FormState): string {
  if (form.onePerson && form.phone.replace(/\D/g, '').length < 10) return 'Enter the person’s 10-digit phone number.';
  if (!form.title.trim()) return 'Write a title.';
  if (!form.body.trim()) return 'Write a message.';
  if (form.audience === 'customers' && form.link === 'outlet' && !form.outletId) return 'Choose the restaurant to open.';
  return '';
}

/** Riders and restaurants only get updates, and their app simply opens. */
function toInput(form: FormState): NotificationInput {
  const forCustomers = form.audience === 'customers';
  const link = forCustomers ? form.link : 'home';
  return {
    id: form.id,
    audience: form.audience,
    kind: forCustomers ? form.kind : 'update',
    title: form.title.trim(),
    body: form.body.trim(),
    link,
    ...(form.onePerson ? { phone: form.phone.trim() } : {}),
    ...(link === 'outlet' ? { outletId: form.outletId } : {}),
  };
}

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;

/** Admin page to write a message and send it to phones, with everything sent before. */
export function NotificationsScreen() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<FormState | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const history = useQuery({
    queryKey: ['admin', 'notifications', page],
    queryFn: () => notificationsApi.history(page),
    refetchInterval: (query) => (query.state.data?.items.some((item) => item.status === 'sending') ? 3000 : false),
  });
  const outlets = useQuery({ queryKey: ['admin', 'notification-outlets'], queryFn: notificationsApi.outlets, enabled: form?.link === 'outlet' });
  /** Counts who would get the message; the confirmation shows the numbers. */
  const review = useMutation({
    mutationFn: ({ audience, kind, phone }: NotificationInput) => notificationsApi.audience({ audience, kind, phone }),
    onError: (err) => setError(apiErrorMessage(err)),
  });
  const send = useMutation({
    mutationFn: notificationsApi.send,
    onSuccess: ({ devices }) => {
      setNotice(`Sending to ${count(devices, 'phone')}. The list below shows the progress.`);
      closeForm();
      setPage(1);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });

  function openForm() {
    setNotice('');
    setForm(emptyForm());
  }
  function closeForm() {
    setForm(null);
    setError('');
    review.reset();
    send.reset();
  }
  function submit() {
    if (!form) return;
    const problem = validate(form);
    setError(problem);
    if (!problem) review.mutate(toInput(form));
  }

  const set = (change: Partial<FormState>) => setForm((current) => current && { ...current, ...change });
  const reach = review.data;
  const isOffer = form?.audience === 'customers' && form.kind === 'offer';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-[#5F6E66]">
          Write a message to customers, riders or restaurants. It reaches phones that are signed in and allow notifications.
          Order updates are sent by themselves.
        </p>
        <button type="button" className="admin-primary" onClick={openForm}>New notification</button>
      </div>

      {notice && <p role="status" className="rounded-lg border border-[#BBD6C6] bg-[#E6F1EA] px-3 py-2 text-sm text-[#1F4937]">{notice}</p>}

      <section className="admin-panel overflow-hidden">
        {history.isPending ? <LoadingNote>Loading notifications…</LoadingNote>
          : history.isError ? <ErrorNote onRetry={() => history.refetch()}>Notifications did not load.</ErrorNote>
            : history.data.items.length === 0 ? <EmptyNote title="Nothing sent yet">Messages you send are listed here.</EmptyNote>
              : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left">
                      <thead><tr><th>Sent (IST)</th><th>Message</th><th>To</th><th>Opens</th><th className="num">Phones</th><th>Status</th></tr></thead>
                      <tbody>
                        {history.data.items.map((item) => (
                          <tr key={item.id} className="align-top">
                            <td className="whitespace-nowrap">{ist(item.createdAt)}<div className="text-xs text-[#5F6E66]">{item.sentBy ?? 'Unknown admin'}</div></td>
                            <td className="max-w-[360px] font-semibold break-words">{item.title}<div className="text-xs font-normal text-[#5F6E66]">{item.body}</div></td>
                            <td>{item.toOnePerson ? item.targetName ?? 'Deleted account' : `All ${AUDIENCE_LABEL[item.audience].toLowerCase()}`}
                              <div className="text-xs text-[#5F6E66]">{item.toOnePerson ? `${AUDIENCE_LABEL[item.audience].slice(0, -1)} app · ` : ''}{item.kind === 'offer' ? 'Offer' : 'Update'}</div>
                            </td>
                            <td>{item.audience !== 'customers' ? 'App' : item.link === 'outlet' ? item.outletName ?? 'Home' : LINK_LABEL[item.link]}</td>
                            <td className="num">{item.sent} / {item.devices}</td>
                            <td><Badge tone={STATUS[item.status].tone}>{STATUS[item.status].label}</Badge></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Pager page={page} totalPages={history.data.pagination.totalPages} count={`${history.data.pagination.total} sent`} onPage={setPage} />
                </>
              )}
      </section>

      {form && !reach && (
        <Modal title="New notification" close={closeForm} wide locked={review.isPending}>
          <form className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormRow label="Send to">
                <select className="admin-control w-full" value={form.audience} onChange={(e) => set({ audience: e.target.value as Audience })}>
                  {Object.entries(AUDIENCE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </FormRow>
              <FormRow label="Who">
                <select className="admin-control w-full" value={form.onePerson ? 'one' : 'all'} onChange={(e) => set({ onePerson: e.target.value === 'one' })}>
                  <option value="all">All of them</option>
                  <option value="one">One person</option>
                </select>
              </FormRow>
              {form.onePerson && (
                <FormRow label="Phone number"><input className="admin-control w-full" inputMode="tel" placeholder="98765 43210" value={form.phone} onChange={(e) => set({ phone: e.target.value })} /></FormRow>
              )}
              {form.audience === 'customers' && (
                <>
                  <FormRow label="Type" hint={isOffer ? 'Skips customers who switched offers off.' : 'Goes to every customer. Use it only for news about the service.'}>
                    <select className="admin-control w-full" value={form.kind} onChange={(e) => set({ kind: e.target.value as NotificationKind })}>
                      <option value="offer">Offer or news</option>
                      <option value="update">Important update</option>
                    </select>
                  </FormRow>
                  <FormRow label="Opens">
                    <select className="admin-control w-full" value={form.link} onChange={(e) => set({ link: e.target.value as NotificationLink })}>
                      {Object.entries(LINK_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </FormRow>
                  {form.link === 'outlet' && (
                    <FormRow label="Restaurant or shop" hint={outlets.isError ? 'The list did not load. Close this and try again.' : undefined}>
                      <select className="admin-control w-full" value={form.outletId} disabled={!outlets.data} onChange={(e) => set({ outletId: e.target.value })}>
                        <option value="">{outlets.isLoading ? 'Loading…' : 'Choose one'}</option>
                        {outlets.data?.map((o) => <option key={o.id} value={o.id}>{o.restaurantName} – {o.name}</option>)}
                      </select>
                    </FormRow>
                  )}
                </>
              )}
            </div>
            <FormRow label="Title" hint={`${form.title.length} of ${TITLE_MAX} letters`}>
              <input className="admin-control w-full" maxLength={TITLE_MAX} placeholder="Free delivery this evening" value={form.title} onChange={(e) => set({ title: e.target.value })} />
            </FormRow>
            <FormRow label="Message" hint={`${form.body.length} of ${BODY_MAX} letters`}>
              <textarea className="admin-control w-full" rows={3} maxLength={BODY_MAX} placeholder="Order between 6 and 9 pm and pay no delivery fee." value={form.body} onChange={(e) => set({ body: e.target.value })} />
            </FormRow>
            <PhonePreview audience={form.audience} title={form.title} body={form.body} />
            <FormError>{error}</FormError>
            <FormActions label="Review" pendingLabel="Counting…" pending={review.isPending} onCancel={closeForm} />
          </form>
        </Modal>
      )}

      {form && reach && (
        <ConfirmDialog
          title={reach.devices === 0 ? 'Nobody can get this message' : `Send to ${reach.personName ?? count(reach.people, 'person', 'people')}?`}
          confirmLabel="Send now" pendingLabel="Sending…" cancelLabel="Back"
          pending={send.isPending} disabled={reach.devices === 0} error={send.error && apiErrorMessage(send.error)}
          onConfirm={() => send.mutate(toInput(form))} onCancel={() => { review.reset(); send.reset(); }}
        >
          {reach.devices === 0
            ? <p>{reach.personName ? `${reach.personName} has` : 'They have'} no phone signed in to the {AUDIENCE_LABEL[form.audience].slice(0, -1).toLowerCase()} app with notifications allowed{isOffer ? ', or switched offers off' : ''}.</p>
            : <p>It goes to {count(reach.devices, 'phone')} straight away. A sent message cannot be taken back.</p>}
          <PhonePreview audience={form.audience} title={form.title} body={form.body} />
        </ConfirmDialog>
      )}
    </div>
  );
}

const APP_NAME: Record<Audience, string> = { customers: 'Fleet24', riders: 'Fleet24 Rider', restaurants: 'Fleet24 Restaurant' };

/** About how the message looks in the phone's notification list. */
function PhonePreview({ audience, title, body }: { audience: Audience; title: string; body: string }) {
  return (
    <div role="group" aria-label="Preview" className="rounded-xl bg-[#E6F1EA] p-4">
      <div className="mx-auto max-w-sm rounded-xl bg-white p-3 text-sm shadow-sm">
        <p className="text-xs text-[#5F6E66]">{APP_NAME[audience]} · now</p>
        <p className="mt-0.5 font-bold break-words">{title.trim() || 'Title'}</p>
        <p className="break-words text-[#5F6E66]">{body.trim() || 'Message'}</p>
      </div>
    </div>
  );
}
