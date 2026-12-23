import type { RestaurantSelfApplication } from '@/types/restaurants';
import { Fields, Section } from '@/components/ui/Fields';
import { fssaiExpiryNote } from '../fssaiExpiry';

/**
 * What the restaurant submitted when it registered from the app. Admin checks these numbers
 * (FSSAI on foscos.fssai.gov.in, PAN/GSTIN, the bank details against a cancelled cheque) before approving.
 */
export function ApplicationDetailsCard({ application }: { application: RestaurantSelfApplication }) {
  const expiry = fssaiExpiryNote(application.fssaiExpiry);
  const submitted = new Date(application.submittedAt);

  return (
    <Section title="Registration details to check" aside={!Number.isNaN(submitted.getTime()) && <span className="text-xs text-[#5F6E66]">Submitted {submitted.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</span>}>
      <Fields fields={[
        ['Owner', application.ownerName],
        ['Outlet phone', application.contactPhone],
        ['Owner email', application.ownerEmail || 'Not given'],
        ['Cuisines', application.cuisines.join(', ') || 'Not given'],
        ['FSSAI licence', application.fssaiNumber],
        ['FSSAI valid until', (
          <span className={expiry === 'expired' ? 'font-semibold text-[#8A2318]' : expiry === 'soon' ? 'font-semibold text-[#6E4703]' : undefined}>
            {application.fssaiExpiry ? application.fssaiExpiry.slice(0, 10) : 'Not given'}
            {expiry === 'expired' ? ' (expired)' : expiry === 'soon' ? ' (expires within 30 days)' : ''}
          </span>
        )],
        ['PAN', application.panNumber],
        ['GSTIN', application.gstin || 'Not registered'],
        ['Bank account holder', application.bankAccountHolder],
        ['Bank account number', application.bankAccountNumber],
        ['IFSC', application.bankIfsc],
      ]} />
    </Section>
  );
}
