import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme/tokens';
import { PartnerOnboarding, OnboardingSection, OnboardingField, OnboardingNotice, OnboardingSubmit, ui } from '../components/onboarding/PartnerOnboarding';
import { useRestaurantAuth } from '../context/RestaurantAuthContext';
import { onboardingApi, PlaceSuggestion } from '../api/onboardingApi';
import {
  CUISINE_OPTIONS,
  MAX_CUISINES,
  emptyRestaurantForm,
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

const PARTNER_TYPES: Array<{ id: PartnerVertical; label: string }> = [
  { id: 'restaurant', label: 'Restaurant' },
  { id: 'grocery', label: 'Grocery shop' },
];

const newSessionToken = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** "Register your restaurant": the details Swiggy/Zomato ask for, as numbers. Admin verifies before approving. */
export const RestaurantRegistrationScreen: React.FC<Props> = ({ onCancel, onSubmitted }) => {
  const { submitApplication, myApplication, logout } = useRestaurantAuth();
  const previous = myApplication?.application ?? null;

  const [form, setForm] = useState<RestaurantRegistrationForm>(() =>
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
  const isGrocery = form.vertical === 'grocery';
  const words = partnerWording(form.vertical);
  const [errors, setErrors] = useState<RestaurantFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const update = (patch: Partial<RestaurantRegistrationForm>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setErrors((prev) => {
      const next = { ...prev };
      (Object.keys(patch) as Array<keyof RestaurantRegistrationForm>).forEach((k) => delete next[k]);
      if ('latitude' in patch) delete next.outletAddress;
      return next;
    });
  };

  const submit = async () => {
    if (isSubmitting) return;
    const found = validateRestaurantForm(form);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setServerError('Please fix the highlighted fields.');
      scrollRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    setIsSubmitting(true);
    setServerError(null);
    try {
      await submitApplication(toApplicationPayload(form, myApplication?.vertical));
      onSubmitted?.();
    } catch (err: unknown) {
      setServerError(err instanceof Error && err.message ? err.message : 'Could not submit. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const field = (
    key: keyof RestaurantRegistrationForm,
    label: string,
    props: React.ComponentProps<typeof TextInput> = {},
  ) => (
      <OnboardingField
        label={label}
        error={errors[key]}
        value={String(form[key] ?? '')}
        onChangeText={(text) => update({ [key]: text } as Partial<RestaurantRegistrationForm>)}
        editable={!isSubmitting}
        {...props}
      />
  );

  return (
    <PartnerOnboarding role={isGrocery ? 'grocery' : 'restaurant'} title={onCancel ? 'Let’s get the details right.' : words.heroTitle}
      description={words.heroText}
      onExit={onCancel ?? logout} exitLabel={onCancel ? 'Back' : 'Log out'} disabled={isSubmitting} scrollRef={scrollRef}>
          <View style={styles.formIntro}>
            <Text style={styles.formEyebrow}>{words.formEyebrow}</Text>
            <Text style={styles.formTitle}>{onCancel ? 'Update your application' : words.formTitle}</Text>
            <Text style={ui.body}>{words.formHint}</Text>
          </View>
          <OnboardingNotice icon="document-text-outline">{words.documentsNotice}</OnboardingNotice>
          {serverError ? <OnboardingNotice error>{serverError}</OnboardingNotice> : null}

          <OnboardingSection number="01" icon="storefront-outline" title={words.detailsTitle} description={words.detailsHint}>
            <Text style={ui.label}>What do you run?</Text>
            <View style={styles.chips} accessibilityRole="radiogroup">
              {PARTNER_TYPES.map(({ id, label }) => {
                const selected = form.vertical === id;
                return (
                  <TouchableOpacity
                    key={id}
                    accessibilityRole="radio"
                    accessibilityLabel={label}
                    accessibilityState={{ checked: selected }}
                    style={[styles.chip, selected && styles.chipSelected]}
                    disabled={isSubmitting}
                    onPress={() => update({ vertical: id })}
                    activeOpacity={0.85}
                  >
                    {selected ? <Ionicons name="checkmark" size={13} color={colors.primary} /> : null}<Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {field('restaurantName', words.name, { placeholder: 'As customers will see it', autoCapitalize: 'words', maxLength: 100 })}
            {!isGrocery && <>
            <View style={styles.cuisineLabel}><Text style={ui.label}>Cuisines</Text><Text style={styles.cuisineCount}>{form.cuisines.length}/{MAX_CUISINES} selected</Text></View>
            <View style={styles.chips}>
              {CUISINE_OPTIONS.map((cuisine) => {
                const selected = form.cuisines.includes(cuisine);
                return (
                  <TouchableOpacity
                    key={cuisine}
                    accessibilityRole="button"
                    accessibilityLabel={`Cuisine ${cuisine}`}
                    accessibilityState={{ selected }}
                    style={[styles.chip, selected && styles.chipSelected]}
                    disabled={isSubmitting}
                    onPress={() => update({ cuisines: toggleCuisine(form.cuisines, cuisine) })}
                    activeOpacity={0.85}
                  >
                    {selected ? <Ionicons name="checkmark" size={13} color={colors.primary} /> : null}<Text style={[styles.chipText, selected && styles.chipTextSelected]}>{cuisine}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {errors.cuisines ? <Text style={styles.errorText}>{errors.cuisines}</Text> : null}
            </>}
            {field('contactPhone', 'Outlet phone number', { placeholder: '10-digit mobile', keyboardType: 'phone-pad', maxLength: 13 })}
          </OnboardingSection>

          <OnboardingSection number="02" icon="location-outline" title={words.locationTitle} description="Choose a search result to pin the exact pickup location.">
            <OutletAddressSearch
              address={form.outletAddress}
              hasPin={form.latitude !== null && form.longitude !== null}
              error={errors.outletAddress}
              onPick={(place) => update({ outletAddress: place.formattedAddress, latitude: place.latitude, longitude: place.longitude })}
              onEditAddress={(outletAddress) => update({ outletAddress })}
            />
          </OnboardingSection>

          <OnboardingSection number="03" icon="person-outline" title={words.ownerTitle} description="Who should our team get in touch with?">
            {field('ownerName', 'Owner full name', { autoCapitalize: 'words', maxLength: 100 })}
            {field('ownerEmail', 'Email (optional)', { keyboardType: 'email-address', autoCapitalize: 'none', maxLength: 255 })}
          </OnboardingSection>

          <OnboardingSection number="04" icon="shield-checkmark-outline" title="A little paperwork" description="Your business details, ready for verification.">
            {field('fssaiNumber', 'FSSAI licence number', { placeholder: '14 digits', keyboardType: 'number-pad', maxLength: 17 })}
            {field('fssaiExpiry', 'FSSAI valid until (optional)', { placeholder: 'YYYY-MM-DD', maxLength: 10 })}
            {field('panNumber', 'PAN (business or owner)', { placeholder: 'ABCDE1234F', autoCapitalize: 'characters', maxLength: 10 })}
            {field('gstin', 'GSTIN (if registered)', { placeholder: '15 characters', autoCapitalize: 'characters', maxLength: 15 })}
          </OnboardingSection>

          <OnboardingSection number="05" icon="wallet-outline" title="Where your payouts go" description="Double-check these details before you submit.">
            {field('bankAccountHolder', 'Account holder name', { autoCapitalize: 'words', maxLength: 100 })}
            {field('bankAccountNumber', 'Account number', {
              placeholder: previous ? `Re-enter (was ${previous.bankAccountNumberMasked})` : '9 to 18 digits',
              keyboardType: 'number-pad',
              maxLength: 22,
            })}
            {field('bankAccountNumberConfirm', 'Confirm account number', { keyboardType: 'number-pad', maxLength: 22 })}
            {field('bankIfsc', 'IFSC', { placeholder: 'HDFC0001234', autoCapitalize: 'characters', maxLength: 11 })}
          </OnboardingSection>

          <OnboardingSubmit label="Submit for review" busy={isSubmitting} onPress={submit} />
          <Text style={ui.submitHint}>Our team will review your details before you can start accepting orders.</Text>
    </PartnerOnboarding>
  );
};

interface AddressSearchProps {
  address: string;
  hasPin: boolean;
  error?: string;
  onPick: (place: { latitude: number; longitude: number; formattedAddress: string }) => void;
  onEditAddress: (address: string) => void;
}

/** Search the outlet on Google (through the backend) so it gets an exact map pin; the text stays editable. */
const OutletAddressSearch: React.FC<AddressSearchProps> = ({ address, hasPin, error, onPick, onEditAddress }) => {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const sessionToken = useMemo(() => ({ current: newSessionToken() }), []);

  useEffect(() => {
    const text = query.trim();
    if (text.length < 3) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsSearching(true);
      setSearchError(null);
      try {
        const results = await onboardingApi.searchPlaces(text, sessionToken.current);
        if (!cancelled) setSuggestions(results);
      } catch {
        if (!cancelled) setSearchError('Could not search right now. Check your connection and try again.');
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, sessionToken]);

  const pick = async (s: PlaceSuggestion) => {
    setIsSearching(true);
    setSearchError(null);
    try {
      const place = await onboardingApi.placeDetails(s.placeId, sessionToken.current);
      onPick(place);
      setQuery('');
      setSuggestions([]);
      sessionToken.current = newSessionToken(); // a pick ends Google's billing session
    } catch {
      setSearchError('Could not load that place. Try another result.');
    } finally {
      setIsSearching(false);
    }
  };

  return (
    <View>
      <Text style={styles.label}>Search your outlet</Text>
      <View style={[styles.searchRow, error && !hasPin && styles.inputError]}>
        <Ionicons name="search" size={16} color={colors.textMuted} />
        <TextInput
          accessibilityLabel="Search outlet address"
          style={styles.searchInput}
          value={query}
          onChangeText={(text) => {
            setQuery(text);
            if (text.trim().length < 3) setSuggestions([]);
          }}
          placeholder="Shop name, street or area"
          placeholderTextColor={colors.textMuted}
          autoCorrect={false}
        />
        {isSearching ? <ActivityIndicator size="small" color={colors.primary} /> : null}
      </View>
      {searchError ? <Text style={styles.errorText}>{searchError}</Text> : null}
      {suggestions.map((s) => (
        <TouchableOpacity
          key={s.placeId}
          accessibilityRole="button"
          accessibilityLabel={`Use ${s.primaryText}`}
          style={styles.suggestion}
          onPress={() => pick(s)}
        >
          <Ionicons name="location-outline" size={16} color={colors.primary} />
          <View style={styles.flex}>
            <Text style={styles.suggestionTitle}>{s.primaryText}</Text>
            {s.secondaryText ? <Text style={styles.suggestionSub}>{s.secondaryText}</Text> : null}
          </View>
        </TouchableOpacity>
      ))}

      {hasPin ? (
        <View>
          <View style={styles.pinRow}>
            <Ionicons name="checkmark-circle" size={16} color={colors.ready} />
            <Text style={styles.pinText}>Location pinned. Add shop number or floor below if needed.</Text>
          </View>
          <TextInput
            accessibilityLabel="Outlet address"
            style={[styles.input, styles.multiline]}
            value={address}
            onChangeText={onEditAddress}
            multiline
            maxLength={500}
          />
        </View>
      ) : null}
      {error && !hasPin ? <Text style={styles.errorText}>{error}</Text> : null}
    </View>
  );
};

const styles = appStyles({
  formIntro: { gap: 7, paddingHorizontal: 4, paddingTop: 4, paddingBottom: 4 },
  formEyebrow: { fontFamily: 'StartupBold', fontSize: 11, letterSpacing: 1.2, color: '#647A54' },
  formTitle: { fontFamily: 'StartupBold', fontSize: 26, lineHeight: 33, letterSpacing: -0.7, color: colors.primary },
  label: { ...ui.label, marginBottom: 8 },
  input: ui.input,
  inputError: ui.inputError,
  errorText: ui.errorText,
  flex: { flex: 1, minWidth: 0 },
  multiline: { minHeight: 85, textAlignVertical: 'top', marginTop: 12 },
  cuisineLabel: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cuisineCount: { fontFamily: 'StartupRegular', fontSize: 11, color: '#6B7B60' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 13, paddingVertical: 10, borderRadius: 13, borderWidth: 1, borderColor: '#E1E7DA', backgroundColor: '#FAFCF7', flexDirection: 'row', alignItems: 'center', gap: 5 },
  chipSelected: { backgroundColor: '#E7F0D5', borderColor: '#7C9E64' },
  chipText: { fontFamily: 'StartupRegular', fontSize: 12, color: '#4D6042' },
  chipTextSelected: { fontFamily: 'StartupBold', color: colors.primary },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#FAFCF7', borderWidth: 1, borderColor: '#DDE5D7', borderRadius: 13, paddingHorizontal: 13 },
  searchInput: { flex: 1, minWidth: 0, minHeight: 52, paddingVertical: 13, fontFamily: 'StartupRegular', fontSize: 14, color: colors.textPrimary },
  suggestion: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: '#E9EEDF' },
  suggestionTitle: { fontFamily: 'StartupBold', fontSize: 13, color: colors.primary },
  suggestionSub: { fontFamily: 'StartupRegular', fontSize: 12, color: '#65765A', marginTop: 3, lineHeight: 18 },
  pinRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 14, backgroundColor: '#EDF4E5', padding: 10, borderRadius: 11 },
  pinText: { fontFamily: 'StartupRegular', fontSize: 12, lineHeight: 18, color: colors.primary, flex: 1 },
});
