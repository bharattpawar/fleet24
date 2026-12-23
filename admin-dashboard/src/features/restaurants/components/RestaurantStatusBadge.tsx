import { Badge, type BadgeTone } from '@/components/ui/Badge';

const LOOKS: Record<string, [label: string, tone: BadgeTone]> = {
  pending: ['PENDING REVIEW', 'wait'],
  approved: ['APPROVED', 'good'],
  verified: ['VERIFIED', 'good'],
  suspended: ['SUSPENDED', 'bad'],
  rejected: ['REJECTED', 'bad'],
};

/** Status of a restaurant or of one of its documents. */
export function RestaurantStatusBadge({ status }: { status: string }) {
  const [label, tone] = LOOKS[status] ?? LOOKS.pending;
  return <Badge tone={tone}>{label}</Badge>;
}
