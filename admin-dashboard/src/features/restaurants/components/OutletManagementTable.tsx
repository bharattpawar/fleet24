import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { restaurantsApi } from '@/lib/api/restaurants';
import type { RestaurantOutlet } from '@/types/restaurants';
import { Badge } from '@/components/ui/Badge';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { EmptyNote } from '@/components/ui/ListTools';
import { OutletDeliverySettingsModal } from './OutletDeliverySettingsModal';

interface OutletManagementTableProps {
  restaurantId: string;
  isRestaurantSuspended: boolean;
  outlets: RestaurantOutlet[];
}

export const OutletManagementTable: React.FC<OutletManagementTableProps> = ({
  restaurantId,
  isRestaurantSuspended,
  outlets,
}) => {
  const queryClient = useQueryClient();
  const [deliverySettingsOutlet, setDeliverySettingsOutlet] = useState<RestaurantOutlet | null>(null);
  const [overrideModalOutlet, setOverrideModalOutlet] = useState<RestaurantOutlet | null>(null);
  const [targetIsActive, setTargetIsActive] = useState<boolean>(true);
  const [targetIsAccepting, setTargetIsAccepting] = useState<boolean>(true);
  const [actionError, setActionError] = useState<string | null>(null);

  const updateOperationsMutation = useMutation({
    mutationFn: ({
      outletId,
      isActive,
      isAcceptingOrders,
    }: {
      outletId: string;
      isActive: boolean;
      isAcceptingOrders: boolean;
    }) =>
      restaurantsApi.updateOutletOperations(outletId, {
        isActive,
        isAcceptingOrders,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'restaurant', restaurantId] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'restaurants'] });
      setOverrideModalOutlet(null);
      setActionError(null);
    },
    onError: (err: any) => {
      setActionError(
        err?.response?.data?.message || err?.message || 'Failed to update outlet operational state',
      );
    },
  });

  const handleOpenOverride = (outlet: RestaurantOutlet) => {
    setOverrideModalOutlet(outlet);
    setTargetIsActive(outlet.isActive);
    setTargetIsAccepting(outlet.isAcceptingOrders);
    setActionError(null);
  };

  if (!outlets?.length) return <div className="admin-panel"><EmptyNote title="No outlets yet">An outlet is the place that cooks and takes orders.</EmptyNote></div>;

  return (
    <div className="space-y-3">
      {isRestaurantSuspended && (
        <p role="status" className="rounded-lg border border-[#E9B4AA] bg-[#FBE7E3] px-3 py-2 text-sm text-[#8A2318]">
          <strong>Parent restaurant brand is suspended.</strong> None of its outlets can take orders.
        </p>
      )}
      <div className="admin-panel overflow-x-auto">
        <table className="admin-table-fit w-full text-left">
          <thead>
            <tr><th>Outlet</th><th className="num">Radius</th><th>Shown in app</th><th>Orders</th><th><span className="sr-only">Actions</span></th></tr>
          </thead>
          <tbody>
            {outlets.map((outlet) => (
              <tr key={outlet.id}>
                <td>
                  <div className="font-bold">{outlet.name}</div>
                  <div className="text-xs text-[#5F6E66]">{outlet.address}</div>
                  <div className="text-xs text-[#5F6E66]">{outlet.phone}</div>
                </td>
                <td className="num">{outlet.deliveryRadiusKm} km</td>
                <td><Badge tone={outlet.isActive ? 'good' : 'none'}>{outlet.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge></td>
                <td><Badge tone={outlet.isAcceptingOrders ? 'good' : 'wait'}>{outlet.isAcceptingOrders ? 'ACCEPTING' : 'PAUSED'}</Badge></td>
                <td>
                  <div className="flex justify-end gap-2 whitespace-nowrap">
                    <button type="button" className="admin-control admin-small" onClick={() => setDeliverySettingsOutlet(outlet)}>Edit details</button>
                    <button type="button" className="admin-control admin-small" title="Switch this outlet on or off" onClick={() => handleOpenOverride(outlet)}>Override</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {deliverySettingsOutlet && (
        <OutletDeliverySettingsModal isOpen onClose={() => setDeliverySettingsOutlet(null)} outlet={deliverySettingsOutlet} restaurantId={restaurantId} />
      )}

      {overrideModalOutlet && (
        <ConfirmDialog
          title="Super Admin Operational Override"
          confirmLabel="Apply Live Override"
          pendingLabel="Applying…"
          pending={updateOperationsMutation.isPending}
          disabled={targetIsActive === overrideModalOutlet.isActive && targetIsAccepting === overrideModalOutlet.isAcceptingOrders}
          error={actionError}
          onConfirm={() => updateOperationsMutation.mutate({ outletId: overrideModalOutlet.id, isActive: targetIsActive, isAcceptingOrders: targetIsAccepting })}
          onCancel={() => { setOverrideModalOutlet(null); setActionError(null); }}
        >
          <p>This changes <strong>{overrideModalOutlet.name}</strong> for customers straight away.</p>
          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-[#E0E9E2] p-3">
            <input type="checkbox" className="mt-1" checked={targetIsActive} onChange={(event) => setTargetIsActive(event.target.checked)} />
            <span><span className="block font-semibold">Show in the customer app</span><span className="block text-xs text-[#5F6E66]">Off: customers cannot find this outlet.</span></span>
          </label>
          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-[#E0E9E2] p-3">
            <input type="checkbox" className="mt-1" checked={targetIsAccepting} disabled={isRestaurantSuspended && !targetIsAccepting} onChange={(event) => setTargetIsAccepting(event.target.checked)} />
            <span><span className="block font-semibold">Accept orders</span><span className="block text-xs text-[#5F6E66]">Off: customers can look but cannot order.</span></span>
          </label>
        </ConfirmDialog>
      )}
    </div>
  );
};
