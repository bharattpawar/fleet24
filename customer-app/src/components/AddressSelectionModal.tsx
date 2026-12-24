import { appStyles } from '../theme/appStyles';
import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  ScrollView,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, spacing, borderRadius } from '../theme/tokens';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { Button } from './Button';
import { ListRow, RowGroup } from './ListRow';
import { LocationPicker, LocationPickerHandle, PickedAddress } from './location/LocationPicker';

export interface Address {
  id: string;
  label?: string;
  addressLine1: string;
  addressLine2?: string;
  landmark?: string;
  city?: string;
  postalCode: string;
  latitude: string;
  longitude: string;
  isDefault?: boolean;
  /** Set by the API for addresses saved before map pinning; they must be re-pinned before checkout. */
  needsLocationConfirmation?: boolean;
  /** False when the address is outside every active service area (orders are blocked there). */
  isServiceable?: boolean;
  serviceZoneName?: string | null;
}

interface AddressSelectionModalProps {
  visible: boolean;
  addresses: Address[];
  selectedAddressId: string | null;
  onSelectAddress: (address: Address) => void;
  onAddAddress: (newAddress: Omit<Address, 'id'>) => Promise<void>;
  /** Saves a re-pinned/edited address. Without it, unconfirmed addresses cannot be re-pinned here. */
  onUpdateAddress?: (addressId: string, changes: Partial<Omit<Address, 'id'>>) => Promise<Address>;
  /** Open straight into re-pinning this address (e.g. checkout found an unconfirmed location). */
  repinAddress?: Address | null;
  onClose: () => void;
}

export const AddressSelectionModal: React.FC<AddressSelectionModalProps> = ({
  visible,
  addresses,
  selectedAddressId,
  onSelectAddress,
  onAddAddress,
  onUpdateAddress,
  repinAddress,
  onClose,
}) => {
  const insets = useSafeAreaInsets();
  const pickerRef = useRef<LocationPickerHandle>(null);
  const [picker, setPicker] = useState<null | { mode: 'create'; locate?: boolean } | { mode: 'repin'; address: Address }>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (visible && repinAddress && onUpdateAddress) setPicker({ mode: 'repin', address: repinAddress });
      if (!visible) setPicker(null);
    }, 0);
    return () => clearTimeout(timer);
  }, [visible, repinAddress, onUpdateAddress]);

  const closeAll = () => {
    setPicker(null);
    onClose();
  };

  const handlePicked = async (picked: PickedAddress) => {
    if (picker?.mode === 'repin' && onUpdateAddress) {
      const updated = await onUpdateAddress(picker.address.id, picked);
      onSelectAddress(updated);
    } else {
      await onAddAddress({ ...picked, isDefault: addresses.length === 0 });
    }
    closeAll();
  };

  const handleTapAddress = (item: Address) => {
    if (item.needsLocationConfirmation && onUpdateAddress) {
      setPicker({ mode: 'repin', address: item });
      return;
    }
    onSelectAddress(item);
    onClose();
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={() => (pickerRef.current ? pickerRef.current.back() : onClose())}
    >
      <StatusBar style="dark" />
      {/* Android draws this sheet full screen, under the status bar and camera. */}
      <View style={[styles.sheet, Platform.OS === 'android' && { paddingTop: insets.top }]}>
      {picker ? (
        <LocationPicker
          ref={pickerRef}
          initial={picker.mode === 'repin' ? picker.address : undefined}
          title={picker.mode === 'repin' ? 'Confirm delivery location' : undefined}
          locateFirst={picker.mode === 'create' && picker.locate}
          onCancel={() => setPicker(null)}
          onSubmit={handlePicked}
        />
      ) : (
        <View style={styles.container}>
          <View style={styles.header}>
            <Text style={styles.headerTitle} accessibilityRole="header">Select delivery address</Text>
            <TouchableOpacity
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={styles.closeBtn}
            >
              <Ionicons name="close" size={24} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={styles.content}>
            <RowGroup>
              <ListRow icon="locate" label="Use current location" onPress={() => setPicker({ mode: 'create', locate: true })} />
            </RowGroup>

            {addresses.length > 0 && (
              <View style={styles.saved} accessibilityRole="radiogroup">
                <Text style={styles.heading} accessibilityRole="header">Saved addresses</Text>
                {addresses.map((item) => {
                  const isSelected = item.id === selectedAddressId;
                  const needsPin = !!item.needsLocationConfirmation;
                  return (
                    <TouchableOpacity
                      key={item.id}
                      style={[styles.address, isSelected && styles.addressSelected]}
                      activeOpacity={0.7}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: isSelected }}
                      accessibilityHint={needsPin ? 'Opens the map to confirm this address location' : undefined}
                      onPress={() => handleTapAddress(item)}
                    >
                      <Ionicons name={iconFor(item.label)} size={22} color={colors.primary} />
                      <View style={styles.grow}>
                        <Text style={styles.label}>{item.label || 'Saved address'}{item.isDefault ? <Text style={styles.line}> · Default</Text> : null}</Text>
                        <Text style={styles.line} numberOfLines={2}>
                          {[item.addressLine1, item.addressLine2, item.landmark && `Near ${item.landmark}`, [item.city, item.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ')}
                        </Text>
                        {needsPin && <Text style={styles.confirm}>Confirm location</Text>}
                      </View>
                      {isSelected && <Ionicons name="checkmark-circle" size={24} color={colors.primary} />}
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            <Button title="Add new address" variant="secondary" icon={<Ionicons name="add" size={20} color={colors.primary} />} onPress={() => setPicker({ mode: 'create' })} />
          </ScrollView>
        </View>
      )}
      </View>
    </Modal>
  );
};

function iconFor(label = ''): keyof typeof Ionicons.glyphMap {
  const name = label.toLowerCase();
  if (name.includes('hostel') || name.includes('campus')) return 'school-outline';
  if (name.includes('office') || name.includes('work')) return 'briefcase-outline';
  return name.includes('home') ? 'home-outline' : 'location-outline';
}

const styles = appStyles({
  sheet: { flex: 1, backgroundColor: colors.background },
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: spacing.lg, paddingRight: spacing.sm, paddingVertical: spacing.sm },
  headerTitle: { flex: 1, fontSize: 20, lineHeight: 26, fontWeight: '800', color: colors.textPrimary },
  closeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxl, gap: spacing.xl },
  saved: { gap: spacing.sm },
  heading: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: colors.textPrimary },
  address: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg, backgroundColor: colors.surface, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border },
  addressSelected: { borderColor: colors.primary, backgroundColor: colors.surfaceGreen },
  grow: { flex: 1, minWidth: 0 },
  label: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: colors.textPrimary },
  line: { fontSize: 14, lineHeight: 20, fontWeight: '400', color: colors.textSecondary },
  confirm: { marginTop: spacing.xs, fontSize: 12, lineHeight: 17, fontWeight: '700', color: colors.warningText },
});
