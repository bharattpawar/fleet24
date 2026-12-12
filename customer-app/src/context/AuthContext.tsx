import React, { createContext, useContext, useState, useEffect } from 'react';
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
  user: UserProfile | null;
  requestOtp: (phone: string) => Promise<{ cooldownSeconds: number; expiresInSeconds: number }>;
  verifyOtp: (phone: string, otp: string) => Promise<void>;
  requestLinkPhoneOtp: (phone: string) => Promise<{ cooldownSeconds: number; expiresInSeconds: number; linkToken: string }>;
  verifyLinkPhoneOtp: (phone: string, otp: string, linkToken: string) => Promise<UserProfile>;
  loginWithGoogle: (idToken: string) => Promise<{ isNewUser: boolean; needsPhoneVerification: boolean; user: UserProfile }>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const refreshProfile = async () => {
    if (USE_MOCK_DATA) {
      setUser(MOCK_USER_PROFILE);
      return;
    }
    // apiRequest refreshes an expired access token by itself. Only a real auth rejection signs
    // the user out; a network or server error must keep the saved session.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const profile = await apiRequest<UserProfile>('/auth/me');
        setUser(profile);
        return;
      } catch (err) {
        const status = err instanceof ApiError ? err.statusCode : 0;
        if (status === 401 || status === 403) {
          setUser(null);
          await authStorage.clearTokens();
          return;
        }
        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 2000 * (attempt + 1)));
        }
      }
    }
  };

  useEffect(() => {
    const init = async () => {
      if (USE_MOCK_DATA) {
        setUser(MOCK_USER_PROFILE);
        setIsLoading(false);
        return;
      }
      const token = await authStorage.getAccessToken();
      if (token) {
        await refreshProfile();
      }
      setIsLoading(false);
    };
    init();
    // The refresh token was rejected (expired, revoked, logged out elsewhere): sign out.
    return onSessionExpired(() => setUser(null));
  }, []);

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
    }
  };

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated: !!user,
        isLoading,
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
