import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, Text, TextInput, View } from 'react-native';
import Constants from 'expo-constants';
import { appStyles } from '../theme/appStyles';
import { borderRadius, colors, spacing } from '../theme/tokens';
import { useDeliveryLocation } from '../context/DeliveryLocationContext';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../api/client';
import { USE_MOCK_DATA, MOCK_USER_PROFILE, MOCK_ADDRESSES } from '../api/mockData';
import { preferenceStorage } from '../api/storage';
import { openPublicPage } from '../utils/publicPages';
import { warn } from '../utils/haptics';
import { AddressSelectionModal } from '../components/AddressSelectionModal';
import { Button } from '../components/Button';
import { ListRow, RowGroup, SwitchRow } from '../components/ListRow';
import { ScreenHeader } from '../components/ScreenHeader';
import { confirm } from '../components/ui/ConfirmSheet';
import { showToast } from '../components/ui/Toast';

interface ProfileScreenProps {
  onRequireAuth: () => void;
  onOpenOrders: () => void;
  onOpenEatList: () => void;
  onOpenFavourites: () => void;
}

const version = Constants.expoConfig?.version;

export const ProfileScreen: React.FC<ProfileScreenProps> = ({ onRequireAuth, onOpenOrders, onOpenEatList, onOpenFavourites }) => {
  const { addresses, selectedAddress, selectAddress, addAddress, updateAddress } = useDeliveryLocation();
  const { user, isAuthenticated, logout, refreshProfile } = useAuth();
  const activeUser = USE_MOCK_DATA ? MOCK_USER_PROFILE : user;
  const isUserAuthenticated = USE_MOCK_DATA ? true : isAuthenticated;
  const savedAddresses = USE_MOCK_DATA ? MOCK_ADDRESSES : addresses;

  const [isEditing, setIsEditing] = useState(false);
  const [fullName, setFullName] = useState(activeUser?.fullName || '');
  const [nameError, setNameError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [addressesOpen, setAddressesOpen] = useState(false);

  // Null until the server says; the row is not shown before that.
  const [offers, setOffers] = useState<boolean | null>(null);
  const userId = activeUser?.id;
  useEffect(() => {
    if (!userId || USE_MOCK_DATA) return;
    let current = true;
    apiRequest<{ offers: boolean }>('/users/me/notification-settings').then((settings) => { if (current) setOffers(settings.offers); }).catch(() => {});
    return () => { current = false; };
  }, [userId]);

  const changeOffers = async (next: boolean) => {
    setOffers(next);
    try {
      await apiRequest('/users/me/notification-settings', { method: 'PATCH', body: JSON.stringify({ offers: next }) });
    } catch {
      setOffers(!next);
      showToast({ message: 'Not saved. Check your internet and try again.' });
    }
  };

  const deleteAccount = () => {
    confirm({
      title: 'Delete your account?',
      message: 'Your profile, saved addresses, cart and saved items will be deleted. Required transaction records are retained for refunds and accounting. Outstanding orders or partner obligations can delay completion. This cannot be undone.',
      confirmLabel: 'Delete account',
      destructive: true,
      onConfirm: async () => {
        if (USE_MOCK_DATA) { Alert.alert('Preview mode', 'Account deletion is unavailable with mock data.'); return; }
        setIsDeleting(true);
        try {
          const result = await apiRequest<{ status: string; message: string }>('/users/me', { method: 'DELETE' });
          await preferenceStorage.set('fleet24_selected_address_id', null);
          await preferenceStorage.set('fleet24_guest_cart', null);
          await logout();
          Alert.alert(result.status === 'completed' ? 'Account deleted' : 'Deletion requested', result.message);
        } catch (error) {
          Alert.alert('Could not delete account', error instanceof Error ? error.message : 'Please try again.');
        } finally { setIsDeleting(false); }
      },
    });
  };

  const askToLogOut = () => {
    confirm({
      title: 'Log out?',
      message: 'Are you sure you want to log out of Fleet24?',
      confirmLabel: 'Log out',
      destructive: true,
      onConfirm: () => {
        if (USE_MOCK_DATA) Alert.alert('Mock Mode', 'Log out is disabled while previewing mock data.');
        else logout();
      },
    });
  };

  const handleSaveProfile = async () => {
    if (fullName.trim().length < 2) {
      warn();
      setNameError('Name must be at least 2 characters long.');
      return;
    }

    if (USE_MOCK_DATA) {
      setIsSaving(true);
      setTimeout(() => {
        setIsSaving(false);
        setIsEditing(false);
        showToast({ message: 'Your profile details have been saved.' });
      }, 400);
      return;
    }

    try {
      setIsSaving(true);
      await apiRequest('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ fullName: fullName.trim() }),
      });
      await refreshProfile();
      setIsEditing(false);
      showToast({ message: 'Your profile details have been saved.' });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Update failed';
      setNameError(msg);
    } finally {
      setIsSaving(false);
    }
  };

  const help = <RowGroup><ListRow icon="help-buoy-outline" label="Help & Support" onPress={() => void openPublicPage('support')} /></RowGroup>;
  const legal = (
    <>
      <ListRow icon="shield-checkmark-outline" label="Privacy Policy" onPress={() => void openPublicPage('privacy')} />
      <ListRow icon="document-text-outline" label="Terms of Service" onPress={() => void openPublicPage('terms')} />
    </>
  );
  const footer = version ? <Text style={styles.version}>Fleet24 {version}</Text> : null;

  if (!isUserAuthenticated || !activeUser) {
    return (
      <ScrollView style={styles.container} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <ScreenHeader title="Profile" />
        <View style={styles.card}>
          <Text style={styles.name}>Sign in to see your orders and addresses</Text>
          <Button title="Sign in" onPress={onRequireAuth} />
        </View>
        {help}
        <RowGroup>
          {legal}
          <ListRow icon="trash-outline" label="Request account deletion" onPress={() => void openPublicPage('account-deletion')} />
        </RowGroup>
        {footer}
      </ScrollView>
    );
  }

  return (
    <>
      <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <ScreenHeader title="Profile" />

        <View style={styles.card}>
          {isEditing ? (
            <>
              <TextInput
                value={fullName}
                onChangeText={(text) => { setFullName(text); setNameError(null); }}
                accessibilityLabel="Your name"
                autoComplete="name"
                style={[styles.input, nameError ? styles.inputWrong : null]}
                autoFocus
              />
              {nameError ? <Text accessibilityRole="alert" style={styles.error}>{nameError}</Text> : null}
              <View style={styles.buttons}>
                <Button title="Cancel" variant="secondary" size="sm" disabled={isSaving} onPress={() => { setIsEditing(false); setNameError(null); }} style={styles.grow} />
                <Button title="Save" size="sm" loading={isSaving} onPress={handleSaveProfile} style={styles.grow} />
              </View>
            </>
          ) : (
            <View style={styles.person}>
              <View style={styles.grow}>
                <Text style={styles.name}>{activeUser.fullName}</Text>
                {activeUser.phone ? <Text style={styles.phone}>{`+91 ${activeUser.phone.replace(/^\+91/, '')}`}</Text> : null}
              </View>
              <Button title="Edit" variant="quiet" size="sm" onPress={() => { setFullName(activeUser.fullName); setIsEditing(true); }} />
            </View>
          )}
        </View>

        <RowGroup>
          <ListRow icon="receipt-outline" label="Your orders" onPress={onOpenOrders} />
          <ListRow icon="bookmark-outline" label="Eat List" onPress={onOpenEatList} />
          <ListRow icon="heart-outline" label="Favourites" onPress={onOpenFavourites} />
          <ListRow icon="location-outline" label="Saved addresses" detail={savedAddresses.length ? String(savedAddresses.length) : undefined} onPress={() => setAddressesOpen(true)} />
        </RowGroup>
        {offers !== null && (
          <RowGroup>
            <SwitchRow icon="notifications-outline" label="Offers and news" detail="Order updates always come" value={offers} onChange={(next) => void changeOffers(next)} />
          </RowGroup>
        )}
        {help}
        <RowGroup>
          {legal}
          <ListRow icon="trash-outline" label={isDeleting ? 'Deleting account…' : 'Delete account'} danger quiet disabled={isDeleting} onPress={deleteAccount} />
        </RowGroup>
        <RowGroup><ListRow icon="log-out-outline" label="Log out" quiet onPress={askToLogOut} /></RowGroup>
        {footer}
      </ScrollView>

      <AddressSelectionModal
        visible={addressesOpen}
        addresses={savedAddresses}
        selectedAddressId={selectedAddress?.id ?? null}
        onSelectAddress={selectAddress}
        onAddAddress={async (address) => { await addAddress(address); }}
        onUpdateAddress={updateAddress}
        onClose={() => setAddressesOpen(false)}
      />
    </>
  );
};

const styles = appStyles({
  container: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.lg },
  card: { padding: spacing.lg, gap: spacing.md, backgroundColor: colors.surface, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border },
  person: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  grow: { flex: 1, minWidth: 0 },
  name: { fontSize: 20, lineHeight: 26, fontWeight: '800', color: colors.textPrimary },
  phone: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  input: { minHeight: 52, paddingHorizontal: spacing.md, borderWidth: 1, borderColor: colors.controlBorder, borderRadius: borderRadius.md, fontSize: 16, color: colors.textPrimary },
  inputWrong: { borderColor: colors.error },
  error: { fontSize: 14, lineHeight: 20, color: colors.error },
  buttons: { flexDirection: 'row', gap: spacing.md },
  version: { fontSize: 12, lineHeight: 17, color: colors.textSecondary, textAlign: 'center' },
});
