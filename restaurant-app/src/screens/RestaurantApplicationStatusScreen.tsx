import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme/tokens';
import { PartnerOnboarding, OnboardingSection, OnboardingNotice, OnboardingSubmit, ui } from '../components/onboarding/PartnerOnboarding';
import { useRestaurantAuth } from '../context/RestaurantAuthContext';

/** How often the waiting screen checks whether admin has approved the restaurant. */
export const APPROVAL_POLL_MS = 30_000;

interface Props {
  onEditApplication: () => void;
}

/** Under review, rejected (with reason) or suspended. Opens the kitchen by itself once approved. */
export const RestaurantApplicationStatusScreen: React.FC<Props> = ({ onEditApplication }) => {
  const { myApplication, checkApplication, logout } = useRestaurantAuth();
  const [isChecking, setIsChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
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
    } catch {
      setCheckError('Could not check right now. Try again in a moment.');
    } finally {
      setIsChecking(false);
    }
  };

  const content =
    status === 'rejected'
      ? {
          icon: 'close-circle' as const,
          tint: colors.rejected,
          bg: colors.rejectedLight,
          title: 'Application not approved',
          body: 'Our team could not approve your restaurant. Fix the details and submit again.',
        }
      : status === 'suspended'
        ? {
            icon: 'pause-circle' as const,
            tint: colors.pending,
            bg: colors.pendingLight,
            title: 'Restaurant suspended',
            body: 'Your restaurant is paused on Fleet24. Please contact the Fleet24 team to resolve it.',
          }
        : {
            icon: 'time' as const,
            tint: colors.primary,
            bg: colors.primaryLight,
            title: 'Application under review',
            body: 'Thanks for registering. Our team is verifying your FSSAI, PAN and bank details and may call you. Once approved, this screen opens your kitchen and you can add your menu.',
          };

  const submitted = myApplication?.submittedAt ? new Date(myApplication.submittedAt) : null;

  return (
    <PartnerOnboarding role="restaurant" reviewing title={status === 'rejected' ? 'A little update.\nA fresh beginning.' : status === 'suspended' ? 'Let’s get your\nkitchen back.' : 'Good things\nare cooking.'}
      description="Your restaurant journey, one step at a time. Find your latest application update here."
      onExit={logout}>
      <OnboardingSection icon="document-text-outline" title="Your application" description="Restaurant partner onboarding">
        <View>
          <View style={[ui.statusIcon, { backgroundColor: content.bg }]}><Ionicons name={content.icon} size={31} color={content.tint} /></View>
          <Text style={ui.statusHeading}>{content.title}</Text>
        </View>
        {myApplication?.restaurantName ? <Text style={ui.sectionTitle}>{myApplication.restaurantName}</Text> : null}
        <Text style={ui.body}>{content.body}</Text>
        {submitted && !Number.isNaN(submitted.getTime()) ? <View style={ui.row}><Text style={ui.rowLabel}>Submitted on</Text><Text style={ui.rowValue}>{submitted.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</Text></View> : null}
        {status === 'rejected' && myApplication?.rejectionReason ? <OnboardingNotice error>{myApplication.rejectionReason}</OnboardingNotice> : null}
      </OnboardingSection>
      {isPending ? <OnboardingSection icon="sparkles-outline" title="What happens next?" description="We’ll take it from here.">
        <View style={ui.statusStep}><View style={ui.statusStepIcon}><Ionicons name="checkmark" size={17} color={colors.primary} /></View><View style={ui.flex}><Text style={ui.statusStepTitle}>Application received</Text><Text style={ui.statusStepDetail}>Your restaurant details have been submitted.</Text></View></View>
        <View style={ui.statusStep}><View style={ui.statusStepIcon}><Ionicons name="shield-checkmark-outline" size={17} color={colors.primary} /></View><View style={ui.flex}><Text style={ui.statusStepTitle}>Our team reviews your details</Text><Text style={ui.statusStepDetail}>We check your business and payout information and may contact you.</Text></View></View>
        <View style={ui.statusStep}><View style={ui.statusStepIcon}><Ionicons name="restaurant-outline" size={17} color={colors.primary} /></View><View style={ui.flex}><Text style={ui.statusStepTitle}>Your kitchen opens</Text><Text style={ui.statusStepDetail}>Once approved, you can add your menu and get ready for orders.</Text></View></View>
      </OnboardingSection> : null}
      {checkError ? <OnboardingNotice error>{checkError}</OnboardingNotice> : null}
      <OnboardingSubmit label={status === 'rejected' ? 'Edit and submit again' : 'Check status'}
        onPress={status === 'rejected' ? onEditApplication : checkNow} busy={isChecking} />
      {isPending ? <Text style={ui.submitHint}>This page checks for approval automatically. You can also check manually.</Text> : null}
    </PartnerOnboarding>
  );
};
