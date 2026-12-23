import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AlertCircle, X } from 'lucide-react';

/** Native modal: keeps focus inside, closes on Escape and gives focus back to the button that opened it. */
function useModal() {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return dialog;
}

export function RecordDrawer({ title, close, children, badges, subtitle, toolbar, wide }: {
  title: string;
  close: () => void;
  children: ReactNode;
  /** Status next to the title. */
  badges?: ReactNode;
  subtitle?: ReactNode;
  /** Actions and tabs that stay visible while the body scrolls. */
  toolbar?: ReactNode;
  wide?: boolean;
}) {
  const dialog = useModal();
  return (
    <dialog ref={dialog} aria-label={title} onCancel={(event) => { event.preventDefault(); close(); }}
      className={`fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-dvh w-full border-l border-[#E0E9E2] bg-white text-[#17211B] backdrop:bg-black/40 ${wide ? 'max-w-3xl' : 'max-w-xl'}`}>
      <header className="sticky top-0 z-10 border-b border-[#E0E9E2] bg-white">
        <div className="flex items-start justify-between gap-3 px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold break-words">{title}</h2>
              {badges}
            </div>
            {subtitle && <div className="mt-0.5 text-xs text-[#5F6E66]">{subtitle}</div>}
          </div>
          <button type="button" className="admin-control shrink-0" aria-label="Close details" onClick={close}><X size={18} /></button>
        </div>
        {toolbar && <div className="px-5 pb-3">{toolbar}</div>}
      </header>
      <div className="space-y-4 p-5">{children}</div>
    </dialog>
  );
}

/** Centred modal for forms and confirmations. Long content scrolls inside it. */
export function Modal({ title, close, children, wide, locked }: {
  title: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
  /** Keep it open while a change is being saved. */
  locked?: boolean;
}) {
  const dialog = useModal();
  const id = useId();
  return (
    <dialog ref={dialog} aria-labelledby={id} onCancel={(event) => { event.preventDefault(); if (!locked) close(); }}
      className={`fixed inset-0 m-auto h-fit max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] rounded-xl border border-[#E0E9E2] bg-white text-[#17211B] shadow-xl backdrop:bg-black/40 ${wide ? 'max-w-2xl' : 'max-w-md'}`}>
      <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-[#E0E9E2] bg-white px-5 py-3">
        <h2 id={id} className="text-base font-bold">{title}</h2>
        <button type="button" className="admin-control" aria-label="Close" disabled={locked} onClick={close}><X size={16} /></button>
      </header>
      <div className="space-y-4 p-5">{children}</div>
    </dialog>
  );
}

export function FormError({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
      <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /><span>{children}</span>
    </p>
  );
}

/** Asks before a change that is hard to undo. A failed change is shown here, next to the button that failed. */
export function ConfirmDialog({ title, children, confirmLabel, pendingLabel = 'Saving…', cancelLabel = 'Cancel', danger, pending, disabled, error, onConfirm, onCancel }: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  pendingLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  pending?: boolean;
  disabled?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal title={title} close={onCancel} locked={pending}>
      <div className="space-y-3 text-sm">{children}</div>
      <FormError>{error}</FormError>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="admin-control" disabled={pending} onClick={onCancel}>{cancelLabel}</button>
        <button type="button" className={danger ? 'admin-danger' : 'admin-primary'} disabled={pending || disabled} onClick={onConfirm}>
          {pending ? pendingLabel : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

/** A blocking change (suspend, reject) that must say why. */
export function ReasonDialog({ title, children, placeholder, confirmLabel, pendingLabel, pending, error, onConfirm, onCancel }: {
  title: string;
  children: ReactNode;
  placeholder: string;
  confirmLabel: string;
  pendingLabel: string;
  pending: boolean;
  error?: string | null;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState('');
  return (
    <ConfirmDialog danger title={title} confirmLabel={confirmLabel} pendingLabel={pendingLabel} pending={pending} disabled={!reason.trim()} error={error} onConfirm={() => onConfirm(reason)} onCancel={onCancel}>
      {children}
      <label className="block font-semibold">
        Reason (required)
        <textarea rows={3} value={reason} onChange={event => setReason(event.target.value)} placeholder={placeholder} className="admin-control mt-1 w-full font-normal" />
      </label>
    </ConfirmDialog>
  );
}

/** Cancel and submit at the end of a form inside a Modal. */
export function FormActions({ label, pendingLabel = 'Saving…', pending, disabled, onCancel }: { label: string; pendingLabel?: string; pending: boolean; disabled?: boolean; onCancel: () => void }) {
  return (
    <div className="flex flex-wrap justify-end gap-2 border-t border-[#E0E9E2] pt-4">
      <button type="button" className="admin-control" disabled={pending} onClick={onCancel}>Cancel</button>
      <button type="submit" className="admin-primary" disabled={pending || disabled}>{pending ? pendingLabel : label}</button>
    </div>
  );
}
