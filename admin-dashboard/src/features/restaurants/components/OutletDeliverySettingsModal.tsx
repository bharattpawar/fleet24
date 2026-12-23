import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { restaurantsApi } from '@/lib/api/restaurants';
import type { RestaurantOutlet } from '@/types/restaurants';
import { FormActions, FormError, Modal } from '@/components/ui/Dialog';
import { FormRow } from '@/components/ui/Fields';
import { ImageField } from '@/components/media/ImageField';
import { IMAGE_SLOTS } from '@/components/media/checkImageFile';

interface OutletDeliverySettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  outlet: RestaurantOutlet;
  restaurantId: string;
}

export const OutletDeliverySettingsModal: React.FC<OutletDeliverySettingsModalProps> = ({
  isOpen,
  onClose,
  outlet,
  restaurantId,
}) => {
  const queryClient = useQueryClient();
  const [name, setName] = useState(outlet.name);
  const [phone, setPhone] = useState(outlet.phone);
  const [address, setAddress] = useState(outlet.address);
  const [latitude, setLatitude] = useState(outlet.latitude);
  const [longitude, setLongitude] = useState(outlet.longitude);
  const [deliveryRadiusKm, setDeliveryRadiusKm] = useState(outlet.deliveryRadiusKm || '5.0');
  const [offerTitle, setOfferTitle] = useState(outlet.offerTitle ?? '');
  const [offerSubtitle, setOfferSubtitle] = useState(outlet.offerSubtitle ?? '');
  const [coverImageUrl, setCoverImageUrl] = useState(outlet.coverImageUrl ?? '');
  const [error, setError] = useState<string | null>(null);

  const updateMutation = useMutation({
    mutationFn: () =>
      restaurantsApi.updateOutlet(outlet.id, {
        name: name.trim(),
        phone: phone.trim(),
        address: address.trim(),
        latitude: parseFloat(latitude),
        longitude: parseFloat(longitude),
        deliveryRadiusKm: parseFloat(deliveryRadiusKm),
        offerTitle: offerTitle.trim(),
        offerSubtitle: offerSubtitle.trim(),
        coverImageUrl: coverImageUrl.trim(),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'restaurant', restaurantId] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'restaurants'] });
      onClose();
    },
    onError: (err: any) => {
      setError(err?.response?.data?.message || err?.message || 'Failed to update outlet delivery settings.');
    },
  });

  if (!isOpen) return null;

  return (
    <Modal title={`Edit ${outlet.name}`} close={onClose} wide locked={updateMutation.isPending}>
      <form onSubmit={(e) => { e.preventDefault(); setError(null); updateMutation.mutate(); }} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormRow label="Outlet name"><input type="text" required value={name} onChange={(e) => setName(e.target.value)} className="admin-control w-full" /></FormRow>
          <FormRow label="Phone"><input type="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} className="admin-control w-full" /></FormRow>
        </div>
        <FormRow label="Address"><textarea rows={2} required value={address} onChange={(e) => setAddress(e.target.value)} className="admin-control w-full" /></FormRow>
        <div className="grid gap-4 sm:grid-cols-3">
          <FormRow label="Latitude"><input type="number" step="any" required value={latitude} onChange={(e) => setLatitude(e.target.value)} className="admin-control w-full" /></FormRow>
          <FormRow label="Longitude"><input type="number" step="any" required value={longitude} onChange={(e) => setLongitude(e.target.value)} className="admin-control w-full" /></FormRow>
          <FormRow label="Delivery radius (km)" hint="0.5 to 25"><input type="number" step="0.5" min="0.5" max="25" required value={deliveryRadiusKm} onChange={(e) => setDeliveryRadiusKm(e.target.value)} className="admin-control w-full" /></FormRow>
        </div>
        <fieldset className="space-y-3 border-t border-[#E0E9E2] pt-4">
          <legend className="sr-only">Card in the customer app</legend>
          <h3 className="text-sm font-bold">Card in the customer app</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormRow label="Discount line (optional)" hint="The Offers tab only lists outlets that have this line."><input type="text" maxLength={30} placeholder="50% OFF" value={offerTitle} onChange={(e) => setOfferTitle(e.target.value)} className="admin-control w-full" /></FormRow>
            <FormRow label="Second line (optional)"><input type="text" maxLength={30} placeholder="UPTO ₹100" value={offerSubtitle} onChange={(e) => setOfferSubtitle(e.target.value)} className="admin-control w-full" /></FormRow>
          </div>
          <ImageField label="Cover photo (without one, the logo shows)" optional value={coverImageUrl} onChange={setCoverImageUrl} aspect={IMAGE_SLOTS.cover} />
        </fieldset>
        <FormError>{error}</FormError>
        <FormActions label="Save changes" pending={updateMutation.isPending} disabled={!name.trim() || !phone.trim() || !address.trim()} onCancel={onClose} />
      </form>
    </Modal>
  );
};
