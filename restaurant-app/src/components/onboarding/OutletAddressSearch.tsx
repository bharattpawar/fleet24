import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { onboardingApi, PlaceSuggestion } from '../../api/onboardingApi';
import { appStyles } from '../../theme/appStyles';
import { colors, spacing } from '../../theme/tokens';
import { Field } from '../ui/Field';

const newSessionToken = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

interface AddressSearchProps {
  address: string;
  hasPin: boolean;
  error?: string;
  /** The field to fix when `error` is set. */
  inputRef?: React.Ref<React.ComponentRef<typeof TextInput>>;
  disabled?: boolean;
  onPick: (place: { latitude: number; longitude: number; formattedAddress: string }) => void;
  onEditAddress: (address: string) => void;
}

/** Search the outlet on Google (through the backend) so it gets an exact map pin; the text stays editable. */
export const OutletAddressSearch: React.FC<AddressSearchProps> = ({ address, hasPin, error, inputRef, disabled, onPick, onEditAddress }) => {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [nothingFor, setNothingFor] = useState<string | null>(null);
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
        if (!cancelled) {
          setSuggestions(results);
          setNothingFor(results.length === 0 ? text : null);
        }
      } catch {
        if (!cancelled) setSearchError('Could not search right now. Check your network and try again.');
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
    <View style={styles.group}>
      <Field
        inputRef={hasPin ? undefined : inputRef}
        label={hasPin ? 'Search again' : 'Search your address'}
        placeholder="Shop name, street or area"
        autoCorrect={false}
        editable={!disabled}
        value={query}
        onChangeText={(text) => {
          setQuery(text);
          setNothingFor(null);
          if (text.trim().length < 3) setSuggestions([]);
        }}
        error={searchError ?? (hasPin ? undefined : error)}
        hint="Pick a result, so riders reach the right door."
      />
      {isSearching ? (
        <View style={styles.searching}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={styles.quiet}>Searching</Text>
        </View>
      ) : null}
      {nothingFor && nothingFor === query.trim() ? <Text style={styles.quiet}>No place found. Try the street or area name.</Text> : null}
      {suggestions.length > 0 && (
        <View>
          {suggestions.map((s) => (
            <TouchableOpacity key={s.placeId} accessibilityRole="button" accessibilityLabel={`Use ${s.primaryText}`} style={styles.suggestion} onPress={() => pick(s)}>
              <Ionicons name="location-outline" size={20} color={colors.primary} />
              <View style={styles.flex}>
                <Text style={styles.suggestionTitle}>{s.primaryText}</Text>
                {s.secondaryText ? <Text style={styles.quiet}>{s.secondaryText}</Text> : null}
              </View>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {hasPin ? (
        <>
          <View style={styles.pinned}>
            <Ionicons name="checkmark-circle" size={20} color={colors.primary} />
            <Text style={styles.pinnedText}>Place found on the map</Text>
          </View>
          <Field
            inputRef={inputRef}
            label="Full address"
            multiline
            maxLength={500}
            editable={!disabled}
            value={address}
            onChangeText={onEditAddress}
            error={error}
            hint="Add the shop number or floor if it is missing."
          />
        </>
      ) : null}
    </View>
  );
};

const styles = appStyles({
  flex: { flex: 1, minWidth: 0 },
  group: { gap: spacing.md },
  searching: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  quiet: { fontSize: 13, lineHeight: 18, color: colors.textSecondary },
  suggestion: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  suggestionTitle: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.textPrimary },
  pinned: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  pinnedText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.primary },
});
