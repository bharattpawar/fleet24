export interface StaleTrackingDelivery {
  deliveryId: string;
  orderId: string;
  orderNumber: string;
  deliveryStatus: string;
  pickedUpAt: string | null;
  lastLocationAt: string | null;
  minutesSilent: number;
  riderName: string | null;
  riderPhone: string | null;
}

export interface StaleTrackingResponse {
  thresholdMinutes: number;
  items: StaleTrackingDelivery[];
}
