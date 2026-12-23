import { hasOutletCoordinates, OutletPlaceSearch } from './OutletPlaceSearch';
import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { restaurantsApi } from '@/lib/api/restaurants';
import { FormActions, FormError, Modal } from '@/components/ui/Dialog';
import { FormRow } from '@/components/ui/Fields';

interface AddOutletModalProps {
  isOpen: boolean;
  onClose: () => void;
  restaurantId: string;
  restaurantName: string;
}

export const AddOutletModal: React.FC<AddOutletModalProps> = ({
  isOpen,
  onClose,
  restaurantId,
  restaurantName,
}) => {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [deliveryRadiusKm, setDeliveryRadiusKm] = useState('5.0');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const createOutletMutation = useMutation({
    mutationFn: () =>
      restaurantsApi.createOutlet(restaurantId, {
        name,
        phone,
        address,
        latitude: parseFloat(latitude),
        longitude: parseFloat(longitude),
        deliveryRadiusKm: parseFloat(deliveryRadiusKm),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'restaurant', restaurantId] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'restaurants'] });
      onClose();
    },
    onError: (err: any) => {
      setErrorMsg(
        err?.response?.data?.message || err?.message || 'Failed to create outlet for restaurant.',
      );
    },
  });

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!name.trim() || !phone.trim() || !address.trim()) {
      setErrorMsg('Please fill in all required outlet details.');
      return;
    }
    if (!hasOutletCoordinates(latitude, longitude)) {
      setErrorMsg('Enter valid latitude and longitude or select an address.');
      return;
    }
    createOutletMutation.mutate();
  };

  return (
    <Modal title={`Add outlet to ${restaurantName}`} close={onClose} wide locked={createOutletMutation.isPending}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormRow label="Outlet name"><input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Alpha 1 outlet" className="admin-control w-full" /></FormRow>
          <FormRow label="Phone"><input type="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98xxxxxxxx" className="admin-control w-full" /></FormRow>
        </div>
        <OutletPlaceSearch onSelect={(place) => {
          setAddress(place.formattedAddress);
          setLatitude(String(place.latitude));
          setLongitude(String(place.longitude));
        }} />
        <FormRow label="Full address"><textarea required rows={2} value={address} onChange={(e) => setAddress(e.target.value)} className="admin-control w-full" /></FormRow>
        <div className="grid gap-4 sm:grid-cols-3">
          <FormRow label="Latitude"><input type="number" step="any" value={latitude} onChange={(e) => setLatitude(e.target.value)} className="admin-control w-full" /></FormRow>
          <FormRow label="Longitude"><input type="number" step="any" value={longitude} onChange={(e) => setLongitude(e.target.value)} className="admin-control w-full" /></FormRow>
          <FormRow label="Delivery radius (km)" hint="0.5 to 25"><input type="number" step="0.5" min="0.5" max="25" required value={deliveryRadiusKm} onChange={(e) => setDeliveryRadiusKm(e.target.value)} className="admin-control w-full" /></FormRow>
        </div>
        <FormError>{errorMsg}</FormError>
        <FormActions label="Add outlet" pendingLabel="Adding…" pending={createOutletMutation.isPending} onCancel={onClose} />
      </form>
    </Modal>
  );
};
