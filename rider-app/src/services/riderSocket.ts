import { io, Socket } from 'socket.io-client';
import { SOCKET_URL, refreshAccessToken } from '../api/client';
import { authStorage } from '../api/storage';

/** Max back-to-back "server kicked us" recoveries before giving up until the next connect(). */
const MAX_AUTH_RECOVERIES = 3;

class RiderSocketManager {
  private socket: Socket | null = null;
  private isConnecting: boolean = false;
  private authRecoveries = 0;
  private offerListeners: Array<(offer: any) => void> = [];
  private deliveryUpdateListeners: Array<(update: any) => void> = [];
  private connectionStatusListeners: Array<(connected: boolean) => void> = [];

  public async connect(): Promise<Socket | null> {
    if (this.socket?.connected) {
      return this.socket;
    }
    if (this.isConnecting) return null;

    this.isConnecting = true;
    this.authRecoveries = 0;

    try {
      if (this.socket) {
        this.socket.removeAllListeners();
        this.socket.disconnect();
      }

      this.socket = io(`${SOCKET_URL}/tracking`, {
        transports: ['websocket'],
        autoConnect: true,
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 2000,
        reconnectionDelayMax: 15000,
        // Read the token on every (re)connect attempt, so reconnects after the 15-minute access
        // token expiry use the latest token instead of the one from the first connect.
        auth: (cb) => {
          authStorage
            .getAccessToken()
            .then((token) => cb({ token: token || undefined }))
            .catch(() => cb({}));
        },
      });

      this.socket.on('connect', () => {
        this.authRecoveries = 0;
        this.notifyConnection(true);
      });

      this.socket.on('disconnect', (reason) => {
        this.notifyConnection(false);
        // The server disconnects sockets whose token is missing/expired, and socket.io never
        // auto-reconnects after a server-side disconnect. Refresh the token and reconnect.
        if (reason === 'io server disconnect') {
          void this.recoverFromServerDisconnect();
        }
      });

      this.socket.on('connect_error', (error) => {
        this.notifyConnection(false);
      });

      // Listen for delivery offer broadcasted directly to rider's private room
      this.socket.on('delivery.offer.created', (offerPayload: any) => {
        this.offerListeners.forEach((listener) => {
          try {
            listener(offerPayload);
          } catch (e) {
            console.error('Error in offer listener:', e);
          }
        });
      });

      // Listen for active delivery status updates
      this.socket.on('delivery.status.updated', (payload: any) => {
        this.deliveryUpdateListeners.forEach((listener) => {
          try {
            listener(payload);
          } catch (e) {
            console.error('Error in delivery status listener:', e);
          }
        });
      });

      return this.socket;
    } catch (err) {
      console.error('[RiderSocket] Connection failed:', err);
      return null;
    } finally {
      this.isConnecting = false;
    }
  }

  private async recoverFromServerDisconnect(): Promise<void> {
    const socket = this.socket;
    if (!socket || this.authRecoveries >= MAX_AUTH_RECOVERIES) return;
    this.authRecoveries += 1;
    const token = await refreshAccessToken();
    if (!token) {
      console.warn('[RiderSocket] Session refresh failed; staying disconnected until next login.');
      return;
    }
    // Only reconnect the same socket instance (it may have been replaced or closed meanwhile).
    if (this.socket === socket && !socket.connected) {
      setTimeout(() => {
        if (this.socket === socket && !socket.connected) socket.connect();
      }, 1000 * this.authRecoveries);
    }
  }

  public onOfferCreated(callback: (offer: any) => void): () => void {
    this.offerListeners.push(callback);
    return () => {
      this.offerListeners = this.offerListeners.filter((cb) => cb !== callback);
    };
  }

  public onDeliveryStatusUpdated(callback: (update: any) => void): () => void {
    this.deliveryUpdateListeners.push(callback);
    return () => {
      this.deliveryUpdateListeners = this.deliveryUpdateListeners.filter((cb) => cb !== callback);
    };
  }

  public onConnectionChange(callback: (connected: boolean) => void): () => void {
    this.connectionStatusListeners.push(callback);
    // Send immediate current state
    callback(!!this.socket?.connected);
    return () => {
      this.connectionStatusListeners = this.connectionStatusListeners.filter((cb) => cb !== callback);
    };
  }

  private notifyConnection(connected: boolean) {
    this.connectionStatusListeners.forEach((cb) => {
      try {
        cb(connected);
      } catch (e) {
        console.error('Error in connection listener:', e);
      }
    });
  }

  public isConnected(): boolean {
    return !!this.socket?.connected;
  }

  public disconnect(): void {
    if (this.socket) {
      const socket = this.socket;
      this.socket = null;
      socket.removeAllListeners();
      socket.disconnect();
    }
    this.notifyConnection(false);
  }
}

export const riderSocket = new RiderSocketManager();

