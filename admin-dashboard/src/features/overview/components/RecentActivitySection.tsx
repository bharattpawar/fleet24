import type { RecentActivityResponse } from '@/types/dashboard';
import { Badge } from '@/components/ui/Badge';
import { EmptyNote, ErrorNote, LoadingNote } from '@/components/ui/ListTools';
import { ist, sentence } from '@/lib/format';

export function RecentActivitySection({ data, isLoading, isError, onRetry }: {
  data?: RecentActivityResponse;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}) {
  const events = data?.events ?? [];
  return (
    <section className="admin-panel overflow-hidden" aria-label="Recent activity">
      <h2 className="px-4 py-3 text-sm font-bold">Recent activity</h2>
      {isError ? <ErrorNote onRetry={onRetry}>Recent activity did not load.</ErrorNote>
        : isLoading ? <LoadingNote>Loading activity…</LoadingNote>
          : events.length === 0 ? <EmptyNote title="Nothing yet">New orders, refunds and riders show up here.</EmptyNote>
            : (
              <ul className="divide-y divide-[#E0E9E2] border-t border-[#E0E9E2]">
                {events.map((event) => (
                  <li key={event.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
                    <Badge>{sentence(event.source)}</Badge>
                    <span className="min-w-0 flex-1 basis-60">{event.description}</span>
                    <time dateTime={event.timestamp} className="text-xs text-[#5F6E66]">{ist(event.timestamp)} IST</time>
                  </li>
                ))}
              </ul>
            )}
    </section>
  );
}
