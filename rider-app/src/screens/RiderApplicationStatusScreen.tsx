import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SetupError, SetupFrame } from '../components/SetupFrame';
import { Button } from '../components/ui/Button';
import { useRiderAuth } from '../context/RiderAuthContext';
import { appStyles } from '../theme/appStyles';
import { borderRadius, colors, spacing } from '../theme/tokens';
import { orNotAdded } from '../utils/riderDisplay';
import { VEHICLE_OPTIONS } from '../utils/riderOnboarding';

/** How often the waiting screen checks whether admin has approved the rider. */
export const APPROVAL_POLL_MS = 30_000;

const NEXT = [
  'Our team checks your details.',
  'This screen changes by itself when you are approved.',
  'Go online and get your first order.',
];

interface Props {
  /** Rejected riders can edit their details and apply again. */
  onEditApplication: () => void;
}

/** Shown after applying: waiting for admin approval, or the rejection reason. Opens the app once approved. */
export const RiderApplicationStatusScreen: React.FC<Props> = ({ onEditApplication }) => {
  const { profile, refreshProfile, logout } = useRiderAuth();
  const [isChecking, setIsChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [isUnchanged, setIsUnchanged] = useState(false);
  const isRejected = profile?.verificationStatus === 'rejected';

  // Check in the background while waiting; approval switches the app by itself.
  useEffect(() => {
    if (isRejected) return;
    const timer = setInterval(() => {
      refreshProfile().catch(() => {});
    }, APPROVAL_POLL_MS);
    return () => clearInterval(timer);
  }, [isRejected, refreshProfile]);

  const checkNow = async () => {
    if (isChecking) return;
    setIsChecking(true);
    setCheckError(null);
    setIsUnchanged(false);
    try {
      const refreshed = await refreshProfile();
      if (!refreshed) setCheckError('Could not check right now. Try again in a moment.');
      else setIsUnchanged(refreshed.verificationStatus === 'pending');
    } catch {
      setCheckError('Could not check right now. Try again in a moment.');
    } finally {
      setIsChecking(false);
    }
  };

  const vehicleLabel = VEHICLE_OPTIONS.find((v) => v.value === profile?.vehicleType)?.label ?? profile?.vehicleType;

  return (
    <SetupFrame
      onLogout={logout}
      disabled={isChecking}
      footer={
        <>
          {checkError ? <SetupError>{checkError}</SetupError> : null}
          {isUnchanged && <Text accessibilityLiveRegion="polite" style={styles.unchanged}>Checked just now. Not approved yet.</Text>}
          {isRejected
            ? <Button title="Edit and apply again" icon="create-outline" height={64} onPress={onEditApplication} />
            : <Button title="Check now" icon="refresh" height={64} loading={isChecking} onPress={checkNow} />}
        </>
      }
    >
      <View style={styles.page}>
        <View style={[styles.icon, isRejected && styles.iconRejected]}>
          <Ionicons name={isRejected ? 'alert' : 'hourglass-outline'} size={40} color={isRejected ? colors.error : colors.primary} />
        </View>
        <Text accessibilityRole="header" style={styles.title}>
          {isRejected ? 'Your application was not approved.' : 'We’re checking your application.'}
        </Text>

        {isRejected ? (
          <>
            {profile?.rejectionReason ? (
              <View style={styles.reason}>
                <Text style={styles.reasonTitle}>What to change</Text>
                <Text style={styles.reasonText}>{profile.rejectionReason}</Text>
              </View>
            ) : null}
            <Text style={styles.text}>Correct your details and send them again.</Text>
          </>
        ) : (
          <View style={styles.next}>
            <Text accessibilityRole="header" style={styles.section}>What happens next</Text>
            {NEXT.map((text, index) => (
              <View key={text} style={styles.nextRow}>
                <Text style={styles.number}>{index + 1}</Text>
                <Text style={styles.nextText}>{text}</Text>
              </View>
            ))}
          </View>
        )}

        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.section}>Your details</Text>
          <Row label="Name" value={profile?.fullName} />
          <Row label="Phone" value={profile?.user?.phone} />
          <Row label="Vehicle" value={vehicleLabel} />
          <Row label="Vehicle number" value={profile?.vehicleNumber} />
          <Row label="Licence number" value={profile?.licenseNumber} />
        </View>
      </View>
    </SetupFrame>
  );
};

const Row: React.FC<{ label: string; value?: string | null }> = ({ label, value }) => (
  <View style={styles.row}>
    <Text style={styles.rowLabel}>{label}</Text>
    <Text style={styles.rowValue}>{orNotAdded(value)}</Text>
  </View>
);

const styles = appStyles({
  page: { gap: spacing.lg },
  icon: { width: 80, height: 80, borderRadius: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceGreen },
  iconRejected: { backgroundColor: colors.errorSurface },
  title: { fontSize: 26, lineHeight: 33, fontWeight: '800', color: colors.textPrimary },
  text: { fontSize: 17, lineHeight: 24, color: colors.textPrimary },
  reason: { padding: spacing.lg, borderRadius: borderRadius.lg, backgroundColor: colors.errorSurface },
  reasonTitle: { fontSize: 15, lineHeight: 21, fontWeight: '800', color: colors.error },
  reasonText: { fontSize: 18, lineHeight: 25, fontWeight: '600', color: colors.textPrimary, marginTop: spacing.xs },
  next: { gap: spacing.md },
  section: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: colors.textPrimary },
  nextRow: { flexDirection: 'row', gap: spacing.md },
  number: { width: 28, height: 28, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.primary, color: colors.textWhite, fontSize: 15, lineHeight: 28, fontWeight: '800', textAlign: 'center' },
  nextText: { flex: 1, fontSize: 16, lineHeight: 23, paddingTop: 2, color: colors.textPrimary },
  card: { padding: spacing.lg, gap: spacing.md, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.lg },
  rowLabel: { fontSize: 16, lineHeight: 22, color: colors.textSecondary },
  rowValue: { flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.textPrimary, textAlign: 'right' },
  unchanged: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.textPrimary, textAlign: 'center' },
});
