import React from 'react';
import { View, Text, TouchableOpacity, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, borderRadius } from '../theme/tokens';
import { useRestaurantAuth } from '../context/RestaurantAuthContext';
import { Button } from '../components/ui/Button';
import { confirm } from '../components/ui/ConfirmSheet';
import { appStyles } from '../theme/appStyles';
import { partnerWording } from '../utils/partnerWording';
import { emailSupport, SUPPORT_EMAIL } from '../utils/support';

interface RestaurantProfileScreenProps {
  onNavigateToOutlets?: () => void;
}

export const RestaurantProfileScreen: React.FC<RestaurantProfileScreenProps> = ({
  onNavigateToOutlets,
}) => {
  const { staffUser, activeOutlet, logout, outlets, permissions, vertical } = useRestaurantAuth();
  const words = partnerWording(vertical);

  const handleLogout = () => confirm({
    title: 'Log out?',
    message: 'You will need a new code on your phone to sign in again.',
    confirmLabel: 'Log out',
    destructive: true,
    onConfirm: logout,
  });

  const role = staffUser?.isOwner || staffUser?.resolvedRole === 'owner'
    ? 'Owner'
    : activeOutlet?.designation || staffUser?.designation || words.crew;
  const shopName = activeOutlet?.restaurantName || staffUser?.restaurantName;

  // Only what this person can do. What they cannot do is not listed.
  const abilities = [
    permissions.canAcceptOrders && 'Accept or decline orders',
    permissions.canUpdateKitchenStatus && words.canPrepare,
    permissions.canToggleOrderAcceptance && 'Start or pause new orders',
    permissions.canToggleItemAvailability && words.canStock,
    permissions.canManageMenu && words.canEditItems,
    permissions.canUpdateOperatingHours && 'Change opening hours',
    permissions.canManageOutletInfo && 'Edit outlet details',
  ].filter((ability): ability is string => Boolean(ability));

  const details = [
    activeOutlet?.address && { icon: 'location-outline' as const, text: activeOutlet.address },
    activeOutlet?.phone && { icon: 'call-outline' as const, text: activeOutlet.phone },
    activeOutlet?.deliveryRadiusKm && { icon: 'bicycle-outline' as const, text: `Delivers up to ${activeOutlet.deliveryRadiusKm} km` },
  ].filter((detail) => Boolean(detail)) as { icon: keyof typeof Ionicons.glyphMap; text: string }[];

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.person}>
        <Text accessibilityRole="header" style={styles.name}>{staffUser?.fullName || words.partner}</Text>
        {shopName ? <Text style={styles.shop}>{shopName}</Text> : null}
        <Text style={styles.personMeta}>{[role, staffUser?.phone].filter(Boolean).join(' · ')}</Text>
      </View>

      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.cardTitle}>{activeOutlet?.name || 'No outlet selected'}</Text>
        {details.map(({ icon, text }) => (
          <View key={icon} style={styles.row}>
            <Ionicons name={icon} size={20} color={colors.textSecondary} />
            <Text style={styles.rowText}>{text}</Text>
          </View>
        ))}
        {(outlets.length > 1 || !activeOutlet) && (
          <TouchableOpacity style={styles.link} onPress={onNavigateToOutlets} accessibilityRole="button">
            <Text style={styles.linkText}>{outlets.length > 1 ? `Change outlet (${outlets.length})` : 'See outlets'}</Text>
            <Ionicons name="chevron-forward" size={20} color={colors.primary} />
          </TouchableOpacity>
        )}
      </View>

      {abilities.length > 0 && (
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.cardTitle}>You can</Text>
          {abilities.map((ability) => (
            <View key={ability} style={styles.row}>
              <Ionicons name="checkmark" size={20} color={colors.primary} />
              <Text style={styles.rowText}>{ability}</Text>
            </View>
          ))}
        </View>
      )}

      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.cardTitle}>Help</Text>
        <TouchableOpacity style={styles.link} onPress={() => void emailSupport()} accessibilityRole="button" accessibilityLabel={`Email support: ${SUPPORT_EMAIL}`}>
          <Text style={styles.linkText}>{SUPPORT_EMAIL}</Text>
          <Ionicons name="chevron-forward" size={20} color={colors.primary} />
        </TouchableOpacity>
      </View>

      <Button title="Log out" icon="log-out-outline" variant="destructive" onPress={handleLogout} />
      <Text style={styles.version}>{words.version}</Text>
    </ScrollView>
  );
};

const styles = appStyles({
  container: { flex: 1, backgroundColor: colors.background },
  content: { width: '100%', maxWidth: 640, alignSelf: 'center', gap: spacing.md, padding: spacing.md, paddingBottom: spacing.xxl },
  person: { padding: spacing.xl, borderRadius: borderRadius.lg, backgroundColor: colors.surfaceDark },
  name: { fontSize: 22, lineHeight: 28, fontWeight: '800', color: colors.textWhite },
  shop: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.textLime },
  personMeta: { marginTop: spacing.xs, fontSize: 14, lineHeight: 20, color: colors.onPrimaryMuted },
  card: { gap: spacing.sm, padding: spacing.lg, borderWidth: 1, borderColor: colors.border, borderRadius: borderRadius.lg, backgroundColor: colors.surface },
  cardTitle: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: colors.textPrimary },
  row: { minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  rowText: { flex: 1, fontSize: 15, lineHeight: 21, color: colors.textPrimary },
  link: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  linkText: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.primary },
  version: { textAlign: 'center', fontSize: 13, lineHeight: 18, color: colors.textSecondary },
});
