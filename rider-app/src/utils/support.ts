import { Linking } from 'react-native';
import { showToast } from '../components/ui/Toast';

export const SUPPORT_EMAIL = 'support@fleet24.in';

export async function emailSupport() {
  try {
    await Linking.openURL(`mailto:${SUPPORT_EMAIL}`);
  } catch {
    showToast({ title: 'No email app found', message: `Write to ${SUPPORT_EMAIL}.` });
  }
}
