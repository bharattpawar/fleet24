import React, { useState } from 'react';
import {
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme/tokens';
import { PartnerOnboarding, OnboardingSection, OnboardingField, OnboardingNotice, OnboardingSubmit, ui } from '../components/onboarding/PartnerOnboarding';
import { useRiderAuth } from '../context/RiderAuthContext';
import {
  VEHICLE_OPTIONS,
  needsVehicleDocuments,
  toRiderProfilePayload,
  validateRiderForm,
  type RiderFormErrors,
  type RiderRegistrationForm,
} from '../utils/riderOnboarding';
import { appStyles } from '../theme/appStyles';

interface Props {
  /** Pre-filled details when re-applying after a rejection. */
  initial?: Partial<RiderRegistrationForm>;
  /** Shown when re-applying: go back to the status screen without submitting. */
  onCancel?: () => void;
  onSubmitted?: () => void;
}

/** New rider sign-up: name, vehicle and licence. The phone number comes from the OTP login. */
export const RiderRegistrationScreen: React.FC<Props> = ({ initial, onCancel, onSubmitted }) => {
  const { registerRider, logout } = useRiderAuth();
  const [form, setForm] = useState<RiderRegistrationForm>({
    fullName: initial?.fullName ?? '',
    vehicleType: initial?.vehicleType ?? 'motorcycle',
    vehicleNumber: initial?.vehicleNumber ?? '',
    licenseNumber: initial?.licenseNumber ?? '',
  });
  const [errors, setErrors] = useState<RiderFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const docsNeeded = needsVehicleDocuments(form.vehicleType);

  const update = (patch: Partial<RiderRegistrationForm>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setErrors((prev) => {
      const next = { ...prev };
      (Object.keys(patch) as Array<keyof RiderRegistrationForm>).forEach((k) => delete next[k]);
      return next;
    });
  };

  const submit = async () => {
    if (isSubmitting) return;
    const found = validateRiderForm(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setIsSubmitting(true);
    setServerError(null);
    try {
      await registerRider(toRiderProfilePayload(form));
      onSubmitted?.();
    } catch (err: unknown) {
      setServerError(err instanceof Error && err.message ? err.message : 'Could not submit. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <PartnerOnboarding role="rider" title={onCancel ? 'Ready for a fresh start.' : 'Your next chapter.\nOn two wheels.'}
      description="Good food deserves a great ride. Set up your rider profile and take the first step towards your next delivery."
      onExit={onCancel ?? logout} exitLabel={onCancel ? 'Back' : 'Log out'} disabled={isSubmitting}>
      <View style={styles.intro}>
        <Text style={styles.eyebrow}>A GOOD JOURNEY STARTS HERE</Text>
        <Text style={styles.title}>{onCancel ? 'Update your details' : 'Become a Fleet24 rider'}</Text>
        <Text style={ui.body}>A few details. Then you’re on your way.</Text>
      </View>
      {serverError ? <OnboardingNotice error>{serverError}</OnboardingNotice> : null}
      <OnboardingSection number="01" icon="person-outline" title="Let’s start with you" description="Use your name as it appears on your documents.">
        <OnboardingField label="Full name" error={errors.fullName} value={form.fullName}
          onChangeText={fullName => update({ fullName })} placeholder="Your full name"
          autoCapitalize="words" autoComplete="name" maxLength={100} editable={!isSubmitting} />
      </OnboardingSection>
      <OnboardingSection number="02" icon="bicycle-outline" title="Choose your ride" description="How will you make your deliveries?">
        <View style={styles.vehicles}>
          {VEHICLE_OPTIONS.map(option => {
            const selected = form.vehicleType === option.value;
            const icon = option.value === 'bicycle' ? 'bicycle-outline' : option.value === 'ev' ? 'flash-outline' : option.value === 'other' ? 'navigate-outline' : 'speedometer-outline';
            return <TouchableOpacity key={option.value} accessibilityRole="button" accessibilityLabel={`Vehicle ${option.label}`}
              accessibilityState={{ selected }} style={[styles.vehicle, selected && styles.vehicleSelected]} disabled={isSubmitting}
              onPress={() => update({ vehicleType: option.value })} activeOpacity={0.85}>
              <View style={[styles.vehicleIcon, selected && styles.vehicleIconSelected]}><Ionicons name={icon} size={23} color={colors.primary} /></View>
              <Text style={[styles.vehicleLabel, selected && styles.vehicleLabelSelected]}>{option.label}</Text>
              <View style={[styles.radio, selected && styles.radioSelected]}>{selected ? <View style={styles.radioDot} /> : null}</View>
            </TouchableOpacity>;
          })}
        </View>
        <OnboardingNotice icon={docsNeeded ? 'document-text-outline' : 'leaf-outline'}>
          {docsNeeded ? 'Keep your vehicle registration and driving licence handy for verification.' : 'Riding a cycle? Vehicle and driving licence numbers are optional.'}
        </OnboardingNotice>
      </OnboardingSection>
      <OnboardingSection number="03" icon="shield-checkmark-outline" title="Your ride, verified" description={docsNeeded ? 'Add your registration and licence details.' : 'You can add these details if you have them.'}>
        <OnboardingField label={`Vehicle number${docsNeeded ? '' : ' (optional)'}`} accessibilityLabel="Vehicle number"
          error={errors.vehicleNumber} value={form.vehicleNumber} onChangeText={vehicleNumber => update({ vehicleNumber })}
          placeholder="Enter registration number" autoCapitalize="characters" maxLength={20} editable={!isSubmitting} />
        <OnboardingField label={`Driving licence number${docsNeeded ? '' : ' (optional)'}`} accessibilityLabel="Driving licence number"
          error={errors.licenseNumber} value={form.licenseNumber} onChangeText={licenseNumber => update({ licenseNumber })}
          placeholder="Enter driving licence number" autoCapitalize="characters" maxLength={25} editable={!isSubmitting} />
      </OnboardingSection>
      <OnboardingSubmit label="Submit application" busy={isSubmitting} onPress={submit} />
      <Text style={ui.submitHint}>Our team will verify your application. You can start delivering once you’re approved.</Text>
    </PartnerOnboarding>
  );
};

const styles = appStyles({
  intro: { gap: 7, paddingHorizontal: 4, paddingVertical: 4 },
  eyebrow: { fontFamily: 'StartupBold', fontSize: 11, letterSpacing: 1.2, color: '#647A54' },
  title: { fontFamily: 'StartupBold', fontSize: 26, lineHeight: 33, letterSpacing: -0.7, color: colors.primary },
  vehicles: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  vehicle: { flexBasis: '45%', flexGrow: 1, minHeight: 105, padding: 13, borderWidth: 1, borderColor: '#DFE7D6', borderRadius: 16, backgroundColor: '#FAFCF7' },
  vehicleSelected: { backgroundColor: '#ECF3DE', borderColor: '#72985C' },
  vehicleIcon: { width: 38, height: 38, backgroundColor: '#EDF2E7', borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  vehicleIconSelected: { backgroundColor: '#DCECBF' },
  vehicleLabel: { fontFamily: 'StartupRegular', fontSize: 13, color: '#526348', marginTop: 10 },
  vehicleLabelSelected: { fontFamily: 'StartupBold', color: colors.primary },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 1, borderColor: '#BCCBB0', position: 'absolute', top: 14, right: 14, alignItems: 'center', justifyContent: 'center' },
  radioSelected: { borderColor: colors.primary },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
});
