(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

jest.mock('react-native', () => {
  const base = jest.requireActual('../../test/react-native-mock.js');
  return {
    ...base,
    View: 'View',
    Text: 'Text',
    TextInput: 'TextInput',
    TouchableOpacity: 'TouchableOpacity',
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    ScrollView: 'ScrollView',
    ActivityIndicator: 'ActivityIndicator',
    Platform: { OS: 'android', select: (opts: any) => opts.android ?? opts.default },
    Alert: { alert: jest.fn() },
    StyleSheet: { create: (s: any) => s, absoluteFill: {} },
  };
});

jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: jest.fn() }));
jest.mock('expo-auth-session', () => ({
  ResponseType: { IdToken: 'id_token' },
  useAuthRequest: jest.fn(() => [null, null, jest.fn()]),
}));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    appOwnership: 'standalone',
    expoConfig: {
      extra: {
        googleWebClientId: 'web-client-id',
        googleIosClientId: 'ios-client-id',
        googleAndroidClientId: 'android-client-id',
      },
    },
  },
}));
jest.mock('../auth/googleSignIn', () => ({
  signInWithGoogleNative: jest.fn(),
}));
jest.mock('../context/DeliveryLocationContext', () => ({
  useServiceAreas: () => 'Greater Noida',
}));
jest.mock('../components/brand/BrandArt', () => ({
  BrandArt: 'BrandArt',
  Wordmark: 'Wordmark',
}));
jest.mock('../components/Button', () => ({
  Button: 'Button',
}));
jest.mock('../api/mockData', () => ({
  USE_MOCK_DATA: false,
  MOCK_USER_PROFILE: null,
}));

const tokenStore = { accessToken: null as string | null, refreshToken: null as string | null };
jest.mock('../api/storage', () => ({
  authStorage: {
    getAccessToken: jest.fn(async () => tokenStore.accessToken),
    getRefreshToken: jest.fn(async () => tokenStore.refreshToken),
    setTokens: jest.fn(async (access: string, refresh: string) => {
      tokenStore.accessToken = access;
      tokenStore.refreshToken = refresh;
    }),
    clearTokens: jest.fn(async () => {
      tokenStore.accessToken = null;
      tokenStore.refreshToken = null;
    }),
  },
}));

const mockApiRequest = jest.fn();
jest.mock('../api/client', () => {
  class ApiError extends Error {
    statusCode: number;
    constructor(message: string, statusCode: number) {
      super(message);
      this.name = 'ApiError';
      this.statusCode = statusCode;
    }
  }
  return {
    ApiError,
    apiRequest: (...args: any[]) => mockApiRequest(...args),
    onSessionExpired: () => () => undefined,
  };
});

import { AuthProvider, useAuth } from '../context/AuthContext';
import { AuthModalScreen } from './AuthModalScreen';
import { signInWithGoogleNative } from '../auth/googleSignIn';
import { ApiError } from '../api/client';
import { Platform } from 'react-native';

describe('AuthModalScreen Google-to-phone linking', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    tokenStore.accessToken = null;
    tokenStore.refreshToken = null;
  });

  it('offers phone login without social login on iOS', async () => {
    const platform = Platform as any;
    const original = platform.OS;
    platform.OS = 'ios';
    let renderer!: TestRenderer.ReactTestRenderer;
    try {
      await act(async () => {
        renderer = TestRenderer.create(<AuthProvider><AuthModalScreen onClose={jest.fn()} onSuccess={jest.fn()} /></AuthProvider>);
      });
      expect(findTouchableByText(renderer.root, 'Continue with Google')).toBeUndefined();
      expect(findButtonByTitle(renderer.root, 'Send Verification Code')).toBeDefined();
    } finally {
      if (renderer) act(() => renderer.unmount());
      platform.OS = original;
    }
  });

  function readAllText(root: TestRenderer.ReactTestInstance): string {
    return root
      .findAllByType('Text' as any)
      .map((n) => {
        const c = n.props.children;
        return Array.isArray(c) ? c.join(' ') : String(c ?? '');
      })
      .join(' ');
  }

  function findTouchableByText(root: TestRenderer.ReactTestInstance, text: string) {
    return root.findAllByType('TouchableOpacity' as any).find((t) =>
      t.findAllByType('Text' as any).some((txt) => String(txt.props.children).includes(text)),
    );
  }

  function findButtonByTitle(root: TestRenderer.ReactTestInstance, title: string) {
    return root.findAllByType('Button' as any).find((b) => b.props.title === title);
  }

  it('links verified phone via /auth/phone/link/* and preserves Google account identity across conflict, wrong OTP, resend, and success', async () => {
    let latestUser: any = null;
    const Probe = () => {
      const { user } = useAuth();
      latestUser = user;
      return null;
    };
    const onSuccess = jest.fn();

    (signInWithGoogleNative as jest.Mock).mockResolvedValueOnce('google-id-token-1');

    mockApiRequest
      // 1. POST /auth/google
      .mockResolvedValueOnce({
        isNewUser: true,
        needsPhoneVerification: true,
        user: {
          id: 'usr-google-1',
          phone: null,
          fullName: 'Aarav Google',
          email: 'aarav@example.com',
          roles: ['customer'],
        },
        tokens: { accessToken: 'acc-google-1', refreshToken: 'ref-google-1' },
      })
      // 2. POST /auth/phone/link/request for conflicting phone -> 409 Conflict
      .mockRejectedValueOnce(
        new ApiError('This phone number is already associated with another Fleet24 account.', 409),
      )
      // 3. POST /auth/phone/link/request for fresh phone -> link-token-1
      .mockResolvedValueOnce({
        message: 'OTP sent successfully',
        cooldownSeconds: 60,
        expiresInSeconds: 300,
        linkToken: 'link-token-1',
      })
      // 4. POST /auth/phone/link/verify wrong OTP -> 400
      .mockRejectedValueOnce(new ApiError('Invalid OTP. Attempts remaining: 4', 400))
      // 5. POST /auth/phone/link/request resend -> link-token-2
      .mockResolvedValueOnce({
        message: 'OTP sent successfully',
        cooldownSeconds: 60,
        expiresInSeconds: 300,
        linkToken: 'link-token-2',
      })
      // 6. POST /auth/phone/link/verify valid OTP -> linked same user
      .mockResolvedValueOnce({
        user: {
          id: 'usr-google-1',
          phone: '+919876543210',
          fullName: 'Aarav Google',
          email: 'aarav@example.com',
          roles: ['customer'],
        },
        tokens: { accessToken: 'acc-google-2', refreshToken: 'ref-google-2' },
      });

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <AuthProvider>
          <Probe />
          <AuthModalScreen onClose={jest.fn()} onSuccess={onSuccess} />
        </AuthProvider>,
      );
    });

    // Trigger Google Sign-In
    const googleBtn = findTouchableByText(renderer.root, 'Continue with Google');
    expect(googleBtn).toBeDefined();
    await act(async () => {
      await googleBtn!.props.onPress();
    });

    expect(latestUser?.id).toBe('usr-google-1');
    expect(latestUser?.phone).toBeNull();
    expect(readAllText(renderer.root)).toContain('Link Phone Number');

    // Attempt conflicting number belonging to another account
    let phoneInput = renderer.root.findAllByType('TextInput' as any)[0];
    act(() => {
      phoneInput.props.onChangeText('9999999999');
    });
    await act(async () => {
      await findButtonByTitle(renderer.root, 'Send OTP to Link Phone')!.props.onPress();
    });

    expect(mockApiRequest).toHaveBeenNthCalledWith(2, '/auth/phone/link/request', {
      method: 'POST',
      body: JSON.stringify({ phone: '9999999999' }),
    });
    expect(readAllText(renderer.root)).toContain('already associated with another Fleet24 account');
    expect(readAllText(renderer.root)).toContain('Link Phone Number');
    expect(latestUser?.id).toBe('usr-google-1');
    expect(tokenStore.accessToken).toBe('acc-google-1');

    // Enter unlinked number and request link OTP
    phoneInput = renderer.root.findAllByType('TextInput' as any)[0];
    act(() => {
      phoneInput.props.onChangeText('9876543210');
    });
    await act(async () => {
      await findButtonByTitle(renderer.root, 'Send OTP to Link Phone')!.props.onPress();
    });
    expect(readAllText(renderer.root)).toContain('Verify & Link Phone');

    // Submit wrong OTP
    let otpInput = renderer.root.findAllByType('TextInput' as any)[0];
    act(() => {
      otpInput.props.onChangeText('000000');
    });
    await act(async () => {
      await findButtonByTitle(renderer.root, 'Verify & Continue')!.props.onPress();
    });
    expect(mockApiRequest).toHaveBeenNthCalledWith(4, '/auth/phone/link/verify', {
      method: 'POST',
      body: JSON.stringify({ phone: '9876543210', otp: '000000', linkToken: 'link-token-1' }),
    });
    expect(readAllText(renderer.root)).toContain('Invalid OTP. Attempts remaining: 4');
    expect(latestUser?.id).toBe('usr-google-1');

    // Tap Resend OTP -> uses /auth/phone/link/request and stores fresh link-token-2
    const resendBtn = findTouchableByText(renderer.root, 'Resend OTP');
    expect(resendBtn).toBeDefined();
    await act(async () => {
      await resendBtn!.props.onPress();
    });
    expect(mockApiRequest).toHaveBeenNthCalledWith(5, '/auth/phone/link/request', {
      method: 'POST',
      body: JSON.stringify({ phone: '9876543210' }),
    });

    // Submit valid OTP -> links phone to same user identity
    otpInput = renderer.root.findAllByType('TextInput' as any)[0];
    act(() => {
      otpInput.props.onChangeText('654321');
    });
    await act(async () => {
      await findButtonByTitle(renderer.root, 'Verify & Continue')!.props.onPress();
    });

    expect(mockApiRequest).toHaveBeenNthCalledWith(6, '/auth/phone/link/verify', {
      method: 'POST',
      body: JSON.stringify({ phone: '9876543210', otp: '654321', linkToken: 'link-token-2' }),
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(latestUser?.id).toBe('usr-google-1');
    expect(latestUser?.email).toBe('aarav@example.com');
    expect(latestUser?.phone).toBe('+919876543210');
    expect(tokenStore.accessToken).toBe('acc-google-2');

    // Anonymous /auth/otp/* endpoints must never be called during Google phone linking
    const calledUrls = mockApiRequest.mock.calls.map((c) => c[0]);
    expect(calledUrls).not.toContain('/auth/otp/request');
    expect(calledUrls).not.toContain('/auth/otp/verify');

    act(() => renderer.unmount());
  });

  it('returns to the linkPhone step rather than main login when Edit is pressed during phone-link OTP entry', async () => {
    (signInWithGoogleNative as jest.Mock).mockResolvedValueOnce('google-id-token-2');
    mockApiRequest
      .mockResolvedValueOnce({
        isNewUser: true,
        needsPhoneVerification: true,
        user: {
          id: 'usr-google-2',
          phone: null,
          fullName: 'Google User 2',
          email: 'u2@example.com',
          roles: ['customer'],
        },
        tokens: { accessToken: 'acc-2', refreshToken: 'ref-2' },
      })
      .mockResolvedValueOnce({
        message: 'OTP sent successfully',
        cooldownSeconds: 60,
        expiresInSeconds: 300,
        linkToken: 'link-tok-edit',
      });

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <AuthProvider>
          <AuthModalScreen onClose={jest.fn()} onSuccess={jest.fn()} />
        </AuthProvider>,
      );
    });

    await act(async () => {
      await findTouchableByText(renderer.root, 'Continue with Google')!.props.onPress();
    });
    act(() => {
      renderer.root.findAllByType('TextInput' as any)[0].props.onChangeText('9876543210');
    });
    await act(async () => {
      await findButtonByTitle(renderer.root, 'Send OTP to Link Phone')!.props.onPress();
    });
    expect(readAllText(renderer.root)).toContain('Verify & Link Phone');

    const editLink = renderer.root
      .findAllByType('Text' as any)
      .find((t) => t.props.children === 'Edit');
    expect(editLink).toBeDefined();
    act(() => {
      editLink!.props.onPress();
    });

    expect(readAllText(renderer.root)).toContain('Link Phone Number');
    expect(readAllText(renderer.root)).not.toContain('Welcome to Fleet24');

    act(() => renderer.unmount());
  });
});
