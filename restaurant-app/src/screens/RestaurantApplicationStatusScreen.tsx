import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, colors, spacing } from '../theme/tokens';
import { appStyles } from '../theme/appStyles';
import { OnboardingNotice, PartnerOnboarding } from '../components/onboarding/PartnerOnboarding';
import { Button } from '../components/ui/Button';
import { useRestaurantAuth } from '../context/RestaurantAuthContext';
import { partnerWording } from '../utils/partnerWording';

/** How often the waiting screen checks whether admin has approved the restaurant. */
export const APPROVAL_POLL_MS = 30_000;

interface Props {
  onEditApplication: () => void;
}

type StepState = 'done' | 'now' | 'problem' | 'later';

const STEP_LOOK: Record<StepState, { icon: keyof typeof Ionicons.glyphMap; color: string; background: string; word: string }> = {
  done: { icon: 'checkmark', color: colors.textWhite, background: colors.primary, word: 'Done' },
  now: { icon: 'time-outline', color: colors.warningText, background: colors.warningSurface, word: 'Now' },
  problem: { icon: 'alert', color: colors.rejectedDark, background: colors.errorSurface, word: 'Needs a change' },
  later: { icon: 'ellipse-outline', color: colors.textSecondary, background: colors.surfaceMuted, word: 'Next' },
};

/** Under review, rejected (with reason) or suspended. Opens the kitchen by itself once approved. */
export const RestaurantApplicationStatusScreen: React.FC<Props> = ({ onEditApplication }) => {
  const { myApplication, checkApplication, logout } = useRestaurantAuth();
  const words = partnerWording(myApplication?.vertical);
  const [isChecking, setIsChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [checkedOnce, setCheckedOnce] = useState(false);
  const status = myApplication?.status;
  const isPending = status === 'pending';

  useEffect(() => {
    if (!isPending) return;
    const timer = setInterval(() => {
      checkApplication().catch(() => {});
    }, APPROVAL_POLL_MS);
    return () => clearInterval(timer);
  }, [isPending, checkApplication]);

  const checkNow = async () => {
    if (isChecking) return;
    setIsChecking(true);
    setCheckError(null);
    try {
      await checkApplication();
      setCheckedOnce(true);
    } catch {
      setCheckError('Could not check right now. Please try again.');
    } finally {
      setIsChecking(false);
    }
  };

  const rejected = status === 'rejected';
  const suspended = status === 'suspended';
  const submitted = myApplication?.submittedAt ? new Date(myApplication.submittedAt) : null;
  const sentOn = submitted && !Number.isNaN(submitted.getTime())
    ? submitted.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
    : null;

  const steps: Array<{ title: string; detail?: string; state: StepState }> = [
    { title: 'Details sent', detail: sentOn ? `On ${sentOn}` : undefined, state: 'done' },
    rejected
      ? { title: 'Not approved yet', detail: 'Change what is wrong and send it again.', state: 'problem' }
      : { title: 'Fleet24 is checking', detail: 'We check your FSSAI, PAN and bank details. We may call you.', state: 'now' },
    { title: words.opens, detail: words.opensHint, state: 'later' },
  ];

  return (
    <PartnerOnboarding
      caption={words.partner}
      onExit={logout}
      footer={
        <>
          {checkError ? <Text style={styles.error} accessibilityRole="alert">{checkError}</Text> : null}
          {checkedOnce && !checkError && !isChecking && !rejected ? (
            <Text style={styles.checked} accessibilityLiveRegion="polite">{suspended ? 'Checked just now. No change yet.' : 'Checked just now. Still being checked.'}</Text>
          ) : null}
          <Button
            title={rejected ? 'Change and send again' : 'Check now'}
            variant={rejected ? 'primary' : 'secondary'}
            loading={isChecking}
            onPress={rejected ? onEditApplication : checkNow}
          />
        </>
      }
    >
      <View>
        <Text accessibilityRole="header" style={styles.title}>
          {rejected ? 'Your application needs a change' : suspended ? words.suspendedTitle : 'We are checking your details'}
        </Text>
        {myApplication?.restaurantName ? <Text style={styles.name}>{myApplication.restaurantName}</Text> : null}
      </View>
      {rejected && myApplication?.rejectionReason ? <OnboardingNotice error>{myApplication.rejectionReason}</OnboardingNotice> : null}
      {suspended ? (
        <Text style={styles.body}>{words.suspended}</Text>
      ) : (
        <View style={styles.card}>
          {steps.map(({ title, detail, state }, index) => {
            const look = STEP_LOOK[state];
            return (
              <View key={title} accessible accessibilityLabel={`Step ${index + 1} of 3, ${title}. ${look.word}. ${detail ?? ''}`} style={styles.step}>
                <View style={styles.track}>
                  <View style={[styles.dot, { backgroundColor: look.background }]}><Ionicons name={look.icon} size={18} color={look.color} /></View>
                  {index < steps.length - 1 && <View style={[styles.line, state === 'done' && styles.lineDone]} />}
                </View>
                <View style={[styles.stepText, index < steps.length - 1 && styles.stepGap]}>
                  <Text style={[styles.stepTitle, state === 'later' && styles.stepLater]}>{title}</Text>
                  {detail ? <Text style={styles.stepDetail}>{detail}</Text> : null}
                </View>
              </View>
            );
          })}
        </View>
      )}
      {isPending ? <Text style={styles.body}>This page opens by itself when you are approved.</Text> : null}
    </PartnerOnboarding>
  );
};

const styles = appStyles({
  title: { fontSize: 24, lineHeight: 30, fontWeight: '800', color: colors.textPrimary },
  name: { marginTop: spacing.xs, fontSize: 16, lineHeight: 22, color: colors.textSecondary },
  body: { fontSize: 15, lineHeight: 22, color: colors.textSecondary },
  card: { padding: spacing.lg, borderWidth: 1, borderColor: colors.border, borderRadius: borderRadius.lg, backgroundColor: colors.surface },
  step: { flexDirection: 'row', gap: spacing.md },
  track: { alignItems: 'center' },
  dot: { width: 32, height: 32, borderRadius: borderRadius.full, alignItems: 'center', justifyContent: 'center' },
  line: { flex: 1, width: 2, marginVertical: spacing.xs, backgroundColor: colors.borderMedium },
  lineDone: { backgroundColor: colors.primary },
  stepText: { flex: 1, minWidth: 0, paddingTop: 5 },
  stepGap: { paddingBottom: spacing.xl },
  stepTitle: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.textPrimary },
  stepLater: { fontWeight: '600', color: colors.textSecondary },
  stepDetail: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  error: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.rejectedDark },
  checked: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
});
