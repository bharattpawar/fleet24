import { io, Socket } from 'socket.io-client';
import { authStorage } from './storage';
import { notifySessionExpired, refreshAuthSession, SOCKET_URL } from './client';

export const TRACKING_NAMESPACE = '/tracking';
export const MAX_AUTH_RECOVERIES = 3;
export const AUTH_STABILITY_MS = 5000;

export const RESTAURANT_WS_EVENTS = {
  SUBSCRIBE_OUTLET: 'subscribe:outlet',
  UNSUBSCRIBE_OUTLET: 'unsubscribe:outlet',
  OUTLET_SUBSCRIBED: 'outlet.subscribed',
  OUTLET_UNSUBSCRIBED: 'outlet.unsubscribed',
  ORDER_CREATED: 'order.created',
  STATUS_UPDATED: 'delivery.status.updated',
  ERROR: 'delivery.error',
} as const;

export interface OrderCreatedSocketPayload {
  orderId: string;
  orderNumber: string;
  outletId: string;
  createdAt: string;
  itemCount: number;
  totalAmount: string;
  currency: string;
  status: 'placed';
  items?: Array<{
    name: string;
    quantity: number;
  }>;
}

let socketInstance: Socket | null = null;
let connectingPromise: Promise<Socket | null> | null = null;
let recoveryPromise: Promise<void> | null = null;
let recoveryTimer: ReturnType<typeof setTimeout> | null = null;
let stabilityTimer: ReturnType<typeof setTimeout> | null = null;
let socketGeneration = 0;
let authRecoveries = 0;
const trackedOutlets = new Set<string>();

function clearRecoveryTimer(): void {
  if (recoveryTimer) {
    clearTimeout(recoveryTimer);
    recoveryTimer = null;
  }
}

function clearStabilityTimer(): void {
  if (stabilityTimer) {
    clearTimeout(stabilityTimer);
    stabilityTimer = null;
  }
}

function restoreTrackedOutlets(socket: Socket): void {
  if (!socket.connected) return;
  for (const outletId of trackedOutlets) {
    socket.emit(RESTAURANT_WS_EVENTS.SUBSCRIBE_OUTLET, { outletId });
  }
}

async function recoverFromServerDisconnect(socket: Socket, generation: number): Promise<void> {
  if (recoveryPromise) return recoveryPromise;
  if (socketInstance !== socket || generation !== socketGeneration) return;
  if (authRecoveries >= MAX_AUTH_RECOVERIES) return;

  authRecoveries += 1;

  recoveryPromise = (async () => {
    try {
      const refresh = await refreshAuthSession();
      if (socketInstance !== socket || generation !== socketGeneration) {
        return;
      }

      if (refresh.kind === 'rejected') {
        disconnectRestaurantSocket();
        await notifySessionExpired('websocket');
        return;
      }

      clearRecoveryTimer();
      const delayMs = refresh.kind === 'ok' ? 250 * authRecoveries : 1500 * authRecoveries;
      recoveryTimer = setTimeout(() => {
        recoveryTimer = null;
        if (socketInstance === socket && generation === socketGeneration && !socket.connected) {
          socket.connect();
        }
      }, delayMs);
    } finally {
      recoveryPromise = null;
    }
  })();

  return recoveryPromise;
}

/**
 * Tracks and subscribes the shared socket to an authorized outlet room.
 * Subscriptions are automatically re-joined after socket reconnection.
 */
export function subscribeOutlet(outletId: string): void {
  if (!outletId) return;
  trackedOutlets.add(outletId);
  if (socketInstance?.connected) {
    socketInstance.emit(RESTAURANT_WS_EVENTS.SUBSCRIBE_OUTLET, { outletId });
  }
}

/**
 * Unsubscribes from an outlet room and removes it from future reconnect restoration.
 */
export function unsubscribeOutlet(outletId: string): void {
  if (!outletId) return;
  trackedOutlets.delete(outletId);
  if (socketInstance?.connected) {
    socketInstance.emit(RESTAURANT_WS_EVENTS.UNSUBSCRIBE_OUTLET, { outletId });
  }
}

/**
 * Returns or initializes the shared Socket.IO `/tracking` instance with dynamic JWT auth
 * and single-flight refresh recovery when an access token expires.
 */
export async function getRestaurantSocket(): Promise<Socket | null> {
  if (socketInstance && (socketInstance.connected || socketInstance.active)) {
    return socketInstance;
  }

  if (connectingPromise) {
    return connectingPromise;
  }

  const generation = socketGeneration;

  connectingPromise = (async (): Promise<Socket | null> => {
    try {
      let token = await authStorage.getAccessToken();
      if (!token) {
        const refresh = await refreshAuthSession();
        if (generation !== socketGeneration) return null;
        if (refresh.kind === 'ok') {
          token = refresh.accessToken;
        } else {
          if (refresh.kind === 'rejected') {
            await notifySessionExpired('websocket_init');
          }
          return null;
        }
      }

      if (generation !== socketGeneration) {
        return null;
      }

      if (socketInstance) {
        if (socketInstance.io?.opts) {
          socketInstance.io.opts.reconnection = false;
        }
        socketInstance.removeAllListeners();
        socketInstance.disconnect();
        socketInstance = null;
      }

      authRecoveries = 0;

      const socket = io(`${SOCKET_URL}${TRACKING_NAMESPACE}`, {
        // Read the current access token on every connect/reconnect so rotated JWTs are used.
        auth: (cb) => {
          authStorage
            .getAccessToken()
            .then((latest) => cb({ token: latest || undefined }))
            .catch(() => cb({}));
        },
        transports: ['websocket', 'polling'],
        autoConnect: true,
        reconnection: true,
        reconnectionAttempts: 10,
        reconnectionDelay: 1500,
        timeout: 10000,
      });

      socketInstance = socket;

      socket.on('connect', () => {
        if (socketInstance !== socket || generation !== socketGeneration) return;
        clearRecoveryTimer();
        clearStabilityTimer();
        // Reset retry budget only after the session survives past initial async auth/kick.
        stabilityTimer = setTimeout(() => {
          stabilityTimer = null;
          if (socketInstance === socket && generation === socketGeneration && socket.connected) {
            authRecoveries = 0;
          }
        }, AUTH_STABILITY_MS);
        restoreTrackedOutlets(socket);
      });

      socket.on('disconnect', (reason) => {
        if (socketInstance !== socket || generation !== socketGeneration) return;
        clearStabilityTimer();
        if (reason === 'io server disconnect') {
          void recoverFromServerDisconnect(socket, generation);
        }
      });

      return socket;
    } finally {
      connectingPromise = null;
    }
  })();

  return connectingPromise;
}

/**
 * Tears down the socket, clears tracked outlet subscriptions, and cancels any pending recovery/reconnect.
 */
export function disconnectRestaurantSocket(): void {
  socketGeneration += 1;
  trackedOutlets.clear();
  clearRecoveryTimer();
  clearStabilityTimer();
  authRecoveries = 0;
  recoveryPromise = null;
  connectingPromise = null;

  if (socketInstance) {
    const socket = socketInstance;
    socketInstance = null;
    if (socket.io?.opts) {
      socket.io.opts.reconnection = false;
    }
    socket.removeAllListeners();
    socket.disconnect();
  }
}
