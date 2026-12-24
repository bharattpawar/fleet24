import React, { createContext, useCallback, useContext, useRef, useState, useEffect } from 'react';
import { AppState } from 'react-native';
import { authStorage } from '../api/storage';
import { ApiError, apiRequest, onSessionExpired } from '../api/client';
import { USE_MOCK_DATA, MOCK_USER_PROFILE } from '../api/mockData';
import { customerNotificationService } from '../services/customerNotificationService';

export interface UserProfile {
  id: string;
  phone?: string | null;
  fullName: string;
  email?: string;
  roles: string[];
}

export interface GoogleAuthResponse {
  isNewUser: boolean;
  needsPhoneVerification: boolean;
  user: UserProfile;
  tokens: {
    accessToken: string;
    refreshToken: string;
  };
}

interface AuthContextType {
  isAuthenticated: boolean;
  isLoading: boolean;
  /** A login is saved, but the server could not be reached yet to confirm it. */
  isReconnecting: boolean;
  /** Tries the saved login again now. */
  reconnect: () => Promise<void>;
  user: UserProfile | null;
  requestOtp: (phone: string) => Promise<{ cooldownSeconds: number; expiresInSeconds: number }>;
  verifyOtp: (phone: string, otp: string) => Promise<void>;
  requestLinkPhoneOtp: (phone: string) => Promise<{ cooldownSeconds: number; expiresInSeconds: number; linkToken: string }>;
  verifyLinkPhoneOtp: (phone: string, otp: string, linkToken: string) => Promise<UserProfile>;
  loginWithGoogle: (idToken: string) => Promise<{ isNewUser: boolean; needsPhoneVerification: boolean; user: UserProfile }>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const RECONNECT_INTERVAL_MS = 5000;

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const isTryingRef = useRef(false);

  /** False when the server could not be reached, so nothing is known about the saved login. */
  const loadProfile = useCallback(async (attempts: number): Promise<boolean> => {
    if (USE_MOCK_DATA) {
      setUser(MOCK_USER_PROFILE);
      return true;
    }
    // apiRequest refreshes an expired access token by itself. Only a real auth rejection signs
    // the user out; a network or server error must keep the saved session.
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        const profile = await apiRequest<UserProfile>('/auth/me');
        setUser(profile);
        return true;
      } catch (err) {
        const status = err instanceof ApiError ? err.statusCode : 0;
        if (status === 401 || status === 403) {
          setUser(null);
          await authStorage.clearTokens();
          return true;
        }
        if (attempt < attempts - 1) {
          await new Promise((resolve) => setTimeout(resolve, 2000 * (attempt + 1)));
        }
      }
    }
    return false;
  }, []);

  const refreshProfile = async () => {
    await loadProfile(3);
  };

  const reconnect = useCallback(async () => {
    if (isTryingRef.current) return;
    isTryingRef.current = true;
    try {
      if (await loadProfile(1)) setIsReconnecting(false);
    } finally {
      isTryingRef.current = false;
    }
  }, [loadProfile]);

  // A saved login whose server cannot be reached is kept: try again every few seconds, and at once
  // when the app comes back to the front.
  useEffect(() => {
    if (!isReconnecting) return;
    const timer = setInterval(() => void reconnect(), RECONNECT_INTERVAL_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void reconnect();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [isReconnecting, reconnect]);

  useEffect(() => {
    const init = async () => {
      if (USE_MOCK_DATA) {
        setUser(MOCK_USER_PROFILE);
        setIsLoading(false);
        return;
      }
      const token = await authStorage.getAccessToken();
      if (token && !(await loadProfile(2))) setIsReconnecting(true);
      setIsLoading(false);
    };
    init();
    // The refresh token was rejected (expired, revoked, logged out elsewhere): sign out.
    return onSessionExpired(() => {
      setUser(null);
      setIsReconnecting(false);
    });
  }, [loadProfile]);

  useEffect(() => {
    if (user?.id && !USE_MOCK_DATA) {
      customerNotificationService.registerForPushNotifications(user.id).catch(() => {});
    }
  }, [user?.id]);

  const requestOtp = async (phone: string) => {
    if (USE_MOCK_DATA) {
      return { message: 'Mock OTP sent (use 123456)', cooldownSeconds: 30, expiresInSeconds: 300 };
    }
    return apiRequest<{ message: string; cooldownSeconds: number; expiresInSeconds: number }>(
      '/auth/otp/request',
      {
        method: 'POST',
        body: JSON.stringify({ phone }),
      },
    );
  };

  const verifyOtp = async (phone: string, otp: string) => {
    if (USE_MOCK_DATA) {
      const mockUser: UserProfile = {
        ...MOCK_USER_PROFILE,
        phone,
      };
      await authStorage.setTokens('mock_access_token_jwt', 'mock_refresh_token_jwt');
      setUser(mockUser);
      return;
    }

    const res = await apiRequest<{
      user: UserProfile;
      tokens: { accessToken: string; refreshToken: string };
    }>('/auth/otp/verify', {
      method: 'POST',
      body: JSON.stringify({ phone, otp }),
    });

    await authStorage.setTokens(res.tokens.accessToken, res.tokens.refreshToken);
    setUser(res.user);
  };

  const requestLinkPhoneOtp = async (phone: string) => {
    if (USE_MOCK_DATA) {
      return {
        message: 'Mock OTP sent (use 123456)',
        cooldownSeconds: 30,
        expiresInSeconds: 300,
        linkToken: 'mock_phone_link_token',
      };
    }
    return apiRequest<{
      message: string;
      cooldownSeconds: number;
      expiresInSeconds: number;
      linkToken: string;
    }>('/auth/phone/link/request', {
      method: 'POST',
      body: JSON.stringify({ phone }),
    });
  };

  const verifyLinkPhoneOtp = async (phone: string, otp: string, linkToken: string) => {
    if (USE_MOCK_DATA) {
      const updatedUser: UserProfile = {
        ...(user ?? MOCK_USER_PROFILE),
        phone,
      };
      setUser(updatedUser);
      return updatedUser;
    }

    const res = await apiRequest<{
      user: UserProfile;
      tokens: { accessToken: string; refreshToken: string };
    }>('/auth/phone/link/verify', {
      method: 'POST',
      body: JSON.stringify({ phone, otp, linkToken }),
    });

    await authStorage.setTokens(res.tokens.accessToken, res.tokens.refreshToken);
    setUser(res.user);
    return res.user;
  };

  const loginWithGoogle = async (idToken: string) => {
    if (USE_MOCK_DATA) {
      const mockGoogleUser: UserProfile = {
        id: 'usr-google-aarav',
        fullName: 'Aarav Sharma (Google)',
        email: 'aarav.sharma@student.gbu.ac.in',
        phone: '9876543210',
        roles: ['customer'],
      };
      await authStorage.setTokens('mock_google_access_token', 'mock_google_refresh_token');
      setUser(mockGoogleUser);
      return {
        isNewUser: false,
        needsPhoneVerification: false,
        user: mockGoogleUser,
      };
    }

    const res = await apiRequest<GoogleAuthResponse>('/auth/google', {
      method: 'POST',
      body: JSON.stringify({ idToken }),
    });

    await authStorage.setTokens(res.tokens.accessToken, res.tokens.refreshToken);
    setUser(res.user);
    return {
      isNewUser: res.isNewUser,
      needsPhoneVerification: res.needsPhoneVerification,
      user: res.user,
    };
  };

  const logout = async () => {
    try {
      if (!USE_MOCK_DATA) {
        await customerNotificationService.unregisterPushNotifications().catch(() => {});
        await apiRequest('/auth/logout', { method: 'POST' });
      }
    } catch {
      // Ignore network errors on logout
    } finally {
      await authStorage.clearTokens();
      setUser(null);
      setIsReconnecting(false);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated: !!user,
        isLoading,
        isReconnecting,
        reconnect,
        user,
        requestOtp,
        verifyOtp,
        requestLinkPhoneOtp,
        verifyLinkPhoneOtp,
        loginWithGoogle,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
