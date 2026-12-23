import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { restaurantsApi } from '@/lib/api/restaurants';
import type { RestaurantOutlet, MenuItem } from '@/types/restaurants';
import { IMAGE_SLOTS } from '@/components/media/checkImageFile';
import { Badge } from '@/components/ui/Badge';
import { FormActions, FormError, Modal } from '@/components/ui/Dialog';
import { FormRow } from '@/components/ui/Fields';
import { EmptyNote, ErrorNote, LoadingNote, SearchBox } from '@/components/ui/ListTools';
import { money } from '@/lib/format';

interface MenuManagementTabProps {
  restaurantId?: string;
  outlets: RestaurantOutlet[];
}

export const MenuManagementTab: React.FC<MenuManagementTabProps> = ({
  outlets,
}) => {
  const queryClient = useQueryClient();
  const [selectedOutletId, setSelectedOutletId] = useState<string>(outlets[0]?.id || '');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  
  // Modals
  const [categoryModalOpen, setCategoryModalOpen] = useState<boolean>(false);
  const [categoryName, setCategoryName] = useState<string>('');
  const [categoryDisplayOrder, setCategoryDisplayOrder] = useState<number>(0);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);

  const [itemModalOpen, setItemModalOpen] = useState<boolean>(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [itemName, setItemName] = useState<string>('');
  const [itemDescription, setItemDescription] = useState<string>('');
  const [itemPrice, setItemPrice] = useState<string>('');
  const [itemCategoryId, setItemCategoryId] = useState<string>('');
  const [itemIsVeg, setItemIsVeg] = useState<boolean>(true);
  const [itemImageUrl, setItemImageUrl] = useState<string>('');
  const [itemIsAvailable, setItemIsAvailable] = useState<boolean>(true);

  const [actionError, setActionError] = useState<string | null>(null);

  // Queries
  const { data: categories = [], isLoading: isLoadingCategories, isError: categoriesFailed, refetch: refetchCategories } = useQuery({
    queryKey: ['admin', 'outlets', selectedOutletId, 'categories'],
    queryFn: () => restaurantsApi.listCategories(selectedOutletId),
    enabled: Boolean(selectedOutletId),
  });

  const { data: menuItems = [], isLoading: isLoadingItems, isError: itemsFailed, refetch: refetchItems } = useQuery({
    queryKey: ['admin', 'outlets', selectedOutletId, 'menu-items'],
    queryFn: () => restaurantsApi.listMenuItems(selectedOutletId),
    enabled: Boolean(selectedOutletId),
  });

  // Mutations
  const createCategoryMutation = useMutation({
    mutationFn: () =>
      restaurantsApi.createCategory(selectedOutletId, {
        name: categoryName.trim(),
        displayOrder: categoryDisplayOrder,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'outlets', selectedOutletId, 'categories'] });
      setCategoryModalOpen(false);
      setCategoryName('');
      setCategoryDisplayOrder(0);
      setActionError(null);
    },
    onError: (err: any) => {
      setActionError(err?.response?.data?.message || err?.message || 'Failed to create category');
    },
  });

  const updateCategoryMutation = useMutation({
    mutationFn: () =>
      restaurantsApi.updateCategory(editingCategoryId!, {
        name: categoryName.trim(),
        displayOrder: categoryDisplayOrder,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'outlets', selectedOutletId, 'categories'] });
      setCategoryModalOpen(false);
      setEditingCategoryId(null);
      setCategoryName('');
      setActionError(null);
    },
    onError: (err: any) => {
      setActionError(err?.response?.data?.message || err?.message || 'Failed to update category');
    },
  });

  const createItemMutation = useMutation({
    mutationFn: () =>
      restaurantsApi.createMenuItem(selectedOutletId, {
        categoryId: itemCategoryId,
        name: itemName.trim(),
        description: itemDescription.trim() || undefined,
        basePrice: parseFloat(itemPrice),
        isVeg: itemIsVeg,
        imageUrl: itemImageUrl.trim() || undefined,
        isAvailable: itemIsAvailable,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'outlets', selectedOutletId, 'menu-items'] });
      setItemModalOpen(false);
      resetItemForm();
      setActionError(null);
    },
    onError: (err: any) => {
      setActionError(err?.response?.data?.message || err?.message || 'Failed to add menu item');
    },
  });

  const updateItemMutation = useMutation({
    mutationFn: () =>
      restaurantsApi.updateMenuItem(editingItemId!, {
        categoryId: itemCategoryId || undefined,
        name: itemName.trim() || undefined,
        description: itemDescription.trim() || undefined,
        basePrice: itemPrice ? parseFloat(itemPrice) : undefined,
        isVeg: itemIsVeg,
        imageUrl: itemImageUrl.trim() || undefined,
        isAvailable: itemIsAvailable,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'outlets', selectedOutletId, 'menu-items'] });
      setItemModalOpen(false);
      resetItemForm();
      setActionError(null);
    },
    onError: (err: any) => {
      setActionError(err?.response?.data?.message || err?.message || 'Failed to update menu item');
    },
  });

  const toggleAvailabilityMutation = useMutation({
    mutationFn: ({ itemId, currentAvailable }: { itemId: string; currentAvailable: boolean }) =>
      restaurantsApi.updateMenuItemAvailability(itemId, !currentAvailable),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'outlets', selectedOutletId, 'menu-items'] });
      setActionError(null);
    },
    onError: (err: any) => {
      setActionError(err?.response?.data?.message || err?.message || 'Failed to update item availability');
    },
  });

  const resetItemForm = () => {
    setEditingItemId(null);
    setItemName('');
    setItemDescription('');
    setItemPrice('');
    setItemCategoryId('');
    setItemIsVeg(true);
    setItemImageUrl('');
    setItemIsAvailable(true);
  };

  const openEditItemModal = (item: MenuItem) => {
    setActionError(null);
    setEditingItemId(item.id);
    setItemName(item.name);
    setItemDescription(item.description || '');
    setItemPrice(String(item.basePrice));
    setItemCategoryId(item.categoryId);
    setItemIsVeg(item.isVeg);
    setItemImageUrl(item.imageUrl || '');
    setItemIsAvailable(item.isAvailable);
    setItemModalOpen(true);
  };

  if (outlets.length === 0) return <EmptyNote title="No outlets yet">Add an outlet first. Each outlet has its own menu.</EmptyNote>;

  const filteredItems = menuItems.filter((item) => {
    const matchesCategory = selectedCategoryId === 'all' || item.categoryId === selectedCategoryId;
    const matchesSearch =
      !searchTerm.trim() ||
      item.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (item.description && item.description.toLowerCase().includes(searchTerm.toLowerCase()));
    return matchesCategory && matchesSearch;
  });

  const savingCategory = createCategoryMutation.isPending || updateCategoryMutation.isPending;
  const savingItem = createItemMutation.isPending || updateItemMutation.isPending;
  const modalOpen = categoryModalOpen || itemModalOpen;
  const selectedCategory = categories.find((category) => category.id === selectedCategoryId);
  const closeModals = () => { setCategoryModalOpen(false); setItemModalOpen(false); setActionError(null); };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm font-semibold">Outlet
          <select value={selectedOutletId} onChange={(e) => { setSelectedOutletId(e.target.value); setSelectedCategoryId('all'); }} className="admin-control mt-1 block max-w-60 font-normal">
            {outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </label>
        <label className="text-sm font-semibold">Category
          <select value={selectedCategoryId} onChange={(e) => setSelectedCategoryId(e.target.value)} className="admin-control mt-1 block max-w-60 font-normal">
            <option value="all">All ({menuItems.length})</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name} ({menuItems.filter((item) => item.categoryId === c.id).length})</option>)}
          </select>
        </label>
        {selectedCategory && (
          <button type="button" className="admin-control" onClick={() => {
            setActionError(null);
            setEditingCategoryId(selectedCategory.id);
            setCategoryName(selectedCategory.name);
            setCategoryDisplayOrder(selectedCategory.displayOrder);
            setCategoryModalOpen(true);
          }}>Edit category</button>
        )}
        <div className="ml-auto flex gap-2">
          <button type="button" className="admin-control" onClick={() => {
            setActionError(null);
            setEditingCategoryId(null);
            setCategoryName('');
            setCategoryDisplayOrder(categories.length);
            setCategoryModalOpen(true);
          }}>Add category</button>
          <button type="button" className="admin-primary" disabled={categories.length === 0} onClick={() => {
            setActionError(null);
            resetItemForm();
            setItemCategoryId(selectedCategory?.id ?? categories[0].id);
            setItemModalOpen(true);
          }}>Add dish</button>
        </div>
      </div>
      <div className="flex"><SearchBox label="Search dishes" placeholder="Search dishes" value={searchTerm} onChange={setSearchTerm} /></div>

      {!modalOpen && <FormError>{actionError}</FormError>}

      <div className="admin-panel overflow-hidden">
        {itemsFailed || categoriesFailed ? <ErrorNote onRetry={() => { void refetchCategories(); void refetchItems(); }}>The menu did not load.</ErrorNote>
          : isLoadingItems || isLoadingCategories ? <LoadingNote>Loading the menu…</LoadingNote>
            : filteredItems.length === 0 ? (
              <EmptyNote title={menuItems.length ? 'No dishes match' : 'No dishes yet'}>
                {categories.length === 0 ? 'Add a category first, then add dishes to it.' : menuItems.length ? 'Try another category or clear the search.' : 'Use “Add dish” to start this menu.'}
              </EmptyNote>
            ) : (
              <div className="overflow-x-auto">
                <table className="admin-table-fit w-full text-left">
                  <thead><tr><th>Dish</th><th className="num">Price</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>
                    {filteredItems.map((item) => {
                      const switching = toggleAvailabilityMutation.isPending && toggleAvailabilityMutation.variables?.itemId === item.id;
                      return (
                        <tr key={item.id}>
                          <td>
                            <div className="flex items-start gap-2">
                              <span role="img" aria-label={item.isVeg ? 'Veg' : 'Non-veg'} className={`mt-1 grid h-3 w-3 shrink-0 place-items-center border ${item.isVeg ? 'border-emerald-700' : 'border-rose-700'}`}><span className={`h-1.5 w-1.5 rounded-full ${item.isVeg ? 'bg-emerald-700' : 'bg-rose-700'}`} /></span>
                              <div><div className="font-semibold">{item.name}</div>{item.description && <div className="line-clamp-2 text-xs text-[#5F6E66]">{item.description}</div>}</div>
                            </div>
                          </td>
                          <td className="num">{money(item.basePrice)}</td>
                          <td><Badge tone={item.isAvailable ? 'good' : 'wait'}>{item.isAvailable ? 'Available' : 'Out of stock'}</Badge></td>
                          <td>
                            <div className="flex justify-end gap-2 whitespace-nowrap">
                              <button type="button" className="admin-control admin-small" disabled={switching} onClick={() => toggleAvailabilityMutation.mutate({ itemId: item.id, currentAvailable: item.isAvailable })}>{switching ? 'Saving…' : item.isAvailable ? 'Mark out of stock' : 'Mark available'}</button>
                              <button type="button" className="admin-control admin-small" aria-label={`Edit ${item.name}`} onClick={() => openEditItemModal(item)}>Edit</button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
      </div>

      {categoryModalOpen && (
        <Modal title={editingCategoryId ? 'Edit category' : 'Add category'} close={closeModals} locked={savingCategory}>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setActionError(null); if (editingCategoryId) updateCategoryMutation.mutate(); else createCategoryMutation.mutate(); }}>
            <FormRow label="Name"><input type="text" required value={categoryName} onChange={(e) => setCategoryName(e.target.value)} placeholder="Starters" className="admin-control w-full" /></FormRow>
            <FormRow label="Position" hint="Lower numbers come first."><input type="number" value={categoryDisplayOrder} onChange={(e) => setCategoryDisplayOrder(parseInt(e.target.value) || 0)} className="admin-control w-full" /></FormRow>
            <FormError>{actionError}</FormError>
            <FormActions label={editingCategoryId ? 'Save changes' : 'Add category'} pending={savingCategory} disabled={!categoryName.trim()} onCancel={closeModals} />
          </form>
        </Modal>
      )}

      {itemModalOpen && (
        <Modal title={editingItemId ? 'Edit dish' : 'Add dish'} close={closeModals} locked={savingItem}>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setActionError(null); if (editingItemId) updateItemMutation.mutate(); else createItemMutation.mutate(); }}>
            <FormRow label="Name"><input type="text" required value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder="Paneer Butter Masala" className="admin-control w-full" /></FormRow>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormRow label="Category">
                <select value={itemCategoryId} onChange={(e) => setItemCategoryId(e.target.value)} className="admin-control w-full">
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </FormRow>
              <FormRow label="Price (₹)"><input type="number" step="0.01" required value={itemPrice} onChange={(e) => setItemPrice(e.target.value)} placeholder="250.00" className="admin-control w-full" /></FormRow>
            </div>
            <FormRow label="Description (optional)"><textarea rows={2} value={itemDescription} onChange={(e) => setItemDescription(e.target.value)} className="admin-control w-full" /></FormRow>
            <FormRow label="Photo link (optional)" hint={`A web link to a square photo. Best size ${IMAGE_SLOTS.dish.hint}, under 500 KB.`}><input type="url" value={itemImageUrl} onChange={(e) => setItemImageUrl(e.target.value)} className="admin-control w-full" /></FormRow>
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
              <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" checked={itemIsVeg} onChange={(e) => setItemIsVeg(e.target.checked)} />Veg</label>
              <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" checked={itemIsAvailable} onChange={(e) => setItemIsAvailable(e.target.checked)} />Available to order</label>
            </div>
            <FormError>{actionError}</FormError>
            <FormActions label={editingItemId ? 'Save changes' : 'Add dish'} pending={savingItem} disabled={!itemName.trim() || !itemPrice || !itemCategoryId} onCancel={closeModals} />
          </form>
        </Modal>
      )}
    </div>
  );
};
