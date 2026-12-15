import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { teamApi } from '@/lib/api/team';
import { apiErrorMessage } from '@/lib/api/disbursements';
import { ist } from '@/features/finance/TransactionsScreen';
import { useAdminAuth } from '@/features/auth/AdminAuthContext';

/** Who can sign in to the admin dashboard; add or remove admins. */
export function TeamScreen() {
  const queryClient = useQueryClient();
  const { user } = useAdminAuth();
  const myId = user?.id;
  const [identifier, setIdentifier] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const team = useQuery({ queryKey: ['admin', 'team'], queryFn: teamApi.list });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['admin', 'team'] });
    queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
  };
  const grant = useMutation({
    mutationFn: () => {
      const value = identifier.trim();
      return teamApi.grant(value.includes('@') ? { email: value } : { phone: value });
    },
    onSuccess: () => {
      setMessage({ ok: true, text: 'Admin access given. It applies at their next sign-in (or within 15 minutes).' });
      setIdentifier('');
      refresh();
    },
    onError: (err) => setMessage({ ok: false, text: apiErrorMessage(err) }),
  });
  const revoke = useMutation({
    mutationFn: (userId: string) => teamApi.revoke(userId),
    onSuccess: () => {
      setMessage({ ok: true, text: 'Admin access removed and the person was signed out.' });
      refresh();
    },
    onError: (err) => setMessage({ ok: false, text: apiErrorMessage(err) }),
  });

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <form className="admin-panel grid gap-3 p-4" onSubmit={(e: FormEvent) => { e.preventDefault(); setMessage(null); grant.mutate(); }}>
        <h2 className="text-sm font-bold">Add an admin</h2>
        <p className="text-sm text-slate-600">
          The person must sign in once first (on this admin login page with Google, or in the customer app). Then enter their email or phone number.
        </p>
        <div className="flex flex-wrap gap-2">
          <input className="admin-control min-w-[260px] flex-1" value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder="name@gmail.com or 98765 43210" aria-label="Email or phone" required />
          <button className="admin-control bg-[#24533F] text-white" disabled={grant.isPending || !identifier.trim()}>Give admin access</button>
        </div>
        {message && <p role={message.ok ? 'status' : 'alert'} className={`text-sm ${message.ok ? 'text-[#24533F]' : 'text-red-700'}`}>{message.text}</p>}
      </form>

      <section className="admin-panel">
        <h2 className="border-b border-[#E0E9E2] p-4 text-sm font-bold">Current admins</h2>
        {team.isPending ? <p className="p-4" role="status">Loading…</p>
          : team.isError ? <p className="p-4" role="alert">Could not load admins. <button className="admin-control" onClick={() => team.refetch()}>Retry</button></p>
          : (
            <ul className="divide-y divide-[#E0E9E2]">
              {team.data.admins.map((a) => (
                <li key={a.userId} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                  <div>
                    <p className="font-semibold">{a.fullName || 'Unnamed'} {a.userId === myId && <span className="ml-1 rounded bg-[#EAF2EC] px-2 py-0.5 text-xs text-[#24533F]">You</span>}{!a.isActive && <span className="ml-1 rounded bg-red-100 px-2 py-0.5 text-xs text-red-800">Blocked</span>}</p>
                    <p className="text-slate-600">{[a.email, a.phone].filter(Boolean).join(' · ') || '—'}</p>
                    <p className="text-xs text-slate-500">Admin since {ist(a.adminSince)} IST</p>
                  </div>
                  {a.userId !== myId && (
                    <button
                      className="admin-control text-red-700"
                      disabled={revoke.isPending}
                      onClick={() => {
                        if (window.confirm(`Remove admin access for ${a.fullName || a.email || a.phone}? They will be signed out.`)) revoke.mutate(a.userId);
                      }}
                    >
                      Remove access
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
      </section>
    </div>
  );
}
