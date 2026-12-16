import type { LiveState, OverlayEvent } from "@newscg/shared";

export type StreamRole = "output" | "monitor";
export type StreamTransport = "connecting" | "ws" | "sse";

export interface StreamStatus {
  connected: boolean;
  transport: StreamTransport;
}

export interface StreamListener {
  onEvent?: (event: OverlayEvent) => void;
  onLiveState?: (state: LiveState) => void;
  onStatus?: (status: StreamStatus) => void;
}

interface RoleConnection {
  listeners: Set<StreamListener>;
  status: StreamStatus;
  lastSyncEvent: OverlayEvent | null;
  lastLiveState: LiveState | null;
  dispose: () => void;
}

const connections = new Map<string, RoleConnection>();

function normalizeSessionId(sessionId?: string | null): string {
  const trimmed = sessionId?.trim();
  return trimmed ? trimmed : "default";
}

function createRoleConnection(role: StreamRole, sessionId: string): RoleConnection {
  const listeners = new Set<StreamListener>();
  let status: StreamStatus = { connected: false, transport: "connecting" };
  let lastSyncEvent: OverlayEvent | null = null;
  let lastLiveState: LiveState | null = null;

  let disposed = false;
  let ws: WebSocket | null = null;
  let sse: EventSource | null = null;
  let channel: BroadcastChannel | null = null;
  let pingTimer: ReturnType<typeof setInterval> | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let everConnectedWs = false;
  let reconnectDelayMs = 1000;

  const setStatus = (next: StreamStatus) => {
    if (status.connected === next.connected && status.transport === next.transport) return;
    status = next;
    conn.status = next;
    for (const listener of listeners) {
      listener.onStatus?.(next);
    }
  };

  const dispatchEvent = (event: OverlayEvent) => {
    if (event.type === "SYNC") {
      lastSyncEvent = event;
      conn.lastSyncEvent = event;
    }
    if (event.type === "LIVE_STATE") {
      lastLiveState = event.state;
      conn.lastLiveState = event.state;
      for (const listener of listeners) {
        listener.onLiveState?.(event.state);
      }
      return;
    }
    for (const listener of listeners) {
      listener.onEvent?.(event);
    }
  };

  const clearTimers = () => {
    if (pingTimer !== null) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const sessionQuery = sessionId !== "default" ? `&session=${encodeURIComponent(sessionId)}` : "";

  const startSseFallback = () => {
    if (disposed || sse) return;
    setStatus({ connected: false, transport: "sse" });
    try {
      const stream = new EventSource(`/api/live/stream?role=${role}${sessionQuery}`);
      sse = stream;
      stream.onopen = () => {
        if (disposed) return;
        setStatus({ connected: true, transport: "sse" });
      };
      stream.onmessage = (event) => {
        if (disposed) return;
        setStatus({ connected: true, transport: "sse" });
        try {
          dispatchEvent(JSON.parse(event.data) as OverlayEvent);
        } catch (error) {
          console.error("Gagal memproses event overlay (SSE):", error);
        }
      };
      stream.onerror = () => {
        if (disposed) return;
        setStatus({ connected: false, transport: "sse" });
      };
    } catch {
      setStatus({ connected: false, transport: "sse" });
    }
  };

  const connectWs = () => {
    if (disposed) return;
    const isJsdom = typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent);
    if (isJsdom || typeof WebSocket === "undefined") {
      startSseFallback();
      return;
    }

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/api/live/ws?role=${role}${sessionQuery}`;

    let opened = false;
    try {
      const socket = new WebSocket(wsUrl);
      ws = socket;

      socket.onopen = () => {
        if (disposed) {
          socket.close();
          return;
        }
        opened = true;
        everConnectedWs = true;
        reconnectDelayMs = 1000;
        setStatus({ connected: true, transport: "ws" });

        // Edge auto-response ("ping" -> "pong") keeps socket alive without waking Durable Object
        if (pingTimer !== null) clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) {
            socket.send("ping");
          }
        }, 30_000);
      };

      socket.onmessage = (event) => {
        if (disposed || typeof event.data !== "string") return;
        if (event.data === "pong") return;
        try {
          dispatchEvent(JSON.parse(event.data) as OverlayEvent);
        } catch (error) {
          console.error("Gagal memproses event overlay (WS):", error);
        }
      };

      socket.onclose = () => {
        if (ws === socket) ws = null;
        if (pingTimer !== null) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        if (disposed) return;

        // If WS never connected (e.g. local Express dev server without WS), fall back to SSE
        if (!opened && !everConnectedWs) {
          startSseFallback();
          return;
        }

        setStatus({ connected: false, transport: "ws" });
        const delay = reconnectDelayMs;
        reconnectDelayMs = Math.min(reconnectDelayMs * 2, 10_000);
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          connectWs();
        }, delay);
      };

      socket.onerror = () => {
        // onclose will handle fallback or reconnect
      };
    } catch {
      if (!everConnectedWs) {
        startSseFallback();
      }
    }
  };

  // Local BroadcastChannel scoped per session so tabs in different rundowns never cross-talk
  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channelName = sessionId === "default" ? "newscg-live-stream" : `newscg-live-stream:${sessionId}`;
      channel = new BroadcastChannel(channelName);
      channel.onmessage = (event) => {
        if (disposed || !event.data) return;
        try {
          dispatchEvent(event.data as OverlayEvent);
        } catch (err) {
          console.error("Gagal memproses event overlay via BroadcastChannel:", err);
        }
      };
    } catch {
      // BroadcastChannel unavailable
    }
  }

  const conn: RoleConnection = {
    listeners,
    status,
    lastSyncEvent,
    lastLiveState,
    dispose: () => {
      disposed = true;
      clearTimers();
      if (ws) {
        try {
          ws.close(1000, "Client unmounted");
        } catch {
          // ignore
        }
        ws = null;
      }
      if (sse) {
        sse.close();
        sse = null;
      }
      if (channel) {
        channel.close();
        channel = null;
      }
    }
  };

  connectWs();
  return conn;
}

export function subscribeLiveStream(role: StreamRole, listener: StreamListener, sessionId?: string | null): () => void {
  const sid = normalizeSessionId(sessionId);
  const key = `${role}:${sid}`;
  let conn = connections.get(key);
  if (!conn) {
    conn = createRoleConnection(role, sid);
    connections.set(key, conn);
  }

  conn.listeners.add(listener);
  listener.onStatus?.(conn.status);
  if (conn.lastSyncEvent) listener.onEvent?.(conn.lastSyncEvent);
  if (conn.lastLiveState) listener.onLiveState?.(conn.lastLiveState);

  return () => {
    const active = connections.get(key);
    if (!active) return;
    active.listeners.delete(listener);
    if (active.listeners.size === 0) {
      active.dispose();
      connections.delete(key);
    }
  };
}
