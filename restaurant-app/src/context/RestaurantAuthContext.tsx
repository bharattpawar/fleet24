import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { Alert, AppState } from 'react-native';
import { authStorage } from '../api/storage';
import { restaurantApi } from '../api/restaurantApi';
import { setAuthFailureListener, resetAuthFailureState, attemptTokenRefresh } from '../api/client';
import { onboardingApi, MyApplication } from '../api/onboardingApi';
import type { ApplicationStatus } from '../utils/restaurantOnboarding';
import { disconnectRestaurantSocket } from '../api/restaurantSocket';
import { restaurantNotificationService } from '../services/restaurantNotificationService';
import { StaffUser, OperatingOutlet } from '../types';
import { resolvePermissions, RestaurantPermissions } from '../utils/permissions';

import type { PartnerVertical } from '../utils/partnerWording';

interface RestaurantAuthContextType {
  isAuthenticated: boolean;
  isLoading: boolean;
  /** A login is saved, but the server could not be reached yet to confirm it. */
  isReconnecting: boolean;
  /** Tries the saved login again now. */
  reconnect: () => Promise<void>;
  staffUser: StaffUser | null;
  outlets: OperatingOutlet[];
  activeOutlet: OperatingOutlet | null;
  /** Restaurant or grocery shop; decides the wording, known even before an outlet is chosen. */
  vertical: PartnerVertical;
  permissions: RestaurantPermissions;
  setActiveOutlet: (outlet: OperatingOutlet) => Promise<void>;
  requestOtp: (phone: string) => Promise<{ cooldownSeconds: number; expiresInSeconds: number }>;
  verifyOtp: (phone: string, otp: string) => Promise<void>;
  refreshProfile: () => Promise<void>;
  toggleOrderAcceptance: (isAccepting: boolean, targetOutletId?: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Self-registration state: none = show the form; pending/rejected/suspended = status screen; approved = app. */
  applicationStatus: ApplicationStatus | null;
  myApplication: MyApplication | null;
  /** Re-checks the application (used by the waiting screen); loads the kitchen once approved. */
  checkApplication: () => Promise<ApplicationStatus>;
  submitApplication: (payload: Record<string, unknown>) => Promise<void>;
}

const RECONNECT_INTERVAL_MS = 5000;
const NO_ACCESS = 'This account does not have restaurant access.';

const RestaurantAuthContext = createContext<RestaurantAuthContextType | undefined>(undefined);

export const RestaurantAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isReconnecting, setIsReconnecting] = useState<boolean>(false);
  const isTryingRef = useRef(false);
  const [staffUser, setStaffUser] = useState<StaffUser | null>(null);
  const [outlets, setOutlets] = useState<OperatingOutlet[]>([]);
  const [activeOutlet, setActiveOutletState] = useState<OperatingOutlet | null>(null);
  const [myApplication, setMyApplication] = useState<MyApplication | null>(null);
  const applicationStatus = myApplication?.status ?? null;

  /**
   * Centralized complete logout cleanup
   */
  const logout = useCallback(async () => {
    await restaurantNotificationService.unregisterPushNotifications().catch(() => {});
    try {
      await authStorage.clear();
    } catch {
      // Storage clear failure non-blocking
    }
    disconnectRestaurantSocket();
    setIsAuthenticated(false);
    setIsReconnecting(false);
    setStaffUser(null);
    setOutlets([]);
    setActiveOutletState(null);
    setMyApplication(null);
  }, []);

  /**
   * Fetch authenticated restaurant profile and resolve active outlet
   */
  const loadProfile = useCallback(async (): Promise<boolean> => {
    try {
      const res: any = await restaurantApi.getProfile();
      const rawStaff = res?.staff || res?.staffUser;
      const rawOutlets: any[] = res?.authorizedOutlets || res?.outlets || [];

      if (!rawStaff && rawOutlets.length === 0) {
        return false;
      }

      if (rawStaff) {
        setStaffUser({
          id: rawStaff.id,
          phone: rawStaff.phone || '',
          fullName: rawStaff.name || rawStaff.fullName || null,
          email: rawStaff.email || null,
          roles: Array.isArray(rawStaff.roles) ? rawStaff.roles : ['restaurant_staff'],
          designation: rawStaff.designation || (rawStaff.isOwner ? 'Owner' : 'Staff Member'),
          resolvedRole: rawStaff.resolvedRole || (rawStaff.isOwner ? 'owner' : 'staff'),
          restaurantName: rawStaff.restaurantName || 'Fleet24 Kitchen',
          isOwner: Boolean(rawStaff.isOwner),
        });
      }

      const formattedOutlets: OperatingOutlet[] = rawOutlets.map((o: any) => ({
        id: o.id || o.outletId,
        vertical: o.vertical === 'grocery' ? 'grocery' : 'restaurant',
        restaurantId: o.restaurantId || o.restaurant?.id,
        restaurantName: o.restaurantName || o.restaurant?.name || rawStaff?.restaurantName || 'Fleet24 Kitchen',
        restaurantSlug: o.restaurantSlug || o.restaurant?.slug || '',
        name: o.name || o.outletName || 'Main Kitchen',
        phone: o.phone || '',
        address: o.address || '',
        latitude: o.latitude ? parseFloat(o.latitude) : 0,
        longitude: o.longitude ? parseFloat(o.longitude) : 0,
        deliveryRadiusKm: o.deliveryRadiusKm ? parseFloat(o.deliveryRadiusKm) : 3,
        isActive: Boolean(o.isActive !== false),
        isAcceptingOrders: Boolean(o.isAcceptingOrders),
        role: o.role || 'staff',
        designation: o.designation,
        operatingHours: o.operatingHours || [],
      }));

      setOutlets(formattedOutlets);

      // Resolve active outlet with persistent storage validation
      const savedOutletId = await authStorage.getActiveOutletId();
      let selected = formattedOutlets.find((o) => o.id === savedOutletId);

      if (!selected) {
        if (formattedOutlets.length === 1) {
          selected = formattedOutlets[0];
          await authStorage.setActiveOutletId(selected.id);
        } else if (formattedOutlets.length > 1) {
          selected = formattedOutlets.find((o) => o.isActive) || formattedOutlets[0];
          if (selected) {
            await authStorage.setActiveOutletId(selected.id);
          }
        }
      }

      setActiveOutletState(selected || null);
      return true;
    } catch (err: any) {
      console.warn('[RestaurantAuthContext] Failed to load profile:', err?.message);
      throw err;
    }
  }, []);

  /**
   * Where this account stands: no restaurant yet, under review, rejected, or approved.
   * Approved (or a restaurant set up by admin) loads the kitchen profile as before.
   */
  const checkApplication = useCallback(async (): Promise<ApplicationStatus> => {
    const mine = await onboardingApi.getMyApplication();
    if (mine.status === 'approved') {
      if (!(await loadProfile())) throw new Error(NO_ACCESS);
    }
    setMyApplication(mine);
    return mine.status;
  }, [loadProfile]);

  /**
   * Initialize session restoration on mount
   */
  const initAuth = useCallback(async () => {
    try {
      const token = await authStorage.getAccessToken();
      if (!token) {
        setIsAuthenticated(false);
        setIsLoading(false);
        return;
      }

      await checkApplication();
      setIsAuthenticated(true);
      setIsReconnecting(false);
    } catch (err: any) {
      const isAuthError =
        err?.message?.includes('expired') ||
        err?.message?.includes('401') ||
        err?.message?.includes('Unauthorized') ||
        err?.message?.includes('session has expired');

      if (isAuthError) {
        await logout();
      } else {
        console.warn('[RestaurantAuthContext] Network or transient error during session restoration:', err?.message);
        setIsReconnecting(err?.message !== NO_ACCESS);
      }
    } finally {
      setIsLoading(false);
    }
  }, [checkApplication, logout]);

  const reconnect = useCallback(async () => {
    if (isTryingRef.current) return;
    isTryingRef.current = true;
    try {
      await initAuth();
    } finally {
      isTryingRef.current = false;
    }
  }, [initAuth]);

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

  // Setup single-flight auth failure listener
  useEffect(() => {
    setAuthFailureListener((reason) => {
      logout();
      if (reason === 'session_expired') {
        Alert.alert('Session Expired', 'Your session has expired. Please log in again.');
      }
    });

    initAuth();

    return () => {
      setAuthFailureListener(null);
    };
  }, [initAuth, logout]);

  useEffect(() => {
    if (isAuthenticated && applicationStatus === 'approved' && staffUser?.id) {
      restaurantNotificationService.registerForPushNotifications().catch(() => {});
    }
  }, [isAuthenticated, applicationStatus, staffUser?.id]);

  const setActiveOutlet = async (outlet: OperatingOutlet) => {
    setActiveOutletState(outlet);
    await authStorage.setActiveOutletId(outlet.id);
  };

  const requestOtp = async (phone: string) => {
    return restaurantApi.requestOtp(phone);
  };

  const verifyOtp = async (phone: string, otp: string) => {
    const res = await restaurantApi.verifyOtp(phone, otp);
    if (!res.tokens?.accessToken) throw new Error('Sign-in did not return an access token.');
    try {
      await authStorage.setTokens(res.tokens.accessToken, res.tokens.refreshToken);
      resetAuthFailureState();
      // New owners land on the registration form; existing restaurants open the kitchen.
      await checkApplication();
      setIsAuthenticated(true);
    } catch (error) {
      await logout();
      throw error;
    }
  };

  const refreshProfile = async () => {
    await loadProfile();
  };

  const submitApplication = async (payload: Record<string, unknown>) => {
    await onboardingApi.submitApplication(payload);
    // The restaurant_staff role was just added on the server: get a token that carries it.
    await attemptTokenRefresh();
    await checkApplication();
  };

  const toggleOrderAcceptance = async (isAccepting: boolean, targetOutletId?: string) => {
    const outletId = targetOutletId || activeOutlet?.id;
    if (!outletId) return;

    // Optimistic state update
    setActiveOutletState((prev) =>
      prev && prev.id === outletId ? { ...prev, isAcceptingOrders: isAccepting } : prev,
    );
    setOutlets((prev) =>
      prev.map((o) => (o.id === outletId ? { ...o, isAcceptingOrders: isAccepting } : o)),
    );

    try {
      const updated = await restaurantApi.updateOrderAcceptance(outletId, isAccepting);
      setActiveOutletState((prev) =>
        prev && prev.id === outletId ? { ...prev, isAcceptingOrders: updated.isAcceptingOrders } : prev,
      );
      setOutlets((prev) =>
        prev.map((o) => (o.id === outletId ? { ...o, isAcceptingOrders: updated.isAcceptingOrders } : o)),
      );
    } catch (err: any) {
      // Revert optimistic update on failure
      setActiveOutletState((prev) =>
        prev && prev.id === outletId ? { ...prev, isAcceptingOrders: !isAccepting } : prev,
      );
      setOutlets((prev) =>
        prev.map((o) => (o.id === outletId ? { ...o, isAcceptingOrders: !isAccepting } : o)),
      );
      Alert.alert('Status Update Failed', err?.message || 'Could not update order acceptance status.');
    }
  };

  const permissions = resolvePermissions(staffUser, activeOutlet);
  const vertical = activeOutlet?.vertical ?? outlets[0]?.vertical ?? myApplication?.vertical ?? 'restaurant';

  return (
    <RestaurantAuthContext.Provider
      value={{
        isAuthenticated,
        isLoading,
        isReconnecting,
        reconnect,
        staffUser,
        outlets,
        activeOutlet,
        vertical,
        permissions,
        setActiveOutlet,
        requestOtp,
        verifyOtp,
        refreshProfile,
        toggleOrderAcceptance,
        logout,
        applicationStatus,
        myApplication,
        checkApplication,
        submitApplication,
      }}
    >
      {children}
    </RestaurantAuthContext.Provider>
  );
};

export const useRestaurantAuth = (): RestaurantAuthContextType => {
  const context = useContext(RestaurantAuthContext);
  if (!context) {
    throw new Error('useRestaurantAuth must be used within a RestaurantAuthProvider');
  }
  return context;
};
