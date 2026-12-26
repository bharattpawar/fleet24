import React, { useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { EditProfileSheet } from '../components/EditProfileSheet';
import { confirm } from '../components/ui/ConfirmSheet';
import { showToast } from '../components/ui/Toast';
import { useRiderAuth } from '../context/RiderAuthContext';
import { appStyles } from '../theme/appStyles';
import { borderRadius, colors, spacing } from '../theme/tokens';
import { NOT_ADDED, orNotAdded } from '../utils/riderDisplay';
import { VEHICLE_OPTIONS } from '../utils/riderOnboarding';
import { emailSupport, SUPPORT_EMAIL } from '../utils/support';

export const RiderAccountScreen: React.FC = () => {
  const { profile, activeDelivery, logout } = useRiderAuth();
  const [isEditing, setIsEditing] = useState(false);
  const isApproved = profile?.verificationStatus === 'approved';
  const vehicle = VEHICLE_OPTIONS.find((option) => option.value === profile?.vehicleType)?.label ?? profile?.vehicleType?.replace(/_/g, ' ');
  const edit = () => setIsEditing(true);

  const handleLogout = () => {
    if (activeDelivery) {
      showToast({ title: 'You have an active delivery', message: 'Finish it before you log out.' });
      return;
    }
    confirm({
      title: 'Log out?',
      message: 'You go offline and stop getting orders until you log in again.',
      confirmLabel: 'Log out',
      destructive: true,
      onConfirm: logout,
    });
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>Account</Text>
      </View>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <Section title="You">
          <Row icon="person-outline" label="Name" value={orNotAdded(profile?.fullName)} onEdit={edit} />
          <Row icon="call-outline" label="Phone" value={orNotAdded(profile?.user?.phone)} />
          <Row icon="mail-outline" label="Email" value={orNotAdded(profile?.user?.email)} />
        </Section>
        <Section title="Vehicle">
          <Row icon="bicycle-outline" label="Vehicle type" value={orNotAdded(vehicle)} onEdit={edit} />
          <Row icon="pricetag-outline" label="Vehicle number" value={orNotAdded(profile?.vehicleNumber)} onEdit={edit} />
        </Section>
        <Section title="Documents">
          {/* The server does not accept a new licence number from this screen. */}
          <Row icon="card-outline" label="Driving licence" value={orNotAdded(profile?.licenseNumber)} />
          <Row
            icon={isApproved ? 'shield-checkmark-outline' : 'time-outline'}
            label="Verification"
            value={isApproved ? 'Verified' : 'Fleet24 is checking your details'}
          />
        </Section>
        <Section title="Help">
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Email support: ${SUPPORT_EMAIL}`} onPress={() => void emailSupport()} activeOpacity={0.8} style={styles.row}>
            <Ionicons name="help-buoy-outline" size={24} color={colors.primary} />
            <View style={styles.rowCopy}>
              <Text style={styles.rowLabel}>Email support</Text>
              <Text style={styles.rowValue}>{SUPPORT_EMAIL}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.primary} />
          </TouchableOpacity>
        </Section>
        <TouchableOpacity accessibilityRole="button" onPress={handleLogout} activeOpacity={0.8} style={styles.logout}>
          <Ionicons name="log-out-outline" size={24} color={colors.error} />
          <Text style={styles.logoutText}>Log out</Text>
        </TouchableOpacity>
      </ScrollView>
      <EditProfileSheet visible={isEditing} onClose={() => setIsEditing(false)} />
    </SafeAreaView>
  );
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View>
      <Text accessibilityRole="header" style={styles.section}>{title}</Text>
      <View style={styles.card}>{children}</View>
    </View>
  );
}

function Row({ icon, label, value, onEdit }: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string; onEdit?: () => void }) {
  const isMissing = value === NOT_ADDED;
  const content = (
    <>
      <Ionicons name={icon} size={24} color={colors.primary} />
      <View style={styles.rowCopy}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={[styles.rowValue, isMissing && styles.rowMissing]}>{value}</Text>
      </View>
      {onEdit && <Text style={styles.edit}>{isMissing ? 'Add' : 'Edit'}</Text>}
    </>
  );
  if (!onEdit) return <View accessible style={styles.row}>{content}</View>;
  return (
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} accessibilityHint={isMissing ? 'Adds it' : 'Changes it'} onPress={onEdit} activeOpacity={0.8} style={styles.row}>
      {content}
    </TouchableOpacity>
  );
}

const styles = appStyles({
  safeArea: { flex: 1, backgroundColor: colors.background },
  header: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, width: '100%', maxWidth: 680, alignSelf: 'center' },
  title: { fontSize: 26, lineHeight: 32, fontWeight: '800', color: colors.primaryDark },
  scroll: { flex: 1 },
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxxl, gap: spacing.lg, width: '100%', maxWidth: 680, alignSelf: 'center' },
  section: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.textSecondary, marginLeft: spacing.xs, marginBottom: spacing.sm },
  card: { borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  row: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: spacing.lg, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  rowCopy: { flex: 1, minWidth: 0 },
  rowLabel: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  rowValue: { fontSize: 17, lineHeight: 23, fontWeight: '800', color: colors.textPrimary },
  rowMissing: { fontWeight: '600', color: colors.textSecondary },
  edit: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.primary },
  logout: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: borderRadius.md, borderWidth: 1.5, borderColor: colors.error, backgroundColor: colors.surface },
  logoutText: { fontSize: 17, lineHeight: 23, fontWeight: '800', color: colors.error },
});
