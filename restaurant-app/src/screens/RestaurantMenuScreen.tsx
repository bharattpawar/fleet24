import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { View, Text, FlatList, ScrollView, TextInput, TouchableOpacity, RefreshControl, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, borderRadius } from '../theme/tokens';
import { useRestaurantAuth } from '../context/RestaurantAuthContext';
import { restaurantApi } from '../api/restaurantApi';
import { MenuCategory, MenuItem } from '../types';
import { KitchenHeader } from '../components/KitchenHeader';
import { ItemSheet } from '../components/menu/ItemSheet';
import { MenuItemRow } from '../components/menu/MenuItemRow';
import { Button } from '../components/ui/Button';
import { Chip } from '../components/ui/Chip';
import { Field } from '../components/ui/Field';
import { FormSheet } from '../components/ui/FormSheet';
import { Skeleton, SkeletonGroup } from '../components/ui/Skeleton';
import { StateView } from '../components/ui/StateView';
import { Strip } from '../components/ui/Strip';
import { showToast } from '../components/ui/Toast';
import { appStyles } from '../theme/appStyles';
import { partnerWording } from '../utils/partnerWording';

export const RestaurantMenuScreen: React.FC<{ onNavigateToOutlets?: () => void }> = ({
  onNavigateToOutlets,
}) => {
  const { width } = useWindowDimensions();
  const isWide = width >= 768;

  const { activeOutlet, permissions, vertical } = useRestaurantAuth();
  const isGrocery = vertical === 'grocery';
  const words = partnerWording(vertical);

  // Data states
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [loadedOutletId, setLoadedOutletId] = useState<string>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [availabilityError, setAvailabilityError] = useState<{ outletId: string; itemId: string; message: string } | null>(null);
  const [togglingItemId, setTogglingItemId] = useState<string | null>(null);

  // The item being added or edited. It stays after closing, so the sheet can leave with its content.
  const [editor, setEditor] = useState<{ item: MenuItem | null; opened: number } | null>(null);
  const [editorVisible, setEditorVisible] = useState(false);

  // New category
  const [categoryModalVisible, setCategoryModalVisible] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [categoryError, setCategoryError] = useState<string>();
  const [submittingCategory, setSubmittingCategory] = useState(false);

  // 1. Fetch menu data for active outlet
  const fetchMenuData = useCallback(async (isSilent = false) => {
    if (!activeOutlet?.id) {
      setLoading(false);
      return;
    }
    if (!isSilent) {
      setLoading(true);
      setLoadFailed(false);
    }

    try {
      const [catList, itemList] = await Promise.all([
        restaurantApi.listCategories(activeOutlet.id),
        restaurantApi.listMenuItems(activeOutlet.id),
      ]);

      setCategories(catList || []);
      setItems(itemList || []);
      setLoadedOutletId(activeOutlet.id);
      setLoadFailed(false);
    } catch (err: any) {
      console.warn('[Menu] Failed loading outlet menu:', err?.message);
      setLoadFailed(true);
    } finally {
      if (!isSilent) setLoading(false);
      setRefreshing(false);
    }
  }, [activeOutlet?.id]);

  useEffect(() => {
    setItems([]);
    setCategories([]);
    setLoadedOutletId(undefined);
    setSelectedCategoryId('all');
    setSearchQuery('');
    fetchMenuData(false);
  }, [activeOutlet?.id, fetchMenuData]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchMenuData(true);
  };

  // 2. Toggle Stock Availability
  const handleToggleAvailability = async (item: MenuItem) => {
    if (!activeOutlet?.id || togglingItemId) return;
    const outletId = activeOutlet.id;
    setAvailabilityError(null);
    setTogglingItemId(item.id);

    const targetStatus = !(item.effectiveIsAvailable ?? item.isAvailable);

    try {
      await restaurantApi.setOutletOverride(activeOutlet.id, item.id, {
        isAvailable: targetStatus,
        customPrice: item.isOverridden && Number(item.effectivePrice) !== Number(item.basePrice)
          ? Number(item.effectivePrice)
          : undefined,
      });

      setItems((prev) =>
        prev.map((it) =>
          it.id === item.id
            ? { ...it, isAvailable: targetStatus, effectiveIsAvailable: targetStatus }
            : it,
        ),
      );
    } catch (err: any) {
      setAvailabilityError({ outletId, itemId: item.id, message: err?.message || 'Could not update availability.' });
      fetchMenuData(true);
    } finally {
      setTogglingItemId(null);
    }
  };

  // 3. Add or edit
  const openEditor = (item: MenuItem | null) => {
    if (!permissions.canManageMenu) return;
    setEditor({ item, opened: Date.now() });
    setEditorVisible(true);
  };

  // 4. Create Category
  const handleCreateCategory = async () => {
    if (!activeOutlet?.id || !newCatName.trim() || submittingCategory) return;

    setCategoryError(undefined);
    setSubmittingCategory(true);
    try {
      const created = await restaurantApi.createCategory(activeOutlet.id, newCatName.trim(), categories.length);
      setNewCatName('');
      setCategoryModalVisible(false);
      setCategories((prev) => [...prev, created]);
      setSelectedCategoryId(created.id);
    } catch (err: any) {
      setCategoryError(err?.message || 'Could not add the category. Please try again.');
    } finally {
      setSubmittingCategory(false);
    }
  };

  // 5. Filter & Search
  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      const matchesCategory =
        selectedCategoryId === 'all' || item.categoryId === selectedCategoryId;
      const matchesSearch =
        searchQuery.trim() === '' ||
        item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (item.description && item.description.toLowerCase().includes(searchQuery.toLowerCase()));
      return matchesCategory && matchesSearch;
    });
  }, [items, selectedCategoryId, searchQuery]);

  const loaded = Boolean(activeOutlet) && loadedOutletId === activeOutlet?.id;
  const term = searchQuery.trim();

  return (
    <View style={styles.container}>
      <KitchenHeader onOutletPress={onNavigateToOutlets} />
      {loaded && loadFailed && (
        <Strip icon="time-outline" actionLabel="Try again" onAction={onRefresh}>Could not refresh. This may be out of date.</Strip>
      )}

      {/* Title, search and categories stay while the list scrolls. */}
      <View style={styles.top}>
        <View style={styles.titleRow}>
          <View style={styles.titleWords}>
            <Text accessibilityRole="header" style={styles.title}>{words.itemsTitle}</Text>
            {loaded && <Text style={styles.count}>{items.length} {items.length === 1 ? words.item : words.items}</Text>}
          </View>
          {permissions.canManageMenu && activeOutlet && (
            <Button title={words.addItem} icon="add" variant="secondary" onPress={() => openEditor(null)} />
          )}
        </View>
        <View style={styles.search}>
          <Ionicons name="search" size={20} color={colors.textSecondary} />
          <TextInput
            style={styles.searchInput}
            placeholder={words.searchItems}
            placeholderTextColor={colors.textMuted}
            accessibilityLabel={words.searchItems}
            returnKeyType="search"
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity style={styles.searchClear} onPress={() => setSearchQuery('')} accessibilityRole="button" accessibilityLabel="Clear search">
              <Ionicons name="close-circle" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          )}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipBar} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
          <Chip role="tab" label="All" selected={selectedCategoryId === 'all'} onPress={() => setSelectedCategoryId('all')} />
          {categories.map((category) => (
            <Chip key={category.id} role="tab" label={category.name} selected={selectedCategoryId === category.id} onPress={() => setSelectedCategoryId(category.id)} />
          ))}
          {permissions.canManageMenu && loaded && (
            <Chip role="button" icon="add" label="New category" selected={false} onPress={() => setCategoryModalVisible(true)} />
          )}
        </ScrollView>
      </View>

      {!activeOutlet ? (
        <StateView
          icon="storefront-outline"
          title={words.chooseOutlet}
          message={`Select an outlet to see its ${words.items}.`}
          actionLabel={onNavigateToOutlets ? 'Select outlet' : undefined}
          onAction={onNavigateToOutlets}
        />
      ) : !loaded && loadFailed && !loading ? (
        <StateView
          tone="error"
          icon="cloud-offline-outline"
          title={words.itemsFailed}
          message="Check your network and try again."
          actionLabel="Try again"
          onAction={() => fetchMenuData(false)}
        />
      ) : !loaded ? (
        <SkeletonGroup style={styles.list}>
          {[0, 1, 2, 3, 4].map((row) => <Skeleton key={row} height={88} radius={borderRadius.lg} />)}
        </SkeletonGroup>
      ) : (
        <FlatList
          key={isWide ? 'grid-2' : 'list-1'}
          data={filteredItems}
          keyExtractor={(item) => item.id}
          numColumns={isWide ? 2 : 1}
          columnWrapperStyle={isWide ? styles.gridRow : undefined}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} tintColor={colors.primary} />}
          ListEmptyComponent={
            term ? (
              <StateView compact icon="search-outline" title={`No results for “${term}”`} actionLabel="Clear search" onAction={() => setSearchQuery('')} />
            ) : (
              <StateView
                compact
                icon={isGrocery ? 'basket-outline' : 'fast-food-outline'}
                title={words.noItems}
                message={permissions.canManageMenu ? words.noItemsHint : undefined}
                actionLabel={permissions.canManageMenu ? words.addItem : undefined}
                onAction={() => openEditor(null)}
              />
            )
          }
          renderItem={({ item }) => (
            <View style={isWide && styles.gridCol}>
              <MenuItemRow
                item={item}
                grocery={isGrocery}
                noPhotoLabel={words.noPhoto}
                onEdit={permissions.canManageMenu ? () => openEditor(item) : undefined}
                onToggle={() => handleToggleAvailability(item)}
                toggling={togglingItemId === item.id}
                toggleDisabled={Boolean(togglingItemId) || !permissions.canToggleItemAvailability}
                error={availabilityError?.itemId === item.id && availabilityError.outletId === activeOutlet.id ? availabilityError.message : undefined}
              />
            </View>
          )}
        />
      )}

      {editor && activeOutlet && (
        <ItemSheet
          key={editor.opened}
          visible={editorVisible}
          item={editor.item}
          outletId={activeOutlet.id}
          categories={categories}
          grocery={isGrocery}
          words={words}
          onClose={() => setEditorVisible(false)}
          onSaved={(name) => {
            setEditorVisible(false);
            showToast({ message: `${name} saved` });
            fetchMenuData(true);
          }}
        />
      )}

      <FormSheet
        visible={categoryModalVisible}
        title={words.addCategory}
        dirty={newCatName.trim() !== ''}
        busy={submittingCategory}
        onClose={() => {
          setNewCatName('');
          setCategoryError(undefined);
          setCategoryModalVisible(false);
        }}
        footer={<Button title="Add category" loading={submittingCategory} disabled={!newCatName.trim()} onPress={handleCreateCategory} />}
      >
        <Field label="Category name" placeholder={words.categoryExample} value={newCatName} onChangeText={setNewCatName} error={categoryError} autoFocus />
      </FormSheet>
    </View>
  );
};

const styles = appStyles({
  container: { flex: 1, backgroundColor: colors.background },
  top: { width: '100%', maxWidth: 1200, alignSelf: 'center', paddingTop: spacing.md, gap: spacing.md },
  titleRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md },
  titleWords: { flex: 1 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '800', color: colors.textPrimary },
  count: { fontSize: 13, lineHeight: 18, color: colors.textSecondary },
  search: { minHeight: 48, marginHorizontal: spacing.md, paddingLeft: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderWidth: 1, borderColor: colors.controlBorder, borderRadius: borderRadius.md, backgroundColor: colors.surface },
  searchInput: { flex: 1, minHeight: 48, fontSize: 16, color: colors.textPrimary },
  searchClear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  chipBar: { flexGrow: 0 },
  chips: { gap: spacing.sm, paddingHorizontal: spacing.md },
  list: { width: '100%', maxWidth: 1200, alignSelf: 'center', gap: spacing.md, padding: spacing.md, paddingBottom: spacing.xxl },
  gridRow: { gap: spacing.md },
  gridCol: { flex: 1, minWidth: 0, maxWidth: '50%' },
});
