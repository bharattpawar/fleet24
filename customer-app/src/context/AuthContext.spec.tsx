import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

jest.mock('react-native', () => ({ AppState: { addEventListener: jest.fn(() => ({ remove: jest.fn() })) }, Platform: { OS: 'android' } }));
jest.mock('../api/mockData', () => ({ USE_MOCK_DATA: false }));
jest.mock('../services/customerNotificationService', () => ({
  customerNotificationService: { registerForPushNotifications: jest.fn(async () => {}), unregisterPushNotifications: jest.fn(async () => {}) },
}));
jest.mock('../api/storage', () => ({ authStorage: { getAccessToken: jest.fn(async () => 'saved'), clearTokens: jest.fn(async () => {}) } }));
jest.mock('../api/client', () => {
  class ApiError extends Error {
    statusCode: number;
    constructor(message: string, code: number) { super(message); this.statusCode = code; }
  }
  return { ApiError, apiRequest: jest.fn(), onSessionExpired: () => () => {} };
});

import { ApiError, apiRequest } from '../api/client';
import { authStorage } from '../api/storage';
import { AuthProvider, useAuth } from './AuthContext';

const request = apiRequest as jest.Mock;
let auth: ReturnType<typeof useAuth>;
const Probe = () => { auth = useAuth(); return null; };
const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

describe('opening the app with a saved login', () => {
  let view: TestRenderer.ReactTestRenderer;
  beforeEach(() => { jest.useFakeTimers(); jest.clearAllMocks(); });
  afterEach(() => { act(() => view.unmount()); jest.useRealTimers(); });
  const open = async () => {
    await act(async () => { view = TestRenderer.create(<AuthProvider><Probe /></AuthProvider>); });
    await wait(3000);
  };

  it('keeps the login without internet, and signs in by itself when the internet is back', async () => {
    request.mockRejectedValue(new ApiError('Network error', 0));
    await open();
    expect(auth).toMatchObject({ isLoading: false, isReconnecting: true, isAuthenticated: false });
    expect(authStorage.clearTokens).not.toHaveBeenCalled();

    request.mockResolvedValue({ id: 'u1', fullName: 'Asha', roles: [] });
    await wait(5000);
    expect(auth).toMatchObject({ isReconnecting: false, isAuthenticated: true });
  });

  it('signs out when the server refuses the login', async () => {
    request.mockRejectedValue(new ApiError('Unauthorized', 401));
    await open();
    expect(auth).toMatchObject({ isLoading: false, isReconnecting: false, isAuthenticated: false });
    expect(authStorage.clearTokens).toHaveBeenCalled();
  });
});
