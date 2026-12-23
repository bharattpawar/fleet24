import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { MessageSquareWarning } from 'lucide-react';
import { feedbackApi } from '@/lib/api/feedback';

/** Shows a link to the complaints queue when customers reported problems that are still open. */
export function OpenComplaintsBanner() {
  const summary = useQuery({
    queryKey: ['admin', 'feedback', 'summary'],
    queryFn: feedbackApi.summary,
    refetchInterval: 60000,
    refetchOnWindowFocus: true,
  });
  const open = summary.data?.openComplaints ?? 0;
  if (open === 0) return null;
  return (
    <div className="admin-panel flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm" role="status">
      <span className="flex items-center gap-2 font-semibold">
        <MessageSquareWarning className="h-4 w-4 text-[#6E4703]" aria-hidden="true" />
        {open} customer {open === 1 ? 'complaint is' : 'complaints are'} waiting for a response
      </span>
      <Link className="admin-control admin-small" to="/feedback">Open complaints</Link>
    </div>
  );
}
