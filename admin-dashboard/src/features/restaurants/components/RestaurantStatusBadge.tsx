import { Badge, type BadgeTone } from '@/components/ui/Badge';

const LOOKS: Record<string, [label: string, tone: BadgeTone]> = {
  pending: ['Pending review', 'wait'],
  approved: ['Approved', 'good'],
  verified: ['Verified', 'good'],
  suspended: ['Suspended', 'bad'],
  rejected: ['Rejected', 'bad'],
};

/** Status of a restaurant or of one of its documents. */
export function RestaurantStatusBadge({ status }: { status: string }) {
  const [label, tone] = LOOKS[status] ?? LOOKS.pending;
  return <Badge tone={tone}>{label}</Badge>;
}
