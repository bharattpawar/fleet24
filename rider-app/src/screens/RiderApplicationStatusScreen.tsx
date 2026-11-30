import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme/tokens';
import { PartnerOnboarding, OnboardingSection, OnboardingNotice, OnboardingSubmit, ui } from '../components/onboarding/PartnerOnboarding';
import { useRiderAuth } from '../context/RiderAuthContext';
import { VEHICLE_OPTIONS } from '../utils/riderOnboarding';

/** How often the waiting screen checks whether admin has approved the rider. */
export const APPROVAL_POLL_MS = 30_000;

interface Props {
  /** Rejected riders can edit their details and apply again. */
  onEditApplication: () => void;
}

/** Shown after applying: waiting for admin approval, or the rejection reason. Opens the app once approved. */
export const RiderApplicationStatusScreen: React.FC<Props> = ({ onEditApplication }) => {
  const { profile, refreshProfile, logout } = useRiderAuth();
  const [isChecking, setIsChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const isRejected = profile?.verificationStatus === 'rejected';

  // Check in the background while waiting; approval switches the app to the rider home by itself.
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
    try {
      const refreshed = await refreshProfile();
      if (!refreshed) setCheckError('Could not check right now. Try again in a moment.');
    } catch {
      setCheckError('Could not check right now. Try again in a moment.');
    } finally {
      setIsChecking(false);
    }
  };

  const vehicleLabel = VEHICLE_OPTIONS.find((v) => v.value === profile?.vehicleType)?.label ?? profile?.vehicleType;

  return (
    <PartnerOnboarding role="rider" reviewing title={isRejected ? 'A little update.\nThen let’s ride.' : 'Your journey\nis taking shape.'}
      description="Your rider application is in. You’re one step closer to making someone’s day."
      onExit={logout}>
      <OnboardingSection icon="document-text-outline" title="Your application" description="Delivery partner onboarding">
        <View><View style={[ui.statusIcon, isRejected && { backgroundColor: colors.errorLight }]}><Ionicons name={isRejected ? 'alert-circle-outline' : 'time-outline'} size={31} color={isRejected ? colors.error : colors.primary} /></View>
          <Text style={ui.statusHeading}>{isRejected ? 'Application not approved' : 'Application submitted'}</Text></View>
        <Text style={ui.body}>{isRejected ? 'A few details need another look. Review the feedback and update your application.' : 'Our team is checking your details and may call you. Your rider app will open here once your application is approved.'}</Text>
        {isRejected && profile?.rejectionReason ? <OnboardingNotice error>{profile.rejectionReason}</OnboardingNotice> : null}
      </OnboardingSection>
      <OnboardingSection icon="person-circle-outline" title="Your rider profile" description="The details you shared with us.">
        <Row label="Name" value={profile?.fullName} />
        <Row label="Phone" value={profile?.user?.phone} />
        <Row label="Vehicle" value={vehicleLabel} />
        <Row label="Vehicle number" value={profile?.vehicleNumber} />
        <Row label="Licence number" value={profile?.licenseNumber} />
      </OnboardingSection>
      {!isRejected ? <OnboardingNotice icon="notifications-outline">No need to apply again. This page checks automatically while our team reviews your application.</OnboardingNotice> : null}
      {checkError ? <OnboardingNotice error>{checkError}</OnboardingNotice> : null}
      <OnboardingSubmit label={isRejected ? 'Edit details and apply again' : 'Check status'}
        onPress={isRejected ? onEditApplication : checkNow} busy={isChecking} />
    </PartnerOnboarding>
  );
};

const Row: React.FC<{ label: string; value?: string | null }> = ({ label, value }) => (
  <View style={ui.row}><Text style={ui.rowLabel}>{label}</Text><Text style={ui.rowValue}>{value || 'Not given'}</Text></View>
);
