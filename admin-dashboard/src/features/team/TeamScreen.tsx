import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { teamApi } from '@/lib/api/team';
import { apiErrorMessage } from '@/lib/api/disbursements';
import { Badge } from '@/components/ui/Badge';
import { ConfirmDialog, FormError } from '@/components/ui/Dialog';
import { FormRow } from '@/components/ui/Fields';
import { ErrorNote, LoadingNote } from '@/components/ui/ListTools';
import { ist } from '@/lib/format';
import { useAdminAuth } from '@/features/auth/AdminAuthContext';

/** Who can sign in to the admin dashboard; add or remove admins. */
export function TeamScreen() {
  const queryClient = useQueryClient();
  const { user } = useAdminAuth();
  const myId = user?.id;
  const [identifier, setIdentifier] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [toRemove, setToRemove] = useState<{ userId: string; name: string } | null>(null);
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
      setToRemove(null);
      refresh();
    },
  });

  return (
    <div className="space-y-3">
      <form className="admin-panel space-y-3 p-4" onSubmit={(e: FormEvent) => { e.preventDefault(); setMessage(null); grant.mutate(); }}>
        <h2 className="text-sm font-bold">Add an admin</h2>
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-60 flex-1 sm:max-w-md">
            <FormRow label="Email or phone"><input className="admin-control w-full" value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder="name@gmail.com or 98765 43210" required /></FormRow>
          </div>
          <button className="admin-primary" disabled={grant.isPending || !identifier.trim()}>{grant.isPending ? 'Saving…' : 'Give admin access'}</button>
        </div>
        <p className="text-xs text-[#5F6E66]">The person must sign in once first: here with Google, or in the customer app. An admin can see and change everything in this dashboard.</p>
        {message && (message.ok ? <p role="status" className="rounded-lg border border-[#BBD6C6] bg-[#E6F1EA] px-3 py-2 text-sm text-[#1F4937]">{message.text}</p> : <FormError>{message.text}</FormError>)}
      </form>

      <section className="admin-panel overflow-hidden">
        <h2 className="border-b border-[#E0E9E2] px-4 py-3 text-sm font-bold">Current admins</h2>
        {team.isPending ? <LoadingNote>Loading admins…</LoadingNote>
          : team.isError ? <ErrorNote onRetry={() => team.refetch()}>Admins did not load.</ErrorNote>
          : (
            <ul className="divide-y divide-[#E0E9E2]">
              {team.data.admins.map((a) => (
                <li key={a.userId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div>
                    <p className="font-semibold">{a.fullName || 'Name not given'} {a.userId === myId && <Badge tone="info">You</Badge>} {!a.isActive && <Badge tone="bad">Blocked</Badge>}</p>
                    <p className="text-[#5F6E66]">{[a.email, a.phone].filter(Boolean).join(' · ') || '—'}</p>
                    <p className="text-xs text-[#5F6E66]">Admin since {ist(a.adminSince)} IST</p>
                  </div>
                  {a.userId !== myId && (
                    <button type="button" className="admin-control admin-danger-outline" onClick={() => { setMessage(null); revoke.reset(); setToRemove({ userId: a.userId, name: a.fullName || a.email || a.phone || 'this admin' }); }}>
                      Remove access
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
      </section>

      {toRemove && (
        <ConfirmDialog danger title={`Remove ${toRemove.name}?`} confirmLabel="Remove access" pendingLabel="Removing…" pending={revoke.isPending} error={revoke.error && apiErrorMessage(revoke.error)}
          onConfirm={() => revoke.mutate(toRemove.userId)} onCancel={() => setToRemove(null)}>
          <p>They are signed out and cannot open this dashboard. You can add them again later.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
