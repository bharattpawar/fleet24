import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { restaurantApi } from '../../api/restaurantApi';
import { appStyles } from '../../theme/appStyles';
import { colors, spacing } from '../../theme/tokens';
import { OperatingOutlet } from '../../types';
import { Button } from '../ui/Button';
import { Field } from '../ui/Field';
import { FormSheet } from '../ui/FormSheet';

type Errors = Partial<Record<'name' | 'phone' | 'address' | 'radius' | 'save', string>>;

/** Give it a new `key` each time it opens, so it starts from that outlet. */
export function EditOutletSheet({ visible, outlet, onClose, onSaved }: { visible: boolean; outlet: OperatingOutlet; onClose: () => void; onSaved: () => Promise<void> }) {
  const [start] = useState({ name: outlet.name, phone: outlet.phone, address: outlet.address, radius: outlet.deliveryRadiusKm.toString() });
  const [form, setForm] = useState(start);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const dirty = (Object.keys(start) as (keyof typeof start)[]).some((key) => form[key] !== start[key]);

  const set = (key: keyof typeof form) => (value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (errors[key]) setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const save = async () => {
    if (saving) return;
    const found: Errors = {};
    if (!form.name.trim()) found.name = 'Enter the outlet name.';
    if (!form.address.trim()) found.address = 'Enter the full address.';
    if (!/^[6-9]\d{9}$/.test(form.phone.trim().replace(/^(\+91)/, ''))) found.phone = 'Enter a 10-digit mobile number.';
    const radius = parseFloat(form.radius);
    if (isNaN(radius) || radius < 0.5 || radius > 25) found.radius = 'Enter a distance from 0.5 to 25 km.';
    if (Object.keys(found).length > 0) {
      setErrors({ ...found, save: 'Check the fields marked in red.' });
      return;
    }

    setErrors({});
    setSaving(true);
    try {
      await restaurantApi.updateOutlet(outlet.id, {
        name: form.name.trim(),
        phone: form.phone.trim(),
        address: form.address.trim(),
        deliveryRadiusKm: radius,
      });
      await onSaved();
    } catch (err: any) {
      setErrors({ save: err?.message || 'Could not save. Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormSheet
      visible={visible}
      title="Edit outlet"
      dirty={dirty}
      busy={saving}
      onClose={onClose}
      full
      footer={
        <>
          {errors.save && <Text style={styles.error} accessibilityRole="alert">{errors.save}</Text>}
          <Button title="Save changes" loading={saving} onPress={save} />
        </>
      }
    >
      <View style={styles.form}>
        <Field label="Outlet name" value={form.name} onChangeText={set('name')} error={errors.name} />
        <Field label="Phone" keyboardType="phone-pad" value={form.phone} onChangeText={set('phone')} error={errors.phone} />
        <Field label="Full address" multiline value={form.address} onChangeText={set('address')} error={errors.address} />
        <Field label="Delivery distance (km)" keyboardType="decimal-pad" value={form.radius} onChangeText={set('radius')} error={errors.radius} hint="From 0.5 to 25 km" />
      </View>
    </FormSheet>
  );
}

const styles = appStyles({
  form: { gap: spacing.xl, paddingBottom: spacing.sm },
  error: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.rejectedDark },
});
