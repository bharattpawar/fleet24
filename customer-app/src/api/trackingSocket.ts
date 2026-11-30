import { io, Socket } from 'socket.io-client';
import { authStorage } from './storage';
import { SOCKET_URL, refreshAccessToken } from './client';

export const WS_BASE_URL = SOCKET_URL;

export const WS_TRACKING_NAMESPACE = '/tracking';

// WebSocket event definitions matching backend TrackingGateway
export const DELIVERY_WS_EVENTS = {
  // Client -> Server
  SUBSCRIBE: 'subscribe:delivery',
  UNSUBSCRIBE: 'unsubscribe:delivery',

  // Server -> Client
  SUBSCRIBED: 'delivery.subscribed',
  UNSUBSCRIBED: 'delivery.unsubscribed',
  ERROR: 'delivery.error',

  // Lifecycle Events (Server -> Client)
  RIDER_ASSIGNED: 'delivery.rider.assigned',
  STATUS_UPDATED: 'delivery.status.updated',
  LOCATION_UPDATED: 'delivery.location.updated',
  COMPLETED: 'delivery.completed',
  CANCELLED: 'delivery.cancelled',
} as const;

export interface DeliveryLocationEvent {
  orderId: string;
  deliveryId: string;
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  heading?: number | null;
  speed?: number | null;
  capturedAt?: string | null;
  updatedAt: string;
}

export interface DeliveryRiderAssignedEvent {
  orderId: string;
  deliveryId: string;
  rider: {
    id: string;
    fullName: string | null;
    vehicleType: string;
    vehicleNumber: string | null;
    phone?: string | null;
  };
  assignedAt: string;
}

export interface DeliveryStatusUpdatedEvent {
  orderId: string;
  deliveryId: string;
  status: string;
  orderStatus: string;
  updatedAt: string;
  message?: string;
}

export interface DeliveryCompletedEvent {
  orderId: string;
  deliveryId: string;
  completedAt: string;
  message: string;
}

export interface DeliveryCancelledEvent {
  orderId: string;
  deliveryId?: string;
  reason?: string | null;
  cancelledAt: string;
}

export interface DeliveryErrorEvent {
  code: string;
  message: string;
  orderId?: string;
}

let socketInstance: Socket | null = null;
let isConnecting = false;

/**
 * Returns or initializes a shared singleton authenticated Socket.IO client instance
 * connected to the /tracking namespace.
 */
export async function getTrackingSocket(): Promise<Socket | null> {
  const token = await authStorage.getAccessToken();
  if (!token) {
    disconnectTrackingSocket();
    return null;
  }

  if (socketInstance && socketInstance.connected) {
    return socketInstance;
  }

  if (socketInstance && !socketInstance.connected && isConnecting) {
    return socketInstance;
  }

  if (socketInstance) {
    socketInstance.removeAllListeners();
    socketInstance.disconnect();
    socketInstance = null;
  }

  isConnecting = true;
  const fullWsUrl = `${WS_BASE_URL}${WS_TRACKING_NAMESPACE}`;

  socketInstance = io(fullWsUrl, {
    transports: ['websocket'],
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    timeout: 10000,
    // Read the token on every (re)connect attempt so reconnects after the 15-minute access token
    // expiry use the latest token rather than the one captured at first connect.
    auth: (cb) => {
      authStorage
        .getAccessToken()
        .then((latest) => cb({ token: latest || undefined }))
        .catch(() => cb({}));
    },
  });

  const socket = socketInstance;
  let authRecoveries = 0;

  socket.on('connect', () => {
    isConnecting = false;
    authRecoveries = 0;
  });

  socket.on('connect_error', () => {
    isConnecting = false;
  });

  socket.on('disconnect', (reason) => {
    isConnecting = false;
    // The server disconnects sockets with an expired token, and socket.io never auto-reconnects
    // after a server-side disconnect: refresh the session, then reconnect.
    if (reason !== 'io server disconnect' || authRecoveries >= 3) return;
    authRecoveries += 1;
    void refreshAccessToken().then((result) => {
      if (result.kind === 'rejected') return;
      setTimeout(() => {
        if (socketInstance === socket && !socket.connected) socket.connect();
      }, 1000 * authRecoveries);
    });
  });

  return socketInstance;
}

/**
 * Disconnects and cleans up the active tracking socket
 */
export function disconnectTrackingSocket() {
  if (socketInstance) {
    socketInstance.removeAllListeners();
    socketInstance.disconnect();
    socketInstance = null;
    isConnecting = false;
  }
}

