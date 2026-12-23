import React, { useCallback, useState } from 'react';
import { BottomSheet } from './BottomSheet';
import { ConfirmSheet } from './ConfirmSheet';

interface FormSheetProps {
  visible: boolean;
  title: string;
  /** Something was typed: closing asks first. */
  dirty: boolean;
  /** Saving: the sheet stays until the answer is here. */
  busy?: boolean;
  onClose: () => void;
  full?: boolean;
  footer: React.ReactNode;
  children: React.ReactNode;
}

const DISCARD = {
  title: 'Discard changes?',
  message: 'What you typed will be lost.',
  confirmLabel: 'Discard',
  cancelLabel: 'Keep editing',
  destructive: true,
};

/** A bottom sheet with a form in it. Back, the backdrop and a drag cannot throw away what was typed. */
export function FormSheet({ dirty, busy, onClose, children, ...sheet }: FormSheetProps) {
  const [asking, setAsking] = useState(false);
  const close = useCallback(() => {
    if (busy) return false;
    if (dirty) {
      setAsking(true);
      return false;
    }
    onClose();
    return true;
  }, [busy, dirty, onClose]);

  return (
    <BottomSheet {...sheet} onClose={close}>
      {children}
      {/* Inside the sheet, so it opens above it on every phone. */}
      <ConfirmSheet request={{ ...DISCARD, onConfirm: onClose }} visible={asking} onClose={() => setAsking(false)} />
    </BottomSheet>
  );
}
