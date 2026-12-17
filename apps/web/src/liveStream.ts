import { defaultMasterOverlayState } from "@newscg/shared";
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

type SyncOverlayEvent = Extract<OverlayEvent, { type: "SYNC" }>;

interface RoleConnection {
  listeners: Set<StreamListener>;
  status: StreamStatus;
  lastSyncEvent: SyncOverlayEvent | null;
  lastLiveState: LiveState | null;
  requestSync: () => void;
  dispose: () => void;
}

const connections = new Map<string, RoleConnection>();

function normalizeSessionId(sessionId?: string | null): string {
  const trimmed = sessionId?.trim();
  return trimmed ? trimmed : "default";
}

function foldSyncEvent(current: SyncOverlayEvent | null, event: OverlayEvent): SyncOverlayEvent | null {
  switch (event.type) {
    case "SYNC":
      return event;
    case "TAKE":
    case "SWITCH_DETAIL":
      return {
        type: "SYNC",
        onAir: true,
        graphic: event.graphic,
        fields: event.fields,
        master: event.master,
        revision: event.revision ?? current?.revision
      };
    case "UPDATE":
      if (!current) return current;
      return {
        ...current,
        fields: current.onAir && current.graphic?.id === event.graphicId ? event.fields : current.fields,
        master: event.master,
        revision: event.revision ?? current.revision
      };
    case "MASTER_UPDATE":
      return {
        type: "SYNC",
        onAir: current?.onAir ?? false,
        graphic: current?.graphic ?? null,
        fields: current?.fields ?? null,
        master: event.master,
        revision: event.revision ?? current?.revision
      };
    case "CLEAR":
      return {
        type: "SYNC",
        onAir: false,
        graphic: null,
        fields: null,
        master: event.master,
        revision: event.revision ?? current?.revision
      };
    case "CLEAR_ALL":
    case "CLEAR_ALL_IMMEDIATE":
    case "CLEAR_ALL_ANIMATED":
      return {
        type: "SYNC",
        onAir: false,
        graphic: null,
        fields: null,
        master: {
          ...(current?.master ?? defaultMasterOverlayState),
          showLogo: false,
          showTicker: false,
          showLiveBadge: false,
          showProgramLogo: false,
          showWeather: false
        },
        revision: event.revision ?? current?.revision
      };
    case "LIVE_STATE":
      return current;
  }
}

function createRoleConnection(role: StreamRole, sessionId: string): RoleConnection {
  const listeners = new Set<StreamListener>();
  let status: StreamStatus = { connected: false, transport: "connecting" };
  let lastSyncEvent: SyncOverlayEvent | null = null;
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
    const nextSync = foldSyncEvent(lastSyncEvent, event);
    if (nextSync !== lastSyncEvent) {
      lastSyncEvent = nextSync;
      conn.lastSyncEvent = nextSync;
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
    requestSync: () => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send("sync");
        } catch {
          // ignore
        }
      }
    },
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
  const existed = Boolean(conn);
  if (!conn) {
    conn = createRoleConnection(role, sid);
    connections.set(key, conn);
  }

  conn.listeners.add(listener);
  listener.onStatus?.(conn.status);
  if (conn.lastSyncEvent) listener.onEvent?.(conn.lastSyncEvent);
  if (conn.lastLiveState) listener.onLiveState?.(conn.lastLiveState);
  if (existed && !conn.lastSyncEvent) conn.requestSync();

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
