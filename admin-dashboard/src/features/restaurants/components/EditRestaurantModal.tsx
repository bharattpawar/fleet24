import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { restaurantsApi } from '@/lib/api/restaurants';
import { FormActions, FormError, Modal } from '@/components/ui/Dialog';
import { FormRow } from '@/components/ui/Fields';
import { IMAGE_SLOTS } from '@/components/media/checkImageFile';

interface EditRestaurantModalProps {
  isOpen: boolean;
  onClose: () => void;
  restaurant: {
    id: string;
    name: string;
    description: string | null;
    logoUrl: string | null;
    ownerId?: string | null;
  };
}

export const EditRestaurantModal: React.FC<EditRestaurantModalProps> = ({
  isOpen,
  onClose,
  restaurant,
}) => {
  const queryClient = useQueryClient();
  const [name, setName] = useState(restaurant.name);
  const [description, setDescription] = useState(restaurant.description || '');
  const [logoUrl, setLogoUrl] = useState(restaurant.logoUrl || '');
  const [ownerId, setOwnerId] = useState(restaurant.ownerId || '');
  const [error, setError] = useState<string | null>(null);

  const updateMutation = useMutation({
    mutationFn: () =>
      restaurantsApi.updateRestaurant(restaurant.id, {
        name: name.trim(),
        description: description.trim() || undefined,
        logoUrl: logoUrl.trim() || undefined,
        ownerId: ownerId.trim() || undefined,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'restaurant', restaurant.id] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'restaurants'] });
      onClose();
    },
    onError: (err: any) => {
      setError(err?.response?.data?.message || err?.message || 'Failed to update restaurant.');
    },
  });

  if (!isOpen) return null;

  return (
    <Modal title="Edit profile" close={onClose} locked={updateMutation.isPending}>
      <form onSubmit={(e) => { e.preventDefault(); setError(null); updateMutation.mutate(); }} className="space-y-4">
        <FormRow label="Name"><input type="text" required value={name} onChange={(e) => setName(e.target.value)} className="admin-control w-full" /></FormRow>
        <FormRow label="Logo link (optional)" hint={`A web link to a square picture. Best size ${IMAGE_SLOTS.dish.hint}, under 500 KB.`}><input type="url" value={logoUrl} onChange={(e) => setLogoUrl(e.target.value)} className="admin-control w-full" /></FormRow>
        <FormRow label="Owner account ID (optional)" hint="The ID of the owner's Fleet24 account."><input type="text" value={ownerId} onChange={(e) => setOwnerId(e.target.value)} className="admin-control w-full" /></FormRow>
        <FormRow label="Description (optional)"><textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className="admin-control w-full" /></FormRow>
        <FormError>{error}</FormError>
        <FormActions label="Save changes" pending={updateMutation.isPending} disabled={!name.trim()} onCancel={onClose} />
      </form>
    </Modal>
  );
};
