import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { PushIn } from '../components/motion/PushIn';
import { SetupError, SetupFrame } from '../components/SetupFrame';
import { Button } from '../components/ui/Button';
import { confirm } from '../components/ui/ConfirmSheet';
import { Field } from '../components/ui/Field';
import { VehiclePicker } from '../components/VehiclePicker';
import { useRiderAuth } from '../context/RiderAuthContext';
import { useBackPress } from '../hooks/useBackPress';
import { appStyles } from '../theme/appStyles';
import { colors, spacing } from '../theme/tokens';
import {
  REGISTRATION_STEPS,
  firstStepWithError,
  needsVehicleDocuments,
  toRiderProfilePayload,
  validateRiderForm,
  type RiderFormErrors,
  type RiderRegistrationForm,
} from '../utils/riderOnboarding';

interface Props {
  /** Pre-filled details when re-applying after a rejection. */
  initial?: Partial<RiderRegistrationForm>;
  /** Shown when re-applying: go back to the status screen without submitting. */
  onCancel?: () => void;
  onSubmitted?: () => void;
}

/** New rider sign-up in three short steps. The phone number comes from the OTP login. */
export const RiderRegistrationScreen: React.FC<Props> = ({ initial, onCancel, onSubmitted }) => {
  const { registerRider, logout } = useRiderAuth();
  const [form, setForm] = useState<RiderRegistrationForm>({
    fullName: initial?.fullName ?? '',
    vehicleType: initial?.vehicleType ?? 'motorcycle',
    vehicleNumber: initial?.vehicleNumber ?? '',
    licenseNumber: initial?.licenseNumber ?? '',
  });
  const [place, setPlace] = useState<{ step: number; direction: 'forward' | 'back' | 'none' }>({ step: 0, direction: 'none' });
  const [errors, setErrors] = useState<RiderFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { step } = place;
  const isLast = step === REGISTRATION_STEPS.length - 1;
  const docsNeeded = needsVehicleDocuments(form.vehicleType);
  const optional = docsNeeded ? '' : ' (optional)';

  const update = (patch: Partial<RiderRegistrationForm>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setErrors((prev) => {
      const next = { ...prev };
      (Object.keys(patch) as Array<keyof RiderRegistrationForm>).forEach((k) => delete next[k]);
      return next;
    });
  };

  const goTo = (next: number) => {
    setServerError(null);
    setPlace({ step: next, direction: next > step ? 'forward' : 'back' });
  };

  const goBack = step > 0 ? () => goTo(step - 1) : onCancel;
  useBackPress(() => {
    if (isSubmitting) return true;
    if (!goBack) return false;
    goBack();
    return true;
  });

  const submit = async () => {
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

  const goOn = () => {
    if (isSubmitting) return;
    const found = validateRiderForm(form);
    const problem = firstStepWithError(found);
    // Only the steps the rider has reached; the rest are not wrong yet, just empty.
    if (problem !== null && problem <= step) {
      setErrors(found);
      if (problem < step) goTo(problem);
      return;
    }
    if (isLast) void submit();
    else {
      setErrors({});
      goTo(step + 1);
    }
  };

  return (
    <SetupFrame
      onBack={goBack}
      onLogout={onCancel ? undefined : () => confirm({ title: 'Log out?', message: 'What you typed here is not saved.', confirmLabel: 'Log out', destructive: true, onConfirm: logout })}
      disabled={isSubmitting}
      progress={
        <View style={styles.progress}>
          <View style={styles.bar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {REGISTRATION_STEPS.map(({ title }, index) => <View key={title} style={[styles.part, index <= step && styles.partDone]} />)}
          </View>
          <Text style={styles.progressText}>Step {step + 1} of {REGISTRATION_STEPS.length}: {REGISTRATION_STEPS[step].title}</Text>
        </View>
      }
      footer={
        <>
          {serverError ? <SetupError>{serverError}</SetupError> : null}
          <Button title={isLast ? 'Submit application' : 'Continue'} height={64} loading={isSubmitting} onPress={goOn} />
        </>
      }
    >
      <PushIn key={step} direction={place.direction}>
        {step === 0 && (
          <View style={styles.step}>
            <Heading title={onCancel ? 'Update your details' : 'What is your name?'} text="Write it as it is on your documents." />
            <Field label="Full name" error={errors.fullName} value={form.fullName} onChangeText={(fullName) => update({ fullName })}
              autoCapitalize="words" autoComplete="name" maxLength={100} returnKeyType="next" onSubmitEditing={goOn} />
          </View>
        )}
        {step === 1 && (
          <View style={styles.step}>
            <Heading title="What do you ride?" text="Pick the vehicle you will deliver with." />
            <VehiclePicker value={form.vehicleType} onChange={(vehicleType) => update({ vehicleType })} />
          </View>
        )}
        {step === 2 && (
          <View style={styles.step}>
            <Heading title="Vehicle and licence"
              text={docsNeeded ? 'Fleet24 checks these before your first delivery.' : 'You ride a cycle, so you can leave these empty.'} />
            <Field label={`Vehicle number${optional}`} accessibilityLabel="Vehicle number" error={errors.vehicleNumber} value={form.vehicleNumber}
              onChangeText={(vehicleNumber) => update({ vehicleNumber })} autoCapitalize="characters" maxLength={20} editable={!isSubmitting} />
            <Field label={`Driving licence number${optional}`} accessibilityLabel="Driving licence number" error={errors.licenseNumber} value={form.licenseNumber}
              onChangeText={(licenseNumber) => update({ licenseNumber })} autoCapitalize="characters" maxLength={25} editable={!isSubmitting} />
          </View>
        )}
      </PushIn>
    </SetupFrame>
  );
};

function Heading({ title, text }: { title: string; text: string }) {
  return (
    <View>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      <Text style={styles.text}>{text}</Text>
    </View>
  );
}

const styles = appStyles({
  progress: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm, gap: spacing.sm },
  bar: { flexDirection: 'row', gap: 6 },
  part: { flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.border },
  partDone: { backgroundColor: colors.primary },
  progressText: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.textSecondary },
  step: { gap: spacing.xl },
  title: { fontSize: 26, lineHeight: 33, fontWeight: '800', color: colors.textPrimary },
  text: { fontSize: 16, lineHeight: 23, color: colors.textSecondary, marginTop: spacing.xs },
});
