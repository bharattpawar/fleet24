import React, { useState } from 'react';
import { Image, Switch, Text, View } from 'react-native';
import { restaurantApi } from '../../api/restaurantApi';
import { appStyles } from '../../theme/appStyles';
import { borderRadius, colors, spacing } from '../../theme/tokens';
import { MenuCategory, MenuItem } from '../../types';
import { discountedPrice, readDishDiscount, type DishDiscountType } from '../../utils/dishDiscount';
import { MAX_PACK_SIZE, type PartnerWording } from '../../utils/partnerWording';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { Field, FieldShell } from '../ui/Field';
import { FormSheet } from '../ui/FormSheet';
import { VegMark } from './VegMark';

interface ItemSheetProps {
  visible: boolean;
  /** Null adds a new one. */
  item: MenuItem | null;
  outletId: string;
  categories: MenuCategory[];
  grocery: boolean;
  words: PartnerWording;
  onClose: () => void;
  onSaved: (name: string) => void;
}

type Errors = Partial<Record<'name' | 'price' | 'category' | 'discount' | 'save', string>>;

function startingForm(item: MenuItem | null, categories: MenuCategory[]) {
  return {
    name: item?.name ?? '',
    price: item ? item.effectivePrice?.toString() || item.basePrice?.toString() || item.price?.toString() || '' : '',
    packSize: item?.packSize || '',
    description: item?.description || '',
    categoryId: item ? item.categoryId : categories[0]?.id || '',
    isVeg: item ? Boolean(item.isVeg) : true,
    imageUrl: item?.imageUrl || '',
    isAvailable: item ? Boolean(item.effectiveIsAvailable ?? item.isAvailable) : true,
    discountOn: Boolean(item?.discountType),
    discountType: (item?.discountType ?? 'percentage') as DishDiscountType,
    discountValue: item?.discountValue != null ? String(Number(item.discountValue)) : '',
  };
}

/** Adds or edits one item. Give it a new `key` each time it opens, so it starts from that item. */
export function ItemSheet({ visible, item, outletId, categories, grocery, words, onClose, onSaved }: ItemSheetProps) {
  const [start] = useState(() => startingForm(item, categories));
  const [form, setForm] = useState(start);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [badPhoto, setBadPhoto] = useState('');
  const dirty = (Object.keys(start) as (keyof typeof start)[]).some((key) => form[key] !== start[key]);

  const change = (next: Partial<typeof form>, clears?: keyof Errors) => {
    setForm((current) => ({ ...current, ...next }));
    if (clears && errors[clears]) setErrors((current) => ({ ...current, [clears]: undefined }));
  };

  const save = async () => {
    if (saving) return;
    const found: Errors = {};
    if (!form.name.trim()) found.name = 'Enter a name.';
    const price = parseFloat(form.price.trim());
    if (isNaN(price) || price <= 0) found.price = 'Enter a price above ₹0.';
    if (!form.categoryId) found.category = 'Choose a category.';
    const discount = readDishDiscount({ enabled: form.discountOn, type: form.discountType, value: form.discountValue }, isNaN(price) ? 0 : price);
    if ('error' in discount) found.discount = discount.error;
    if (Object.keys(found).length > 0) {
      setErrors({ ...found, save: 'Check the fields marked in red.' });
      return;
    }

    setErrors({});
    setSaving(true);
    try {
      const fields = {
        name: form.name.trim(),
        basePrice: price,
        ...(grocery ? { packSize: form.packSize.trim() } : {}),
        description: form.description.trim() || undefined,
        categoryId: form.categoryId,
        isVeg: form.isVeg,
        imageUrl: form.imageUrl.trim() || undefined,
        isAvailable: form.isAvailable,
      };
      if (item) {
        await restaurantApi.updateMenuItem(item.id, { ...fields, ...('payload' in discount ? discount.payload : {}) });
      } else {
        const created = await restaurantApi.createMenuItem(outletId, fields);
        if ('payload' in discount && discount.payload.discountType) {
          await restaurantApi.updateMenuItem(created.id, discount.payload);
        }
      }
      onSaved(fields.name);
    } catch (err: any) {
      setErrors({ save: err?.message || 'Could not save. Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  const photo = form.imageUrl.trim();
  return (
    <FormSheet
      visible={visible}
      title={item ? words.editItem : words.newItem}
      dirty={dirty}
      busy={saving}
      onClose={onClose}
      full
      footer={
        <>
          {errors.save && <Text style={styles.saveError} accessibilityRole="alert">{errors.save}</Text>}
          <Button title={item ? 'Save changes' : words.createItem} loading={saving} onPress={save} />
        </>
      }
    >
      <View style={styles.form}>
        {photo.length > 5 && photo !== badPhoto && (
          <Image source={{ uri: photo }} style={styles.photo} resizeMode="cover" onError={() => setBadPhoto(photo)} accessibilityLabel="Photo preview" />
        )}
        <Field
          label="Photo link (optional)"
          placeholder="https://"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          value={form.imageUrl}
          onChangeText={(imageUrl) => change({ imageUrl })}
          error={photo && photo === badPhoto ? 'This link does not open a photo.' : undefined}
        />
        <Field label={words.itemName} placeholder={words.itemNameExample} value={form.name} onChangeText={(name) => change({ name }, 'name')} error={errors.name} />
        <Field label="Price (₹)" placeholder="e.g. 240" keyboardType="decimal-pad" value={form.price} onChangeText={(price) => change({ price }, 'price')} error={errors.price} />
        {grocery && (
          <Field label="Pack size (optional)" placeholder="e.g. 500 g, 1 L, 6 pcs" value={form.packSize} onChangeText={(packSize) => change({ packSize })} maxLength={MAX_PACK_SIZE} />
        )}

        <FieldShell label="Category" error={errors.category} hint={categories.length ? undefined : 'No categories yet. Close this and add one first.'}>
          <View style={styles.chips} accessibilityRole="radiogroup">
            {categories.map((category) => (
              <Chip key={category.id} label={category.name} selected={form.categoryId === category.id} onPress={() => change({ categoryId: category.id }, 'category')} />
            ))}
          </View>
        </FieldShell>

        <FieldShell label={words.foodType}>
          <View style={styles.chips} accessibilityRole="radiogroup">
            <Chip label="Veg" selected={form.isVeg} onPress={() => change({ isVeg: true })} style={styles.half}><VegMark veg /></Chip>
            <Chip label="Non-veg" selected={!form.isVeg} onPress={() => change({ isVeg: false })} style={styles.half}><VegMark veg={false} /></Chip>
          </View>
        </FieldShell>

        <View style={styles.group}>
          <SwitchRow title={words.discountTitle} hint={words.discountHint} value={form.discountOn} onChange={(discountOn) => change({ discountOn }, 'discount')} />
          {form.discountOn && (
            <>
              <View style={styles.chips} accessibilityRole="radiogroup">
                <Chip label="% off" selected={form.discountType === 'percentage'} onPress={() => change({ discountType: 'percentage' }, 'discount')} style={styles.half} />
                <Chip label="₹ off" selected={form.discountType === 'fixed_amount'} onPress={() => change({ discountType: 'fixed_amount' }, 'discount')} style={styles.half} />
              </View>
              <Field
                label={form.discountType === 'percentage' ? 'Discount in %' : 'Discount in ₹'}
                placeholder={form.discountType === 'percentage' ? 'e.g. 20 (up to 90)' : 'e.g. 30'}
                keyboardType="decimal-pad"
                value={form.discountValue}
                onChangeText={(discountValue) => change({ discountValue }, 'discount')}
                error={errors.discount}
                hint={Number(form.price) > 0 && Number(form.discountValue) > 0
                  ? `Customer pays ₹${discountedPrice(Number(form.price), form.discountType, Number(form.discountValue))} instead of ₹${Number(form.price)}`
                  : undefined}
              />
            </>
          )}
        </View>

        <Field label="Description (optional)" placeholder={words.descriptionExample} multiline value={form.description} onChangeText={(description) => change({ description })} />
        <View style={styles.group}>
          <SwitchRow title="Available" hint="Customers can order it now" value={form.isAvailable} onChange={(isAvailable) => change({ isAvailable })} />
        </View>
      </View>
    </FormSheet>
  );
}

function SwitchRow({ title, hint, value, onChange }: { title: string; hint: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <View style={styles.switchRow}>
      <View style={styles.switchWords}>
        <Text style={styles.switchTitle}>{title}</Text>
        <Text style={styles.switchHint}>{hint}</Text>
      </View>
      <Switch accessibilityLabel={title} value={value} onValueChange={onChange} trackColor={{ false: colors.offline, true: colors.primary }} thumbColor={colors.textWhite} />
    </View>
  );
}

const styles = appStyles({
  form: { gap: spacing.xl, paddingBottom: spacing.sm },
  photo: { width: '100%', height: 160, borderRadius: borderRadius.lg, backgroundColor: colors.surfaceMuted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  half: { flexGrow: 1 },
  group: { gap: spacing.md, padding: spacing.md, borderRadius: borderRadius.lg, backgroundColor: colors.background },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  switchWords: { flex: 1 },
  switchTitle: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.textPrimary },
  switchHint: { fontSize: 13, lineHeight: 18, color: colors.textSecondary },
  saveError: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.rejectedDark },
});
