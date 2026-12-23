import React, { useState } from 'react';
import { Animated, KeyboardAvoidingView, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ApiError } from '../api/client';
import { IS_MOCK_LOGIN_ENABLED } from '../api/mockData';
import { riderApi } from '../api/riderApi';
import { PushIn } from '../components/motion/PushIn';
import { Button } from '../components/ui/Button';
import { CODE_LENGTH, CodeInput } from '../components/ui/CodeInput';
import { Field } from '../components/ui/Field';
import { useRiderAuth } from '../context/RiderAuthContext';
import { useBackPress } from '../hooks/useBackPress';
import { useSecondsLeft } from '../hooks/useSecondsLeft';
import { useShake } from '../hooks/useShake';
import { appStyles } from '../theme/appStyles';
import { borderRadius, colors, spacing } from '../theme/tokens';

export const RiderLoginScreen: React.FC = () => {
  const { loginWithMock, loginWithOtp } = useRiderAuth();
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [hasMoved, setHasMoved] = useState(false);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  /** The number that has a code, and when the server allows another one. */
  const [sent, setSent] = useState({ phone: '', resendAt: 0 });
  const secondsLeft = useSecondsLeft(sent.resendAt);
  const { shake, shakeStyle } = useShake();

  const goTo = (next: 'phone' | 'code') => {
    setCode('');
    setError(null);
    setHasMoved(true);
    setStep(next);
  };

  useBackPress(() => {
    if (step === 'phone') return false;
    if (!isLoading) goTo('phone');
    return true;
  });

  const sendCode = async () => {
    if (isLoading) return;
    setError(null);
    if (phone.length !== 10) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }
    // Back to the same number too soon: the code already sent still works, and the server refuses a new one.
    if (step === 'phone' && sent.phone === phone && secondsLeft > 0) {
      goTo('code');
      return;
    }
    setIsLoading(true);
    try {
      const reply = await riderApi.requestOtp(`+91${phone}`);
      setSent({ phone, resendAt: Date.now() + (reply?.cooldownSeconds ?? 0) * 1000 });
      if (step === 'phone') goTo('code');
      else setCode('');
    } catch (err: any) {
      setError(err?.message || 'Could not send the code. Check your internet and try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const verify = async (value: string) => {
    if (isLoading) return;
    if (value.length < CODE_LENGTH) {
      setError('Please enter the 6-digit verification code.');
      return;
    }
    setError(null);
    setIsLoading(true);
    try {
      await loginWithOtp(`+91${phone}`, value);
    } catch (err: any) {
      setError(err?.message || 'Incorrect verification code. Please check.');
      shake();
      // A refused code has to be typed again; a lost connection does not.
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) setCode('');
    } finally {
      setIsLoading(false);
    }
  };

  const changeCode = (value: string) => {
    // Ignored rather than locked: locking the field would close the keyboard on every wrong code.
    if (isLoading) return;
    setError(null);
    setCode(value);
    if (value.length === CODE_LENGTH && code.length < CODE_LENGTH) void verify(value);
  };

  const openPreview = async () => {
    if (isLoading) return;
    setError(null);
    setIsLoading(true);
    try {
      await loginWithMock(phone || '9888847327');
    } catch {
      setError('Could not open offline preview.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.frame} behavior="padding">
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.hero}>
            <View style={styles.brand}>
              <Text style={styles.wordmark}>Fleet24<Text style={styles.dot}> •</Text></Text>
              <Text style={styles.partner}>Delivery partner</Text>
            </View>
            <Text accessibilityRole="header" style={styles.heading}>Sign in as a rider</Text>
          </View>

          <PushIn key={step} direction={!hasMoved ? 'none' : step === 'code' ? 'forward' : 'back'}>
            {step === 'phone' ? (
              <View style={styles.form}>
                <Field label="Your registered mobile number" accessibilityLabel="Mobile number" prefix="+91" large value={phone} error={error}
                  onChangeText={(value) => {
                    setError(null);
                    setPhone(value.replace(/\D/g, ''));
                  }}
                  keyboardType="phone-pad" autoComplete="tel-national" maxLength={10} editable={!isLoading} onSubmitEditing={sendCode} />
                <Button title="Continue" height={64} loading={isLoading} onPress={sendCode} />
                {IS_MOCK_LOGIN_ENABLED && (
                  <TouchableOpacity accessibilityRole="button" style={styles.link} disabled={isLoading} onPress={openPreview}>
                    <Text style={styles.linkText}>Open offline preview</Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : (
              <View style={styles.form}>
                <View>
                  <Text style={styles.label}>Enter the code sent to +91{'\u00A0'}{phone}</Text>
                  <TouchableOpacity accessibilityRole="button" style={styles.link} disabled={isLoading} onPress={() => goTo('phone')}>
                    <Text style={styles.linkText}>Change number</Text>
                  </TouchableOpacity>
                </View>
                <Animated.View style={shakeStyle}>
                  <CodeInput value={code} onChange={changeCode} hasError={!!error} />
                </Animated.View>
                {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
                <Button title="Verify and sign in" height={64} loading={isLoading} onPress={() => verify(code)} />
                {secondsLeft > 0 ? (
                  <Text style={styles.resend}>No code yet? Send again in {secondsLeft} s</Text>
                ) : (
                  <TouchableOpacity accessibilityRole="button" style={[styles.link, styles.resendLink]} disabled={isLoading} onPress={sendCode}>
                    <Text style={styles.linkText}>Send the code again</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </PushIn>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = appStyles({
  safe: { flex: 1, backgroundColor: colors.background },
  frame: { flex: 1 },
  content: { flexGrow: 1, width: '100%', maxWidth: 520, alignSelf: 'center', padding: spacing.lg, gap: spacing.xxl },
  // Short on purpose: the field and its button must stay above the keyboard.
  hero: { padding: spacing.xl, borderRadius: borderRadius.xl, backgroundColor: colors.primaryDark },
  brand: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  wordmark: { fontSize: 26, lineHeight: 32, fontWeight: '800', letterSpacing: -0.8, color: colors.textWhite },
  dot: { fontSize: 20, color: colors.limeAccent },
  partner: { overflow: 'hidden', paddingHorizontal: 10, paddingVertical: 4, borderRadius: borderRadius.full, fontSize: 14, lineHeight: 20, fontWeight: '800', color: colors.primaryDark, backgroundColor: colors.limeAccent },
  heading: { fontFamily: 'InstrumentSerifItalic', fontSize: 42, lineHeight: 46, color: colors.textWhite, marginTop: spacing.xl },
  form: { gap: spacing.lg },
  label: { fontSize: 18, lineHeight: 25, fontWeight: '600', color: colors.textPrimary },
  error: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.error },
  link: { minHeight: 48, alignSelf: 'flex-start', justifyContent: 'center' },
  linkText: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.primary, textDecorationLine: 'underline' },
  resend: { minHeight: 48, paddingVertical: 13, fontSize: 16, lineHeight: 22, color: colors.textSecondary, textAlign: 'center' },
  resendLink: { alignSelf: 'center' },
});
