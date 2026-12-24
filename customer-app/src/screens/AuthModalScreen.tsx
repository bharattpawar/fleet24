import { appStyles } from '../theme/appStyles';
import { Wordmark } from '../components/brand/BrandArt';
import { signInWithGoogleNative } from '../auth/googleSignIn';
import { isDevAuthBypassEnabled } from '../utils/devAuth';
import Constants from 'expo-constants';
import { useServiceAreas } from '../context/DeliveryLocationContext';
import React, { useState, useEffect, useEffectEvent, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Animated,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import * as AuthSession from 'expo-auth-session';
import { colors, spacing, borderRadius } from '../theme/tokens';
import { motion, useReducedMotion } from '../theme/motion';
import { useShake } from '../hooks/useShake';
import { success } from '../utils/haptics';
import { OtpBoxes, OTP_LENGTH } from '../components/OtpBoxes';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '../components/Button';
import { useAuth } from '../context/AuthContext';
import { USE_MOCK_DATA } from '../api/mockData';
import { openPublicPage } from '../utils/publicPages';

// Ensure WebBrowser finishes auth redirects if invoked via web modal
WebBrowser.maybeCompleteAuthSession();

const googleConfig = Constants.expoConfig?.extra;
const isExpoGo = Platform.OS !== 'web' && Constants.appOwnership === 'expo';

const GOOGLE_DISCOVERY: AuthSession.DiscoveryDocument = {
  authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenEndpoint: 'https://oauth2.googleapis.com/token',
  revocationEndpoint: 'https://oauth2.googleapis.com/revoke',
};

const DEFAULT_REDIRECT_URI =
  Platform.OS === 'web'
    ? (typeof globalThis !== 'undefined' && 'location' in globalThis && (globalThis as any).location?.origin) ||
      'http://localhost:8081'
    : '';

interface AuthModalScreenProps {
  onClose: () => void;
  onSuccess: () => void;
}

export const AuthModalScreen: React.FC<AuthModalScreenProps> = ({ onClose, onSuccess }) => {
  // iOS uses Fleet24's own phone OTP login until an equivalent private login is available.
  const googleClientId: string | undefined = Platform.OS === 'ios' ? undefined : Platform.select({
    web: googleConfig?.googleWebClientId,
    android: googleConfig?.googleAndroidClientId,
  })?.trim();
  const serviceAreas = useServiceAreas();
  const { requestOtp, verifyOtp, requestLinkPhoneOtp, verifyLinkPhoneOtp, loginWithGoogle } = useAuth();
  const devAuthEnabled = isDevAuthBypassEnabled(__DEV__, process.env.EXPO_PUBLIC_DEV_AUTH_BYPASS);
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [step, setStep] = useState<'main' | 'otp' | 'linkPhone'>('main');
  const [otpFlow, setOtpFlow] = useState<'login' | 'linkPhone'>('login');
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const { shake, style: shaking } = useShake();
  /** The check that is running, so that typing the last digit and pressing the button send one request. */
  const checking = useRef<Promise<void> | null>(null);
  /** A code is sent on its own once; after a refusal the customer presses the button. */
  const sentOnItsOwn = useRef(false);

  const refuse = (message: string) => {
    setErrorMessage(message);
    shake();
  };

  const isCoolingDown = cooldown > 0;
  useEffect(() => {
    if (!isCoolingDown) return;
    const timer = setInterval(() => setCooldown((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => clearInterval(timer);
  }, [isCoolingDown]);

  // Stable auth config with required OpenID Connect nonce to prevent render loops on web and native
  const [authConfig] = useState(
    () => ({
      clientId: googleClientId ?? '',
      scopes: ['openid', 'profile', 'email'],
      responseType: AuthSession.ResponseType.IdToken,
      usePKCE: false,
      redirectUri: DEFAULT_REDIRECT_URI,
      extraParams: {
        nonce: Math.random().toString(36).substring(2, 15),
      },
    }),
  );

  const [, response, promptAsync] = AuthSession.useAuthRequest(
    authConfig,
    Platform.OS === 'web' && googleClientId ? GOOGLE_DISCOVERY : null,
  );

  const completeGoogleSignIn = async (idToken: string) => {
    try {
      setIsGoogleLoading(true);
      setErrorMessage(null);
      const result = await loginWithGoogle(idToken);
      if (result.needsPhoneVerification) {
        setOtpFlow('linkPhone');
        setLinkToken(null);
        setOtp('');
        setStep('linkPhone');
      } else {
        onSuccess();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google authentication failed';
      setErrorMessage(msg);
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleGoogleToken = useEffectEvent(completeGoogleSignIn);

  // Handle incoming OAuth response
  useEffect(() => {
    void Promise.resolve().then(() => {
      if (response?.type === 'success' && response.params?.id_token) {
        handleGoogleToken(response.params.id_token);
      } else if (response?.type === 'error') {
        setIsGoogleLoading(false);
        const msg = response.error?.message || 'Failed to authenticate with Google';
        setErrorMessage(msg);
      } else if (response?.type === 'dismiss' || response?.type === 'cancel') {
        setIsGoogleLoading(false);
      }
    });
  }, [response]);

  const handleTriggerGoogleAuth = async () => {
    if (!googleClientId) return;
    if (USE_MOCK_DATA) {
      // In mock mode, emulate instantaneous smooth Google login
      setIsGoogleLoading(true);
      setTimeout(async () => {
        try {
          await loginWithGoogle('mock-google-id-token');
          setIsGoogleLoading(false);
          onSuccess();
        } catch {
          setIsGoogleLoading(false);
        }
      }, 500);
      return;
    }

    try {
      setIsGoogleLoading(true);
      setErrorMessage(null);

      if (Platform.OS !== 'web') {
        const idToken = await signInWithGoogleNative();
        if (idToken) await completeGoogleSignIn(idToken);
        else setIsGoogleLoading(false);
      } else {
        const res = await promptAsync();
        if (res.type !== 'success') setIsGoogleLoading(false);
      }
    } catch (err: unknown) {
      setIsGoogleLoading(false);
      const msg = err instanceof Error ? err.message : 'Could not launch Google Sign-In';
      setErrorMessage(msg);
    }
  };

  /**
   * One-Tap Quick Demo Customer Login
   * Instantly authenticates as verified Demo Customer with bypass 123456
   */
  const handleQuickDemoLogin = async () => {
    if (!devAuthEnabled || phone.length !== 10) return;
    const targetPhone = `+91${phone}`;
    setIsLoading(true);
    setErrorMessage(null);
    try {
      try {
        await requestOtp(targetPhone);
      } catch {
        // Cooldown or existing challenge is acceptable
      }
      await verifyOtp(targetPhone, '123456');
      onSuccess();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Demo customer login failed';
      setErrorMessage(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSendOtp = async (mode: 'login' | 'linkPhone') => {
    const digits = phone.replace(/[^0-9]/g, '');
    const cleaned = digits.length >= 10 ? digits.slice(-10) : digits;

    if (cleaned.length !== 10) {
      refuse('Please enter a valid 10-digit mobile number.');
      return;
    }

    try {
      setIsLoading(true);
      setErrorMessage(null);
      setOtpFlow(mode);
      if (mode === 'linkPhone') {
        const res = await requestLinkPhoneOtp(cleaned);
        setLinkToken(res.linkToken);
        setCooldown(res.cooldownSeconds || 60);
      } else {
        setLinkToken(null);
        const res = await requestOtp(cleaned);
        setCooldown(res.cooldownSeconds || 60);
      }
      setOtp('');
      sentOnItsOwn.current = false;
      setStep('otp');
    } catch (err: unknown) {
      refuse(err instanceof Error ? err.message : 'Failed to send OTP');
    } finally {
      setIsLoading(false);
    }
  };

  const verify = async (code: string) => {
    const cleanOtp = code.trim();
    if (cleanOtp.length !== OTP_LENGTH) {
      refuse('Please enter the 6-digit verification code.');
      return;
    }

    try {
      setIsLoading(true);
      setErrorMessage(null);
      const digits = phone.replace(/[^0-9]/g, '');
      const cleaned = digits.length >= 10 ? digits.slice(-10) : digits;
      if (otpFlow === 'linkPhone') {
        if (!linkToken) {
          throw new Error('Verification session expired. Please request a new OTP.');
        }
        await verifyLinkPhoneOtp(cleaned, cleanOtp, linkToken);
      } else {
        await verifyOtp(cleaned, cleanOtp);
      }
      success();
      onSuccess();
    } catch (err: unknown) {
      refuse(err instanceof Error ? err.message : 'Invalid code');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyOtp = (code = otp) => {
    checking.current ??= verify(code).finally(() => { checking.current = null; });
    return checking.current;
  };

  const handleOtpChange = (text: string) => {
    const code = text.replace(/[^0-9]/g, '').slice(0, OTP_LENGTH);
    setOtp(code);
    setErrorMessage(null);
    if (code.length === OTP_LENGTH && !sentOnItsOwn.current) {
      sentOnItsOwn.current = true;
      void handleVerifyOtp(code);
    }
  };

  const phoneField = (autoFocus: boolean) => (
    <Animated.View style={[styles.phone, errorMessage ? styles.fieldWrong : null, shaking]}>
      <Text style={styles.code}>+91</Text>
      <TextInput
        placeholder="10-digit mobile number"
        placeholderTextColor={colors.textMuted}
        accessibilityLabel="Mobile number"
        keyboardType="phone-pad"
        autoComplete="tel"
        maxLength={14}
        value={phone}
        onChangeText={(text) => {
          const digits = text.replace(/[^0-9]/g, '');
          setPhone(digits.length > 10 ? digits.slice(-10) : digits);
          setErrorMessage(null);
        }}
        style={styles.input}
        autoFocus={autoFocus}
      />
    </Animated.View>
  );
  const problem = errorMessage ? <Text accessibilityRole="alert" style={styles.error}>{errorMessage}</Text> : null;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.container}
    >
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Wordmark size={26} />
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close sign in" onPress={onClose} style={styles.close} activeOpacity={0.7}>
            <Ionicons name="close" size={24} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>

        <Step key={step} still={step === 'main'}>
          {step === 'main' && (
            <>
              <Text accessibilityRole="header" style={styles.title}>Sign in to continue</Text>
              <Text style={styles.subtitle}>We use your number for your orders and so the rider can reach you in {serviceAreas}.</Text>

              {phoneField(false)}
              {problem}
              <Button title="Send Verification Code" onPress={() => handleSendOtp('login')} loading={isLoading} disabled={isGoogleLoading} style={styles.main} />

              {/* Quick Demo Customer Sign-In (1-Tap Fast Testing) — development builds only */}
              {devAuthEnabled && (
                <Button title="Quick demo login (development only)" variant="quiet" onPress={handleQuickDemoLogin} disabled={isLoading || isGoogleLoading || phone.length !== 10} />
              )}

              {googleClientId && !isExpoGo && (
                <>
                  <View style={styles.or}>
                    <View style={styles.orLine} />
                    <Text style={styles.orText}>or</Text>
                    <View style={styles.orLine} />
                  </View>
                  <TouchableOpacity style={styles.google} onPress={handleTriggerGoogleAuth} disabled={isGoogleLoading || isLoading} accessibilityRole="button" activeOpacity={0.85}>
                    {isGoogleLoading ? (
                      <ActivityIndicator size="small" color={colors.textPrimary} />
                    ) : (
                      <>
                        <Ionicons name="logo-google" size={18} color={GOOGLE_RED} />
                        <Text style={styles.googleText}>Continue with Google</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </>
              )}

              {googleClientId && isExpoGo && (
                <Text style={styles.expoGo}>Google sign-in needs the installed Fleet24 app. In Expo Go, use your phone number.</Text>
              )}

              <Text style={styles.terms}>
                By continuing, you agree to Fleet24{' '}
                <Text accessibilityRole="link" onPress={() => void openPublicPage('terms')} style={styles.link}>Terms of Service</Text> and{' '}
                <Text accessibilityRole="link" onPress={() => void openPublicPage('privacy')} style={styles.link}>Privacy Policy</Text>.
              </Text>
            </>
          )}

          {step === 'linkPhone' && (
            <>
              <Text accessibilityRole="header" style={styles.title}>Link Phone Number</Text>
              <Text style={styles.subtitle}>
                Riders and restaurants need a mobile number to contact you regarding deliveries in {serviceAreas}.
              </Text>
              {phoneField(true)}
              {problem}
              <Button title="Send OTP to Link Phone" onPress={() => handleSendOtp('linkPhone')} loading={isLoading} style={styles.main} />
              <Button title="Skip for now" variant="quiet" onPress={() => onSuccess()} />
            </>
          )}

          {step === 'otp' && (
            <>
              <Text accessibilityRole="header" style={styles.title}>{otpFlow === 'linkPhone' ? 'Verify & Link Phone' : 'Enter 6-digit code'}</Text>
              <Text style={styles.subtitle}>
                Code sent to +91 {phone}.{' '}
                <Text
                  accessibilityRole="link"
                  style={styles.link}
                  onPress={() => {
                    setErrorMessage(null);
                    setOtp('');
                    setStep(otpFlow === 'linkPhone' ? 'linkPhone' : 'main');
                  }}
                >
                  Edit
                </Text>
              </Text>

              <Animated.View style={shaking}>
                <OtpBoxes value={otp} onChange={handleOtpChange} wrong={!!errorMessage} />
              </Animated.View>
              {problem}

              {/* Quick Autofill Dev Code Button — development builds only */}
              {devAuthEnabled && <Button title="Fill the test code (development only)" variant="quiet" onPress={() => setOtp('123456')} />}

              <Button title="Verify & Continue" onPress={() => handleVerifyOtp()} loading={isLoading} style={styles.main} />

              <TouchableOpacity
                onPress={() => handleSendOtp(otpFlow)}
                disabled={isLoading || isCoolingDown}
                accessibilityRole="button"
                accessibilityState={{ disabled: isLoading || isCoolingDown }}
                style={styles.resend}
              >
                <Text style={[styles.resendText, isCoolingDown && styles.resendWait]}>{isCoolingDown ? `Resend OTP in ${cooldown}s` : 'Resend OTP'}</Text>
              </TouchableOpacity>
            </>
          )}
        </Step>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

/** Each step comes in from the right. The first one is already there when the page opens. */
function Step({ still, children }: { still: boolean; children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(still ? 1 : 0));
  useEffect(() => {
    const animation = Animated.timing(progress, { toValue: 1, duration: motion.duration.push, easing: motion.easing.emphasized, useNativeDriver: motion.native });
    animation.start();
    return () => animation.stop();
  }, [progress]);
  return (
    <Animated.View
      style={[
        styles.content,
        { opacity: progress },
        !reduced && { transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [motion.distance.push, 0] }) }] },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** Google's own colour for its mark. */
const GOOGLE_RED = '#EA4335';

const styles = appStyles({
  container: { flex: 1, backgroundColor: colors.background },
  scroll: { flexGrow: 1, paddingBottom: spacing.xxl },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: spacing.xl, paddingRight: spacing.md, paddingVertical: spacing.md },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: spacing.xl, paddingTop: spacing.xl, width: '100%', maxWidth: 540, alignSelf: 'center' },
  title: { fontSize: 24, lineHeight: 30, fontWeight: '800', color: colors.textPrimary, letterSpacing: -0.4 },
  subtitle: { fontSize: 14, lineHeight: 20, color: colors.textSecondary, marginTop: spacing.xs, marginBottom: spacing.xxl },
  phone: { height: 56, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.controlBorder, borderRadius: borderRadius.md },
  fieldWrong: { borderColor: colors.error },
  code: { paddingHorizontal: spacing.lg, fontSize: 16, lineHeight: 22, fontWeight: '700', color: colors.textPrimary, borderRightWidth: 1, borderRightColor: colors.border },
  input: { flex: 1, height: 54, paddingHorizontal: spacing.md, fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  error: { marginTop: spacing.sm, fontSize: 14, lineHeight: 20, color: colors.error },
  main: { marginTop: spacing.lg },
  or: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginVertical: spacing.xl },
  orLine: { flex: 1, height: 1, backgroundColor: colors.border },
  orText: { fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  google: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.controlBorder, borderRadius: borderRadius.md },
  googleText: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.textPrimary },
  expoGo: { marginTop: spacing.lg, fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  terms: { marginTop: spacing.xl, fontSize: 12, lineHeight: 18, color: colors.textSecondary, textAlign: 'center' },
  link: { color: colors.primary, fontWeight: '700' },
  resend: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: spacing.sm },
  resendText: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.primary },
  resendWait: { color: colors.textSecondary },
});
