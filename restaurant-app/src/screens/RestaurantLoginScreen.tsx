import { canVerifyOtp, countdown, otpDeadlines, secondsRemaining } from '../utils/otp';
import React, { useEffect, useState } from 'react';
import { BackHandler, View, Text, TextInput, KeyboardAvoidingView, Platform, useWindowDimensions, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { borderRadius, colors, spacing } from '../theme/tokens';
import { useRestaurantAuth } from '../context/RestaurantAuthContext';
import { Button } from '../components/ui/Button';
import { CodeInput } from '../components/ui/CodeInput';
import { FieldShell } from '../components/ui/Field';
import { appStyles } from '../theme/appStyles';

export const RestaurantLoginScreen: React.FC = () => {
  const { requestOtp, verifyOtp } = useRestaurantAuth();
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [challenge, setChallenge] = useState<({ phone: string } & ReturnType<typeof otpDeadlines>) | null>(null);
  const [now, setNow] = useState(Date.now);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const devAuth = __DEV__ && process.env.EXPO_PUBLIC_DEV_AUTH_BYPASS === 'true';

  useEffect(() => {
    if (!challenge) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [challenge]);

  const sendCode = async () => {
    if (isLoading || (challenge && secondsRemaining(challenge.resendAt, Date.now()) > 0)) return;
    setError(null);
    if (!challenge && !(/^[6-9]\d{9}$/.test(phone) || (devAuth && /^\d{10}$/.test(phone)))) {
      setError('Enter a valid 10-digit mobile number.');
      return;
    }

    const targetPhone = challenge?.phone ?? `+91${phone}`;
    setIsLoading(true);
    try {
      const response = await requestOtp(targetPhone);
      const issuedAt = Date.now();
      setNow(issuedAt);
      setChallenge({ phone: targetPhone, ...otpDeadlines(response, issuedAt) });
      setOtp('');
      if (devAuth && !challenge) await verifyOtp(targetPhone, '123456');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not send the verification code.');
    } finally {
      setIsLoading(false);
    }
  };

  const verifyCode = async () => {
    if (isLoading || !challenge || !canVerifyOtp(otp, challenge.expiresAt, Date.now())) return;
    setIsLoading(true);
    setError(null);
    try {
      await verifyOtp(challenge.phone, otp);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not verify the code.');
    } finally {
      setIsLoading(false);
    }
  };

  const resendIn = challenge ? secondsRemaining(challenge.resendAt, now) : 0;
  const expiresIn = challenge ? secondsRemaining(challenge.expiresAt, now) : 0;
  const submitDisabled = isLoading || (challenge !== null && !canVerifyOtp(otp, challenge.expiresAt, now));
  const submit = challenge ? verifyCode : sendCode;
  const { width } = useWindowDimensions();
  const wide = width >= 800;

  const changeNumber = () => {
    setChallenge(null);
    setOtp('');
    setError(null);
  };

  // Android back on the code goes back to the number.
  useEffect(() => {
    if (!challenge) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!isLoading) changeNumber();
      return true;
    });
    return () => back.remove();
  }, [challenge, isLoading]);

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[styles.scroll, wide && styles.scrollWide]} keyboardShouldPersistTaps="handled">
          <View style={[styles.layout, wide && styles.layoutWide]}>
            <View style={[styles.hero, wide && styles.pane]}>
              <Text style={styles.wordmark}>Fleet24<Text style={styles.dot}> •</Text></Text>
              <Text style={styles.partner}>For restaurants and grocery shops</Text>
            </View>
            <View style={[styles.form, wide && styles.pane]}>
              <Text accessibilityRole="header" style={styles.title}>{challenge ? 'Enter the code' : 'Sign in or register'}</Text>
              {challenge ? (
                <>
                  <Text style={styles.intro}>We sent a 6-digit code to {challenge.phone}.</Text>
                  <FieldShell
                    error={error ?? (expiresIn > 0 ? undefined : 'This code is too old. Send a new one.')}
                    hint={`The code works for ${countdown(expiresIn)} more`}
                  >
                    <CodeInput
                      label="6-digit code"
                      value={otp}
                      onChange={(value) => {
                        setOtp(value);
                        setError(null);
                      }}
                      onSubmit={verifyCode}
                      disabled={isLoading || expiresIn <= 0}
                      wrong={Boolean(error)}
                    />
                  </FieldShell>
                </>
              ) : (
                <FieldShell label="Mobile number" error={error ?? undefined} hint="We will send you a code.">
                  <View style={[styles.field, Boolean(error) && styles.fieldWrong]}>
                    <Text style={styles.prefix}>+91</Text>
                    <TextInput
                      accessibilityLabel="Mobile number"
                      style={styles.input}
                      value={phone}
                      onChangeText={value => {
                        setError(null);
                        setPhone(value.replace(/\D/g, ''));
                      }}
                      keyboardType="phone-pad"
                      autoComplete="tel-national"
                      editable={!isLoading}
                      maxLength={10}
                      onSubmitEditing={sendCode}
                    />
                  </View>
                </FieldShell>
              )}
              <Button title={challenge ? 'Sign in' : 'Send code'} loading={isLoading} disabled={submitDisabled} onPress={submit} />
              {challenge && (
                <View style={styles.links}>
                  <Button title={resendIn > 0 ? `Send again in ${countdown(resendIn)}` : 'Send a new code'} variant="quiet" disabled={isLoading || resendIn > 0} onPress={sendCode} />
                  <Button title="Change number" variant="quiet" disabled={isLoading} onPress={changeNumber} />
                </View>
              )}
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = appStyles({
  screen: { flex: 1, backgroundColor: colors.background },
  scroll: { flexGrow: 1, padding: spacing.lg },
  scrollWide: { justifyContent: 'center', padding: spacing.xxxl },
  layout: { width: '100%', maxWidth: 460, alignSelf: 'center', gap: spacing.lg },
  layoutWide: { maxWidth: 960, flexDirection: 'row', alignItems: 'stretch' },
  pane: { flexGrow: 1, flexBasis: 0, minHeight: 360, justifyContent: 'center', padding: spacing.xxxl },
  hero: { padding: spacing.xxl, borderRadius: borderRadius.xl, backgroundColor: colors.surfaceDark },
  wordmark: { color: colors.textWhite, fontSize: 30, lineHeight: 38, fontWeight: '900' },
  dot: { color: colors.limeAccent, fontSize: 22 },
  partner: { color: colors.onPrimaryMuted, fontSize: 15, lineHeight: 21 },
  form: { gap: spacing.lg, padding: spacing.xl, borderRadius: borderRadius.xl, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  title: { color: colors.textPrimary, fontSize: 22, lineHeight: 28, fontWeight: '800' },
  intro: { color: colors.textSecondary, fontSize: 15, lineHeight: 21 },
  field: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.controlBorder, borderRadius: borderRadius.md, backgroundColor: colors.surface },
  fieldWrong: { borderColor: colors.rejected },
  prefix: { color: colors.textPrimary, fontSize: 16, fontWeight: '600', paddingLeft: spacing.md },
  input: { flex: 1, minWidth: 0, minHeight: 50, paddingHorizontal: spacing.sm, fontSize: 16, color: colors.textPrimary, borderRadius: borderRadius.md },
  // Pulled out by the buttons' own padding, so their words line up with the form.
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginHorizontal: -spacing.md },
});
