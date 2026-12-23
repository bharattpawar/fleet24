import { Badge, type BadgeTone } from '@/components/ui/Badge';

const TONES: Record<string, BadgeTone> = { pending_review: 'wait', refund_pending: 'info', refund_failed: 'bad', refund_completed: 'good' };

export function ConflictStatusBadge({ status }: { status: string }) {
  return <Badge tone={TONES[status]}><span className="first-letter:uppercase">{status.replaceAll('_', ' ')}</span></Badge>;
}
