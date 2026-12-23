import { hasOutletCoordinates, OutletPlaceSearch } from './OutletPlaceSearch';
import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { restaurantsApi } from '@/lib/api/restaurants';
import { FormActions, FormError, Modal } from '@/components/ui/Dialog';
import { FormRow } from '@/components/ui/Fields';
import { IMAGE_SLOTS } from '@/components/media/checkImageFile';

interface AddRestaurantModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AddRestaurantModal: React.FC<AddRestaurantModalProps> = ({
  isOpen,
  onClose,
}) => {
  const queryClient = useQueryClient();

  // Restaurant details
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [logoUrl, setLogoUrl] = useState('');

  // Primary Outlet details
  const [outletName, setOutletName] = useState('');
  const [outletPhone, setOutletPhone] = useState('+91');
  const [outletAddress, setOutletAddress] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [deliveryRadiusKm, setDeliveryRadiusKm] = useState('5.0');

  const [ownerId, setOwnerId] = useState('');
  const [createdRestaurantId, setCreatedRestaurantId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: async () => {
      let restId = createdRestaurantId;

      // 1. Create Restaurant Brand if not already created in a previous attempt
      if (!restId) {
        const rest = await restaurantsApi.createRestaurant({
          name: name.trim(),
          slug: slug.trim() || undefined,
          description: description.trim() || undefined,
          logoUrl: logoUrl.trim() || undefined,
          ownerId: ownerId.trim() || undefined,
        });
        const resolvedId = rest?.id || rest?.data?.id;
        if (!resolvedId) {
          throw new Error('Restaurant was created but backend returned an unrecognized response format.');
        }
        restId = resolvedId;
        setCreatedRestaurantId(resolvedId);
      }

      // 2. Create Initial Outlet
      if (!restId) throw new Error('Failed to resolve restaurant ID.');
      await restaurantsApi.createOutlet(restId, {
        name: outletName.trim() || `${name.trim()} - Main Outlet`,
        phone: outletPhone.trim(),
        address: outletAddress.trim(),
        latitude: parseFloat(latitude),
        longitude: parseFloat(longitude),
        deliveryRadiusKm: parseFloat(deliveryRadiusKm),
      });

      return restId;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'restaurants'] });
      onClose();
      resetForm();
    },
    onError: (err: any) => {
      const msg = err?.response?.data?.message || err?.message || 'Failed to complete restaurant setup.';
      if (createdRestaurantId) {
        setError(`The restaurant was created, but its outlet was not: ${msg}. Fix the outlet details and try again.`);
      } else {
        setError(msg);
      }
    },
  });

  const resetForm = () => {
    setName('');
    setSlug('');
    setDescription('');
    setLogoUrl('');
    setOwnerId('');
    setOutletName('');
    setOutletPhone('+91');
    setOutletAddress('');
    setLatitude('');
    setLongitude('');
    setDeliveryRadiusKm('5.0');
    setCreatedRestaurantId(null);
    setError(null);
  };

  if (!isOpen) return null;

  return (
    <Modal title="Add restaurant" close={onClose} wide locked={createMutation.isPending}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!hasOutletCoordinates(latitude, longitude)) {
            setError('Enter valid latitude and longitude or select an address.');
            return;
          }
          createMutation.mutate();
        }}
        className="space-y-6"
      >
        <section className="space-y-4">
          <h3 className="text-sm font-bold">1. Restaurant</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormRow label="Name"><input type="text" required value={name} onChange={(e) => setName(e.target.value)} className="admin-control w-full" /></FormRow>
            <FormRow label="Slug (optional)" hint="Used in its link. Left empty, it is made from the name."><input type="text" placeholder="royal-biryani-house" value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())} className="admin-control w-full" /></FormRow>
          </div>
          <FormRow label="Logo link (optional)" hint={`A web link to a square picture. Best size ${IMAGE_SLOTS.dish.hint}, under 500 KB.`}><input type="url" value={logoUrl} onChange={(e) => setLogoUrl(e.target.value)} className="admin-control w-full" /></FormRow>
          <FormRow label="Owner account ID (optional)" hint="The ID of the owner's Fleet24 account. You can add it later."><input type="text" value={ownerId} onChange={(e) => setOwnerId(e.target.value)} className="admin-control w-full" /></FormRow>
          <FormRow label="Description (optional)"><textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className="admin-control w-full" /></FormRow>
        </section>

        <section className="space-y-4 border-t border-[#E0E9E2] pt-5">
          <h3 className="text-sm font-bold">2. First outlet</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormRow label="Outlet name"><input type="text" required placeholder="Alpha 1 outlet" value={outletName} onChange={(e) => setOutletName(e.target.value)} className="admin-control w-full" /></FormRow>
            <FormRow label="Phone"><input type="tel" required placeholder="+919876543210" value={outletPhone} onChange={(e) => setOutletPhone(e.target.value)} className="admin-control w-full" /></FormRow>
          </div>
          <OutletPlaceSearch onSelect={(place) => {
            setOutletAddress(place.formattedAddress);
            setLatitude(String(place.latitude));
            setLongitude(String(place.longitude));
          }} />
          <FormRow label="Full address"><textarea rows={2} required value={outletAddress} onChange={(e) => setOutletAddress(e.target.value)} className="admin-control w-full" /></FormRow>
          <div className="grid gap-4 sm:grid-cols-3">
            <FormRow label="Latitude"><input type="number" step="any" value={latitude} onChange={(e) => setLatitude(e.target.value)} className="admin-control w-full" /></FormRow>
            <FormRow label="Longitude"><input type="number" step="any" value={longitude} onChange={(e) => setLongitude(e.target.value)} className="admin-control w-full" /></FormRow>
            <FormRow label="Delivery radius (km)" hint="0.5 to 25"><input type="number" step="0.5" min="0.5" max="25" required value={deliveryRadiusKm} onChange={(e) => setDeliveryRadiusKm(e.target.value)} className="admin-control w-full" /></FormRow>
          </div>
        </section>

        <FormError>{error}</FormError>
        <FormActions label="Add restaurant" pendingLabel="Adding…" pending={createMutation.isPending} disabled={!name.trim() || !outletAddress.trim()} onCancel={onClose} />
      </form>
    </Modal>
  );
};
