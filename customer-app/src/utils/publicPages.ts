import * as WebBrowser from 'expo-web-browser';
import { Alert } from 'react-native';
import { API_BASE_URL } from '../api/client';

export type PublicPage = 'privacy' | 'terms' | 'support' | 'account-deletion';

export async function openPublicPage(page: PublicPage) {
  try {
    await WebBrowser.openBrowserAsync(`${API_BASE_URL.replace(/\/+$/, '')}/public/${page}`);
  } catch {
    Alert.alert('Could not open page', 'Please check your connection and try again.');
  }
}
