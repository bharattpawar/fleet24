import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { restaurantsApi } from '@/lib/api/restaurants';
import type { RestaurantDocument } from '@/types/restaurants';
import { ConfirmDialog, ReasonDialog } from '@/components/ui/Dialog';
import { EmptyNote } from '@/components/ui/ListTools';
import { sentence } from '@/lib/format';
import { RestaurantStatusBadge } from './RestaurantStatusBadge';

interface KycDocumentReviewProps {
  restaurantId: string;
  documents: RestaurantDocument[];
}

export const KycDocumentReview: React.FC<KycDocumentReviewProps> = ({
  restaurantId,
  documents,
}) => {
  const queryClient = useQueryClient();
  const [ask, setAsk] = useState<{ action: 'verify' | 'reject'; doc: RestaurantDocument } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const verifyDocMutation = useMutation({
    mutationFn: ({ docId, status, notes }: { docId: string; status: 'verified' | 'rejected'; notes?: string }) =>
      restaurantsApi.verifyDocument(docId, { status, notes }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'restaurant', restaurantId] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'restaurants'] });
      setAsk(null);
      setActionError(null);
    },
    onError: (err: any) => {
      setActionError(err?.response?.data?.message || err?.message || 'Failed to update document verification status');
    },
  });

  const getDocTypeLabel = (type: string) => {
    switch (type) {
      case 'fssai_license':
        return 'FSSAI Food License';
      case 'gst_certificate':
        return 'GSTIN Certificate';
      case 'pan_card':
        return 'Business PAN Card';
      case 'bank_cheque':
      case 'cancelled_cheque':
        return 'Cancelled Cheque / Bank Proof';
      default:
        return sentence(type);
    }
  };

  const open = (action: 'verify' | 'reject', doc: RestaurantDocument) => { setActionError(null); setAsk({ action, doc }); };
  const close = () => { setActionError(null); setAsk(null); };

  if (!documents?.length) return <EmptyNote title="No documents uploaded yet" />;

  return (
    <>
      <ul className="divide-y divide-[#E0E9E2] rounded-lg border border-[#E0E9E2]">
        {documents.map((doc) => (
          <li key={doc.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4 text-sm">
            <div className="min-w-0 flex-1 basis-56">
              <div className="flex flex-wrap items-center gap-2"><h3 className="font-bold">{getDocTypeLabel(doc.documentType)}</h3><RestaurantStatusBadge status={doc.verificationStatus} /></div>
              {doc.documentNumber && <p className="break-all">{doc.documentNumber}</p>}
              {doc.notes && <p className="text-[#5F6E66]">{doc.notes}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              <a href={doc.documentUrl} target="_blank" rel="noopener noreferrer" className="admin-control"><ExternalLink size={14} aria-hidden="true" />Open file</a>
              {doc.verificationStatus !== 'verified' && <button type="button" className="admin-primary" onClick={() => open('verify', doc)}>Verify</button>}
              <button type="button" className="admin-control admin-danger-outline" onClick={() => open('reject', doc)}>Reject</button>
            </div>
          </li>
        ))}
      </ul>
      {ask?.action === 'verify' && (
        <ConfirmDialog title={`Verify ${getDocTypeLabel(ask.doc.documentType)}?`} confirmLabel="Verify now" pending={verifyDocMutation.isPending} error={actionError}
          onConfirm={() => verifyDocMutation.mutate({ docId: ask.doc.id, status: 'verified', notes: 'Verified by Super Admin' })} onCancel={close}>
          <p>Only do this after you have opened the file and matched {ask.doc.documentNumber ? <strong className="break-all">{ask.doc.documentNumber}</strong> : 'the details'}.</p>
        </ConfirmDialog>
      )}
      {ask?.action === 'reject' && (
        <ReasonDialog title={`Reject ${getDocTypeLabel(ask.doc.documentType)}?`} placeholder="For example: scan not readable, licence expired" confirmLabel="Reject now" pendingLabel="Rejecting…" pending={verifyDocMutation.isPending} error={actionError}
          onConfirm={(notes) => verifyDocMutation.mutate({ docId: ask.doc.id, status: 'rejected', notes })} onCancel={close}>
          <p>The reason is saved with the document.</p>
        </ReasonDialog>
      )}
    </>
  );
};
