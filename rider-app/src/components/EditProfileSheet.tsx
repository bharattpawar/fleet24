import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { riderApi } from '../api/riderApi';
import { useRiderAuth } from '../context/RiderAuthContext';
import { appStyles } from '../theme/appStyles';
import { borderRadius, colors, spacing } from '../theme/tokens';
import { normalizeId, validateRiderForm, type RiderFormErrors, type RiderVehicleType } from '../utils/riderOnboarding';
import { BottomSheet } from './ui/BottomSheet';
import { Button } from './ui/Button';
import { Field } from './ui/Field';
import { showToast } from './ui/Toast';
import { VehiclePicker } from './VehiclePicker';

/** Name and vehicle: the details a rider can change without a new application. */
export function EditProfileSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { profile, isMockSession, refreshProfile } = useRiderAuth();
  const saved = { fullName: profile?.fullName ?? '', vehicleType: profile?.vehicleType ?? 'motorcycle', vehicleNumber: profile?.vehicleNumber ?? '' };
  const [form, setForm] = useState(saved);
  const [errors, setErrors] = useState<RiderFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Every opening starts from what is saved, not from an edit that was left halfway.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setForm(saved);
      setErrors({});
      setServerError(null);
    }
  }

  const change = (patch: Partial<typeof form>) => {
    setForm((last) => ({ ...last, ...patch }));
    setErrors({});
    setServerError(null);
  };

  const save = async () => {
    if (isSaving || !visible) return;
    const found = validateRiderForm({ ...form, vehicleType: form.vehicleType as RiderVehicleType, licenseNumber: profile?.licenseNumber ?? '' });
    // A number that was already missing must not stop a rider from correcting the name.
    const isVehicleChanged = form.vehicleNumber !== saved.vehicleNumber || form.vehicleType !== saved.vehicleType;
    const problems: RiderFormErrors = { fullName: found.fullName, vehicleNumber: isVehicleChanged ? found.vehicleNumber : undefined };
    setErrors(problems);
    if (problems.fullName || problems.vehicleNumber) return;

    setIsSaving(true);
    setServerError(null);
    try {
      const vehicleNumber = normalizeId(form.vehicleNumber);
      const changes = { fullName: form.fullName.trim(), vehicleType: form.vehicleType, ...(vehicleNumber !== saved.vehicleNumber ? { vehicleNumber } : {}) };
      if (isMockSession) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        if (profile) Object.assign(profile, changes);
      } else {
        await riderApi.updateProfile(changes);
        await refreshProfile();
      }
      onClose();
      showToast({ message: 'Your details are saved.' });
    } catch (err: any) {
      setServerError(err?.message || 'Could not save your details. Try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      title="Edit your details"
      onClose={() => {
        if (!isSaving) onClose();
      }}
      footer={
        <>
          {serverError && <Text accessibilityRole="alert" style={styles.error}>{serverError}</Text>}
          <Button title="Save" height={64} loading={isSaving} onPress={save} />
        </>
      }
    >
      <View style={styles.fields}>
        <Field label="Name" value={form.fullName} onChangeText={(fullName) => change({ fullName })} error={errors.fullName} autoCapitalize="words" autoComplete="name" maxLength={100} editable={!isSaving} />
        <Field label="Vehicle number" value={form.vehicleNumber} onChangeText={(vehicleNumber) => change({ vehicleNumber })} error={errors.vehicleNumber} autoCapitalize="characters" maxLength={20} editable={!isSaving} />
        <View style={styles.group}>
          <Text style={styles.label}>Vehicle type</Text>
          <VehiclePicker value={form.vehicleType} onChange={(vehicleType) => change({ vehicleType })} disabled={isSaving} />
        </View>
      </View>
    </BottomSheet>
  );
}

const styles = appStyles({
  fields: { gap: spacing.lg },
  group: { gap: spacing.sm },
  label: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.textPrimary },
  error: { padding: spacing.md, borderRadius: borderRadius.sm, fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.error, backgroundColor: colors.errorSurface },
});
