import React, { useEffect, useState } from 'react';
import { Alert, Text } from 'react-native';
import { appStyles } from '../../theme/appStyles';
import { colors } from '../../theme/tokens';
import { Button } from '../Button';
import { BottomSheet } from './BottomSheet';

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  /** For choices that throw something away. */
  destructive?: boolean;
  onConfirm: () => unknown;
}

let present: ((request: ConfirmRequest) => void) | null = null;

/** Asks one yes-or-no question. Falls back to the system dialog when no host is on screen. */
export function confirm(request: ConfirmRequest) {
  if (present) {
    present(request);
    return;
  }
  Alert.alert(request.title, request.message, [
    { text: request.cancelLabel ?? 'Cancel', style: 'cancel' },
    { text: request.confirmLabel, style: request.destructive ? 'destructive' : 'default', onPress: request.onConfirm as () => void },
  ]);
}

/** Closing it in any way other than the confirm button means "no". */
export function ConfirmSheet({ request, visible, onClose }: { request: ConfirmRequest; visible: boolean; onClose: () => void }) {
  return (
    <BottomSheet
      visible={visible}
      title={request.title}
      onClose={onClose}
      footer={
        <>
          <Button
            title={request.confirmLabel}
            variant={request.destructive ? 'destructive' : 'primary'}
            onPress={() => {
              // A second tap while the sheet is leaving must not repeat the action.
              if (!visible) return;
              onClose();
              request.onConfirm();
            }}
          />
          <Button title={request.cancelLabel ?? 'Cancel'} variant="secondary" onPress={onClose} />
        </>
      }
    >
      <Text style={styles.message}>{request.message}</Text>
    </BottomSheet>
  );
}

/** Mounted once, near the root. */
export function ConfirmSheetHost() {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const show = (next: ConfirmRequest) => {
      setRequest(next);
      setVisible(true);
    };
    present = show;
    return () => {
      if (present === show) present = null;
    };
  }, []);

  return request ? <ConfirmSheet request={request} visible={visible} onClose={() => setVisible(false)} /> : null;
}

const styles = appStyles({
  message: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
});
