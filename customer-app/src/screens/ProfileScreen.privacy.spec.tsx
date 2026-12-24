import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { Alert } from 'react-native';
import { ProfileScreen } from './ProfileScreen';
import { apiRequest } from '../api/client';
import { openPublicPage } from '../utils/publicPages';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const mockLogout = jest.fn();
let mockAuthenticated = true;
jest.mock('../context/AuthContext', () => ({ useAuth: () => ({
  isAuthenticated: mockAuthenticated, user: mockAuthenticated ? { id: 'u1', fullName: 'Test User', phone: '9876543210' } : null,
  logout: mockLogout, refreshProfile: jest.fn(),
}) }));
jest.mock('../context/DeliveryLocationContext', () => ({ useDeliveryLocation: () => ({ addresses: [] }) }));
jest.mock('../api/client', () => ({ apiRequest: jest.fn() }));
jest.mock('../api/storage', () => ({ preferenceStorage: { set: jest.fn() } }));
jest.mock('../api/mockData', () => ({ USE_MOCK_DATA: false }));
jest.mock('../utils/publicPages', () => ({ openPublicPage: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0 }) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('../components/ScreenHeader', () => ({ ScreenHeader: 'Header' }));
jest.mock('../components/ScreenEmptyState', () => ({ ScreenEmptyState: 'EmptyState' }));
jest.mock('../components/AddressSelectionModal', () => ({ AddressSelectionModal: 'AddressSelectionModal' }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.0.0' } } }));
jest.mock('../components/Button', () => ({ Button: 'Button' }));

describe('Profile privacy controls', () => {
  let renderer: TestRenderer.ReactTestRenderer;
  const text = (label: string) => renderer.root.findAllByType('Text' as any).find((node) => node.props.children === label)!;
  beforeEach(() => { jest.clearAllMocks(); mockAuthenticated = true; });
  afterEach(() => { if (renderer) act(() => renderer.unmount()); });

  it('switches offers off, and back when saving fails', async () => {
    (apiRequest as jest.Mock).mockResolvedValue({ offers: true });
    await act(async () => { renderer = TestRenderer.create(<ProfileScreen onRequireAuth={jest.fn()} onOpenOrders={jest.fn()} onOpenEatList={jest.fn()} onOpenFavourites={jest.fn()} />); });
    const offers = () => renderer.root.findAll((node) => node.props.accessibilityLabel === 'Offers and news' && !!node.props.onValueChange)[0];
    expect(offers().props.value).toBe(true);
    await act(async () => { offers().props.onValueChange(false); });
    expect(apiRequest).toHaveBeenLastCalledWith('/users/me/notification-settings', { method: 'PATCH', body: '{"offers":false}' });
    expect(offers().props.value).toBe(false);
    (apiRequest as jest.Mock).mockRejectedValue(new Error('offline'));
    await act(async () => { offers().props.onValueChange(true); });
    expect(offers().props.value).toBe(false);
  });

  it('requires confirmation before deleting and signs out after the server accepts the request', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
    (apiRequest as jest.Mock).mockResolvedValue({ status: 'completed', message: 'Account deleted.' });
    await act(async () => { renderer = TestRenderer.create(<ProfileScreen onRequireAuth={jest.fn()} onOpenOrders={jest.fn()} onOpenEatList={jest.fn()} onOpenFavourites={jest.fn()} />); });
    act(() => text('Delete account').parent!.props.onPress());
    expect(apiRequest).not.toHaveBeenCalledWith('/users/me', { method: 'DELETE' });
    const buttons = alert.mock.calls[0][2]!;
    await act(async () => { await buttons.find((button) => button.style === 'destructive')!.onPress!(); });
    expect(apiRequest).toHaveBeenCalledWith('/users/me', { method: 'DELETE' });
    expect(mockLogout).toHaveBeenCalledTimes(1);
    alert.mockRestore();
  });

  it('keeps the user signed in when deletion fails', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
    (apiRequest as jest.Mock).mockRejectedValue(new Error('Network unavailable'));
    await act(async () => { renderer = TestRenderer.create(<ProfileScreen onRequireAuth={jest.fn()} onOpenOrders={jest.fn()} onOpenEatList={jest.fn()} onOpenFavourites={jest.fn()} />); });
    act(() => text('Delete account').parent!.props.onPress());
    await act(async () => { await alert.mock.calls[0][2]!.find((button) => button.style === 'destructive')!.onPress!(); });
    expect(mockLogout).not.toHaveBeenCalled();
    expect(alert).toHaveBeenLastCalledWith('Could not delete account', 'Network unavailable');
    alert.mockRestore();
  });

  it('provides accessible privacy and support links even before login', async () => {
    mockAuthenticated = false;
    await act(async () => { renderer = TestRenderer.create(<ProfileScreen onRequireAuth={jest.fn()} onOpenOrders={jest.fn()} onOpenEatList={jest.fn()} onOpenFavourites={jest.fn()} />); });
    act(() => text('Privacy Policy').parent!.props.onPress());
    expect(openPublicPage).toHaveBeenCalledWith('privacy');
    act(() => text('Help & Support').parent!.props.onPress());
    expect(openPublicPage).toHaveBeenCalledWith('support');
  });
});
