import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, BackHandler, ScrollView, Text, TextInput, View } from 'react-native';
import { colors, borderRadius, spacing } from '../theme/tokens';
import { OnboardingNotice, PartnerOnboarding, StepProgress } from '../components/onboarding/PartnerOnboarding';
import { OutletAddressSearch } from '../components/onboarding/OutletAddressSearch';
import { Button } from '../components/ui/Button';
import { Chip } from '../components/ui/Chip';
import { confirm } from '../components/ui/ConfirmSheet';
import { Field, FieldShell, type FieldProps } from '../components/ui/Field';
import { useRestaurantAuth } from '../context/RestaurantAuthContext';
import {
  CUISINE_OPTIONS,
  MAX_CUISINES,
  REGISTRATION_STEPS,
  emptyRestaurantForm,
  firstMistake,
  reviewRows,
  toApplicationPayload,
  toggleCuisine,
  validateRestaurantForm,
  type RestaurantFormErrors,
  type RestaurantRegistrationForm,
} from '../utils/restaurantOnboarding';
import { appStyles } from '../theme/appStyles';
import { partnerWording, type PartnerVertical } from '../utils/partnerWording';

interface Props {
  /** Re-applying after a rejection: go back to the status screen without submitting. */
  onCancel?: () => void;
  onSubmitted?: () => void;
}

type FormKey = keyof RestaurantRegistrationForm;

const PARTNER_TYPES: Array<{ id: PartnerVertical; label: string }> = [
  { id: 'restaurant', label: 'Restaurant' },
  { id: 'grocery', label: 'Grocery shop' },
];

const REVIEW = REGISTRATION_STEPS.length;

/**
 * Sign-up in five short steps and a last look before sending. Answers live in memory only: bank and PAN
 * details must never be written to the phone. Fleet24 checks them before the shop opens.
 */
export const RestaurantRegistrationScreen: React.FC<Props> = ({ onCancel, onSubmitted }) => {
  const { submitApplication, myApplication, logout } = useRestaurantAuth();
  const previous = myApplication?.application ?? null;

  const [start] = useState<RestaurantRegistrationForm>(() =>
    previous
      ? {
          ...emptyRestaurantForm(),
          vertical: myApplication?.vertical ?? 'restaurant',
          restaurantName: previous.restaurantName,
          cuisines: previous.cuisines ?? [],
          ownerName: previous.ownerName,
          ownerEmail: previous.ownerEmail ?? '',
          contactPhone: previous.contactPhone.replace(/^\+91/, ''),
          outletAddress: previous.outletAddress,
          latitude: previous.latitude,
          longitude: previous.longitude,
          fssaiNumber: previous.fssaiNumber,
          fssaiExpiry: previous.fssaiExpiry ?? '',
          panNumber: previous.panNumber,
          gstin: previous.gstin ?? '',
          bankAccountHolder: previous.bankAccountHolder,
          bankIfsc: previous.bankIfsc,
          // The full account number is never sent back: it has to be typed again.
        }
      : emptyRestaurantForm(),
  );
  const [form, setForm] = useState(start);
  const isGrocery = form.vertical === 'grocery';
  const words = partnerWording(form.vertical);
  const [step, setStep] = useState(0);
  /** Opened from the review: the next tap goes back there. */
  const [fromReview, setFromReview] = useState(false);
  const [errors, setErrors] = useState<RestaurantFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toFix, setToFix] = useState<{ field: FormKey } | null>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const inputs = useRef<Partial<Record<FormKey, React.ComponentRef<typeof TextInput> | null>>>({});
  const tops = useRef<Partial<Record<FormKey | 'form', number>>>({});

  const titles = [words.detailsTitle, words.locationTitle, 'Who is the owner?', 'Licence and tax numbers', 'Where should we send your money?'];
  const title = step === REVIEW ? 'Check your details' : titles[step];
  const progress = step === REVIEW ? 'Last look before you send' : `Step ${step + 1} of ${REVIEW}`;

  // Bring the first mistake into view and put the cursor in it.
  useEffect(() => {
    if (!toFix) return;
    scrollRef.current?.scrollTo({ y: Math.max(0, (tops.current.form ?? 0) + (tops.current[toFix.field] ?? 0) - spacing.lg), animated: false });
    inputs.current[toFix.field]?.focus();
  }, [toFix]);

  const goTo = (next: number) => {
    setStep(next);
    setServerError(null);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    AccessibilityInfo.announceForAccessibility(next === REVIEW ? 'Check your details' : `Step ${next + 1} of ${REVIEW}, ${titles[next]}`);
  };

  const update = (patch: Partial<RestaurantRegistrationForm>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setErrors((prev) => {
      const next = { ...prev };
      (Object.keys(patch) as FormKey[]).forEach((k) => delete next[k]);
      if ('latitude' in patch) delete next.outletAddress;
      return next;
    });
  };

  const next = () => {
    const found = validateRestaurantForm(form);
    const mistake = firstMistake(found, step);
    if (mistake) {
      const shown: RestaurantFormErrors = {};
      for (const key of REGISTRATION_STEPS[step].fields) if (found[key]) shown[key] = found[key];
      setErrors(shown);
      setToFix({ field: mistake.field });
      return;
    }
    setErrors({});
    goTo(fromReview ? REVIEW : step + 1);
    setFromReview(false);
  };

  const back = () => {
    setErrors({});
    setFromReview(false);
    goTo(fromReview ? REVIEW : step - 1);
  };

  const submit = async () => {
    if (isSubmitting) return;
    const found = validateRestaurantForm(form);
    const mistake = firstMistake(found);
    if (mistake) {
      setErrors(found);
      setFromReview(true);
      setStep(mistake.step);
      setToFix({ field: mistake.field });
      return;
    }
    setIsSubmitting(true);
    setServerError(null);
    try {
      await submitApplication(toApplicationPayload(form, myApplication?.vertical));
      onSubmitted?.();
    } catch (err: unknown) {
      setServerError(err instanceof Error && err.message ? err.message : 'Could not send. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const leave = () => {
    const exit = onCancel ?? logout;
    if (form === start) {
      exit();
      return;
    }
    confirm({
      title: onCancel ? 'Leave without sending?' : 'Log out?',
      message: 'What you typed here will be lost.',
      confirmLabel: onCancel ? 'Leave' : 'Log out',
      cancelLabel: 'Keep filling',
      destructive: true,
      onConfirm: exit,
    });
  };

  // Android back goes one step back, not out of the app.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isSubmitting) return true;
      if (step > 0) back();
      else if (onCancel || form !== start) leave();
      else return false;
      return true;
    });
    return () => subscription.remove();
  });

  const place = (key: FormKey) => (event: { nativeEvent: { layout: { y: number } } }) => {
    tops.current[key] = event.nativeEvent.layout.y;
  };

  const field = (key: FormKey, label: string, props: Partial<FieldProps> = {}) => (
    <View key={key} onLayout={place(key)}>
      <Field
        inputRef={(input) => {
          inputs.current[key] = input;
        }}
        label={label}
        error={errors[key]}
        value={String(form[key] ?? '')}
        onChangeText={(text) => update({ [key]: text } as Partial<RestaurantRegistrationForm>)}
        autoCorrect={false}
        {...props}
      />
    </View>
  );

  const stepBody = () => {
    switch (REGISTRATION_STEPS[step].key) {
      case 'details':
        return (
          <>
            <OnboardingNotice icon="document-text-outline">{words.documentsNotice}</OnboardingNotice>
            <FieldShell label="What do you run?">
              <View style={styles.chips} accessibilityRole="radiogroup">
                {PARTNER_TYPES.map(({ id, label }) => <Chip key={id} label={label} selected={form.vertical === id} onPress={() => update({ vertical: id })} />)}
              </View>
            </FieldShell>
            {field('restaurantName', words.name, { hint: 'As customers will see it', autoCapitalize: 'words', maxLength: 100 })}
            {!isGrocery && (
              <View onLayout={place('cuisines')}>
                <FieldShell label={`Cuisines (${form.cuisines.length} of ${MAX_CUISINES})`} error={errors.cuisines}>
                  <View style={styles.chips}>
                    {CUISINE_OPTIONS.map((cuisine) => {
                      const selected = form.cuisines.includes(cuisine);
                      return (
                        <Chip
                          key={cuisine}
                          role="checkbox"
                          label={cuisine}
                          selected={selected}
                          disabled={!selected && form.cuisines.length >= MAX_CUISINES}
                          onPress={() => update({ cuisines: toggleCuisine(form.cuisines, cuisine) })}
                        />
                      );
                    })}
                  </View>
                </FieldShell>
              </View>
            )}
            {field('contactPhone', 'Outlet phone', { hint: '10-digit mobile number', keyboardType: 'phone-pad', maxLength: 13 })}
          </>
        );
      case 'address':
        return (
          <View onLayout={place('outletAddress')}>
            <OutletAddressSearch
              address={form.outletAddress}
              hasPin={form.latitude !== null && form.longitude !== null}
              error={errors.outletAddress}
              inputRef={(input) => {
                inputs.current.outletAddress = input;
              }}
              onPick={(found) => update({ outletAddress: found.formattedAddress, latitude: found.latitude, longitude: found.longitude })}
              onEditAddress={(outletAddress) => update({ outletAddress })}
            />
          </View>
        );
      case 'owner':
        return (
          <>
            {field('ownerName', 'Full name', { autoCapitalize: 'words', maxLength: 100 })}
            {field('ownerEmail', 'Email (optional)', { keyboardType: 'email-address', autoCapitalize: 'none', maxLength: 255 })}
          </>
        );
      case 'papers':
        return (
          <>
            {field('fssaiNumber', 'FSSAI licence number', { hint: '14 digits', keyboardType: 'number-pad', maxLength: 17 })}
            {field('fssaiExpiry', 'FSSAI valid until (optional)', { hint: 'Year, month, day. For example 2027-03-31', maxLength: 10 })}
            {field('panNumber', 'PAN of the business or owner', { hint: 'For example ABCDE1234F', autoCapitalize: 'characters', maxLength: 10 })}
            {field('gstin', 'GSTIN (if you have one)', { hint: '15 letters and numbers', autoCapitalize: 'characters', maxLength: 15 })}
          </>
        );
      case 'bank':
        return (
          <>
            {field('bankAccountHolder', 'Account holder name', { autoCapitalize: 'words', maxLength: 100 })}
            {field('bankAccountNumber', 'Account number', {
              hint: previous ? `Type it again. Last time: ${previous.bankAccountNumberMasked}` : '9 to 18 digits',
              keyboardType: 'number-pad',
              maxLength: 22,
            })}
            {field('bankAccountNumberConfirm', 'Account number again', { keyboardType: 'number-pad', maxLength: 22 })}
            {field('bankIfsc', 'IFSC', { hint: 'For example HDFC0001234', autoCapitalize: 'characters', maxLength: 11 })}
          </>
        );
    }
  };

  return (
    <PartnerOnboarding
      caption={onCancel ? 'Change your application' : words.formTitle}
      onExit={leave}
      exitLabel={onCancel ? 'Cancel' : 'Log out'}
      disabled={isSubmitting}
      scrollRef={scrollRef}
      footer={
        <>
          {serverError ? <Text style={styles.error} accessibilityRole="alert">{serverError}</Text> : null}
          <View style={styles.actions}>
            {step > 0 && <Button title="Back" variant="secondary" disabled={isSubmitting} onPress={back} />}
            <Button
              style={styles.next}
              title={step === REVIEW ? 'Send for checking' : fromReview ? 'Done' : 'Next'}
              loading={isSubmitting}
              onPress={step === REVIEW ? submit : next}
            />
          </View>
        </>
      }
    >
      <StepProgress step={step + 1} total={REVIEW} label={progress} />
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      {onCancel && myApplication?.rejectionReason && step < REVIEW ? <OnboardingNotice error>{`To fix: ${myApplication.rejectionReason}`}</OnboardingNotice> : null}

      {step === REVIEW ? (
        <>
          {reviewRows(form, words.name).map((rows, index) => (
            <View key={REGISTRATION_STEPS[index].key} style={styles.review}>
              <View style={styles.reviewText}>
                {rows.map(({ label, value }) => (
                  <View key={label}>
                    <Text style={styles.reviewLabel}>{label}</Text>
                    <Text style={styles.reviewValue}>{value}</Text>
                  </View>
                ))}
              </View>
              <Button
                title="Edit"
                variant="quiet"
                accessibilityLabel={`Edit: ${titles[index]}`}
                disabled={isSubmitting}
                onPress={() => {
                  setFromReview(true);
                  goTo(index);
                }}
              />
            </View>
          ))}
          <Text style={styles.hint}>Fleet24 checks these details before you can take orders.</Text>
        </>
      ) : (
        <View
          key={step}
          style={styles.form}
          onLayout={(event) => {
            tops.current.form = event.nativeEvent.layout.y;
          }}
        >
          {stepBody()}
        </View>
      )}
    </PartnerOnboarding>
  );
};

const styles = appStyles({
  title: { fontSize: 24, lineHeight: 30, fontWeight: '800', color: colors.textPrimary },
  form: { gap: spacing.xl },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  next: { flexGrow: 1, flexBasis: 0 },
  error: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.rejectedDark },
  review: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingLeft: spacing.lg, paddingRight: spacing.xs, paddingVertical: spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: borderRadius.lg, backgroundColor: colors.surface },
  reviewText: { flex: 1, minWidth: 0, gap: spacing.md, paddingVertical: spacing.xs },
  reviewLabel: { fontSize: 13, lineHeight: 18, color: colors.textSecondary },
  reviewValue: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.textPrimary },
  hint: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
});
