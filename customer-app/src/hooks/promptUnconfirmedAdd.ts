import { Alert } from 'react-native';
import type { UnconfirmedAddError } from '../context/unconfirmedAdds';

/** Shown when another add is tried while an earlier one for the same dish is still unknown. */
export function promptUnconfirmedAdd(
  error: UnconfirmedAddError,
  actions: { retry: () => unknown; addSeparately: () => unknown },
) {
  Alert.alert(
    'Not confirmed yet',
    `We could not confirm adding ${error.unconfirmed.name}. Retry confirmation (it will not be added twice), or deliberately add one more on top of it.`,
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Add 1 more (separate)', onPress: () => void actions.addSeparately() },
      { text: 'Retry confirmation', onPress: () => void actions.retry() },
    ],
  );
}
