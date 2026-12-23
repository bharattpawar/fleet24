import { useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import { promotionsApi, type DiscountType, type Promotion, type PromotionInput } from '@/lib/api/promotions';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { ConfirmDialog, FormActions, FormError, Modal } from '@/components/ui/Dialog';
import { FormRow } from '@/components/ui/Fields';
import { EmptyNote, ErrorNote, LoadingNote } from '@/components/ui/ListTools';
import { describeOffer, promotionStatus, toLocalInput } from './promotionText';

interface FormState {
  id?: string;
  code: string;
  description: string;
  discountType: DiscountType;
  discountValue: string;
  minOrderAmount: string;
  maxDiscountAmount: string;
  usageLimitPerUser: string;
  totalUsageLimit: string;
  validFrom: string;
  validUntil: string;
}

function emptyForm(): FormState {
  const now = new Date();
  return {
    code: '',
    description: '',
    discountType: 'fixed_amount',
    discountValue: '',
    minOrderAmount: '0',
    maxDiscountAmount: '',
    usageLimitPerUser: '1',
    totalUsageLimit: '',
    validFrom: toLocalInput(now),
    validUntil: toLocalInput(new Date(now.getTime() + 30 * 86400000)),
  };
}

function errorMessage(err: unknown, fallback: string) {
  const message = isAxiosError(err) ? err.response?.data?.message : undefined;
  if (Array.isArray(message)) return message.join('. ');
  return typeof message === 'string' ? message : fallback;
}

const STATUS_TONE: Record<ReturnType<typeof promotionStatus>, BadgeTone> = { Live: 'good', Scheduled: 'info', Paused: 'wait', Expired: 'none', 'Used up': 'none' };

const optionalNumber = (value: string) => (value.trim() ? Number(value) : null);

/** Admin page for coupon codes customers enter in the cart. The platform pays for these discounts. */
export function PromotionsScreen() {
  const [items, setItems] = useState<Promotion[]>();
  const [form, setForm] = useState<FormState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [toPause, setToPause] = useState<Promotion | null>(null);
  const [notice, setNotice] = useState('');

  const load = () =>
    promotionsApi.list().then((list) => { setItems(list); setLoadError(''); }).catch((err) => setLoadError(errorMessage(err, 'Coupons did not load.')));

  useEffect(() => {
    void load();
  }, []);

  function openForm(p?: Promotion) {
    setError('');
    setNotice('');
    setForm(p ? {
      id: p.id,
      code: p.code,
      description: p.description ?? '',
      discountType: p.discountType,
      discountValue: String(Number(p.discountValue)),
      minOrderAmount: String(Number(p.minOrderAmount)),
      maxDiscountAmount: p.maxDiscountAmount ? String(Number(p.maxDiscountAmount)) : '',
      usageLimitPerUser: String(p.usageLimitPerUser),
      totalUsageLimit: p.totalUsageLimit != null ? String(p.totalUsageLimit) : '',
      validFrom: toLocalInput(new Date(p.validFrom)),
      validUntil: toLocalInput(new Date(p.validUntil)),
    } : emptyForm());
  }

  function validate(f: FormState): string {
    if (!f.id && !/^[A-Za-z0-9_-]{3,30}$/.test(f.code.trim())) return 'Code must be 3-30 letters, numbers, - or _.';
    const value = Number(f.discountValue);
    if (!(value > 0)) return 'Enter the discount amount.';
    if (f.discountType === 'percentage' && value > 100) return 'A percentage cannot be more than 100.';
    if (!(Number(f.minOrderAmount) >= 0)) return 'Minimum order must be 0 or more.';
    if (f.maxDiscountAmount.trim() && !(Number(f.maxDiscountAmount) > 0)) return 'Maximum discount must be more than 0.';
    if (!Number.isInteger(Number(f.usageLimitPerUser)) || Number(f.usageLimitPerUser) < 1) return 'Uses per customer must be 1 or more.';
    if (f.totalUsageLimit.trim() && (!Number.isInteger(Number(f.totalUsageLimit)) || Number(f.totalUsageLimit) < 1)) {
      return 'Total uses must be a whole number, or empty for no limit.';
    }
    if (!f.validFrom || !f.validUntil || new Date(f.validUntil) <= new Date(f.validFrom)) return 'Valid until must be after valid from.';
    return '';
  }

  async function save() {
    if (!form) return;
    const problem = validate(form);
    if (problem) {
      setError(problem);
      return;
    }
    const input: PromotionInput = {
      description: form.description.trim(),
      discountType: form.discountType,
      discountValue: Number(form.discountValue),
      minOrderAmount: Number(form.minOrderAmount || 0),
      maxDiscountAmount: form.discountType === 'percentage' ? optionalNumber(form.maxDiscountAmount) : null,
      usageLimitPerUser: Number(form.usageLimitPerUser),
      totalUsageLimit: optionalNumber(form.totalUsageLimit),
      validFrom: new Date(form.validFrom).toISOString(),
      validUntil: new Date(form.validUntil).toISOString(),
    };
    setBusy(true);
    setError('');
    try {
      if (form.id) await promotionsApi.update(form.id, input);
      else await promotionsApi.create({ ...input, code: form.code.trim() });
      setNotice(form.id ? `Updated ${form.code}.` : `Added ${form.code.trim().toUpperCase()}. Customers can use it now.`);
      setForm(null);
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not save the coupon.'));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(p: Promotion) {
    setBusy(true);
    setError('');
    try {
      await promotionsApi.update(p.id, { isActive: !p.isActive });
      setNotice(`${p.code} is now ${p.isActive ? 'paused' : 'on'}.`);
      setToPause(null);
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not change the coupon.'));
    } finally {
      setBusy(false);
    }
  }

  const field = (label: string, key: keyof FormState, props: Record<string, unknown> = {}) => form && (
    <FormRow label={label}><input className="admin-control w-full" value={form[key] ?? ''} onChange={(e) => setForm({ ...form, [key]: e.target.value })} {...props} /></FormRow>
  );
  const date = (value: string) => new Date(value).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' });
  const closeForm = () => { setForm(null); setError(''); };

  return (
    <div className="space-y-3">
      <h2 className="sr-only">Coupons</h2>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-[#5F6E66]">
          Codes customers enter in the cart. Fleet24 pays these discounts; restaurants are settled on the full food amount.
          Restaurants set their own dish discounts in the restaurant app.
        </p>
        <button type="button" className="admin-primary" onClick={() => openForm()} disabled={busy}>Add coupon</button>
      </div>

      {!form && !toPause && <FormError>{error}</FormError>}
      {notice && <p role="status" className="rounded-lg border border-[#BBD6C6] bg-[#E6F1EA] px-3 py-2 text-sm text-[#1F4937]">{notice}</p>}

      <section className="admin-panel overflow-hidden">
        {loadError && !items ? <ErrorNote onRetry={() => void load()}>{loadError}</ErrorNote>
          : !items ? <LoadingNote>Loading coupons…</LoadingNote>
            : items.length === 0 ? <EmptyNote title="No coupons yet">Add one to give customers a discount.</EmptyNote>
              : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr><th>Code</th><th>Offer</th><th>Valid (IST)</th><th className="num">Used</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr>
                    </thead>
                    <tbody>
                      {items.map((p) => (
                        <tr key={p.id}>
                          <td className="font-semibold">{p.code}{p.description && <div className="text-xs font-normal text-[#5F6E66]">{p.description}</div>}</td>
                          <td>{describeOffer(p)}</td>
                          <td className="whitespace-nowrap">{date(p.validFrom)} – {date(p.validUntil)}</td>
                          <td className="num">{p.timesUsed}{p.totalUsageLimit != null ? ` / ${p.totalUsageLimit}` : ''}</td>
                          <td><Badge tone={STATUS_TONE[promotionStatus(p)]}>{promotionStatus(p)}</Badge></td>
                          <td>
                            <div className="flex justify-end gap-2">
                              <button type="button" className="admin-control admin-small" onClick={() => openForm(p)} disabled={busy} aria-label={`Edit ${p.code}`}>Edit</button>
                              <button type="button" className="admin-control admin-small" onClick={() => { setError(''); setNotice(''); if (p.isActive) setToPause(p); else void toggle(p); }} disabled={busy} aria-label={`${p.isActive ? 'Pause' : 'Resume'} ${p.code}`}>
                                {p.isActive ? 'Pause' : 'Resume'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
      </section>

      {toPause && (
        <ConfirmDialog title={`Pause ${toPause.code}?`} confirmLabel="Pause coupon" pending={busy} error={error} onConfirm={() => void toggle(toPause)} onCancel={() => { setToPause(null); setError(''); }}>
          <p>Customers cannot use this code until you resume it.</p>
        </ConfirmDialog>
      )}

      {form && (
        <Modal title={form.id ? `Edit ${form.code}` : 'New coupon'} close={closeForm} wide locked={busy}>
          <form className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
            <div className="grid gap-4 sm:grid-cols-3">
              {!form.id && field('Code', 'code', { placeholder: 'WELCOME50', autoCapitalize: 'characters' })}
              <div className={form.id ? 'sm:col-span-3' : 'sm:col-span-2'}>{field('Description shown to customers', 'description', { placeholder: '₹50 off your first order' })}</div>
              <FormRow label="Discount type">
                <select className="admin-control w-full" value={form.discountType} onChange={(e) => setForm({ ...form, discountType: e.target.value as DiscountType })}>
                  <option value="fixed_amount">Flat ₹ off</option>
                  <option value="percentage">% off</option>
                </select>
              </FormRow>
              {field(form.discountType === 'percentage' ? 'Discount (%)' : 'Discount (₹)', 'discountValue', { inputMode: 'decimal' })}
              {form.discountType === 'percentage' && field('Maximum discount (₹, empty = no cap)', 'maxDiscountAmount', { inputMode: 'decimal' })}
              {field('Minimum food total (₹)', 'minOrderAmount', { inputMode: 'decimal' })}
              {field('Uses per customer', 'usageLimitPerUser', { inputMode: 'numeric' })}
              {field('Total uses (empty = no limit)', 'totalUsageLimit', { inputMode: 'numeric' })}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {field('Valid from', 'validFrom', { type: 'datetime-local' })}
              {field('Valid until', 'validUntil', { type: 'datetime-local' })}
            </div>
            <FormError>{error}</FormError>
            <FormActions label={form.id ? 'Save changes' : 'Add coupon'} pending={busy} onCancel={closeForm} />
          </form>
        </Modal>
      )}
    </div>
  );
}
