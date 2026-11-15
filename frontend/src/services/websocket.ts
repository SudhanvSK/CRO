import { WebSocketEvent } from '../types';

type EventCallback = (event: WebSocketEvent) => void;
type StatusCallback = (connected: boolean) => void;

class WebSocketService {
  private ws: WebSocket | null = null;
  private listeners: Map<string, Set<EventCallback>> = new Map();
  private statusListeners: Set<StatusCallback> = new Set();
  private reconnectTimeout: number | null = null;
  private pingInterval: number | null = null;
  private shouldConnect = false;

  connect() {
    this.shouldConnect = true;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = window.location.host;
    const token = localStorage.getItem('cro_token');
    const tokenQuery = token ? `?token=${encodeURIComponent(token)}` : '';
    const wsUrl = `${protocol}//${host}/ws/events${tokenQuery}`;

    try {
      this.ws = new WebSocket(wsUrl);

      this.ws.onopen = () => {
        console.log('[WS] Connected to live events hub');
        this.notifyStatus(true);
        this.startPing();
      };

      this.ws.onmessage = (event) => {
        try {
          const data: WebSocketEvent = JSON.parse(event.data);
          if (data.event_type) {
            this.notify(data.event_type, data);
            this.notify('*', data);
          }
        } catch (err) {
          console.warn('[WS] Malformed event payload:', err);
        }
      };

      this.ws.onclose = () => {
        this.notifyStatus(false);
        this.stopPing();
        if (this.shouldConnect) {
          this.reconnectTimeout = window.setTimeout(() => this.connect(), 2000);
        }
      };

      this.ws.onerror = (err) => {
        console.warn('[WS] WebSocket error:', err);
        this.ws?.close();
      };
    } catch (e) {
      console.error('[WS] Connection error:', e);
      this.reconnectTimeout = window.setTimeout(() => this.connect(), 3000);
    }
  }

  disconnect() {
    this.shouldConnect = false;
    this.stopPing();
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.notifyStatus(false);
  }

  subscribe(eventType: string, cb: EventCallback) {
    if (!this.listeners.has(eventType)) {
      this.listeners.set(eventType, new Set());
    }
    this.listeners.get(eventType)!.add(cb);

    return () => {
      this.listeners.get(eventType)?.delete(cb);
    };
  }

  onStatusChange(cb: StatusCallback) {
    this.statusListeners.add(cb);
    cb(this.isConnected());
    return () => {
      this.statusListeners.delete(cb);
    };
  }

  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  private notify(eventType: string, event: WebSocketEvent) {
    const handlers = this.listeners.get(eventType);
    if (handlers) {
      handlers.forEach((cb) => cb(event));
    }
  }

  private notifyStatus(connected: boolean) {
    this.statusListeners.forEach((cb) => cb(connected));
  }

  private startPing() {
    this.stopPing();
    this.pingInterval = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send('ping');
      }
    }, 15000);
  }

  private stopPing() {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }
}

export const wsService = new WebSocketService();
