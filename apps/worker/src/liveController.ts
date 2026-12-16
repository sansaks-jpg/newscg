import type {
  GraphicItem,
  LiveNewsAnchorInput,
  LiveReporterInput,
  LiveState,
  LiveVariantAction,
  MasterOverlayState,
  OverlayEvent
} from "@newscg/shared";
import {
  createFieldReporterGraphic,
  createNewsAnchorGraphic,
  fieldReporterGraphicId,
  newsAnchorDefaultsSchema,
  newsAnchorGraphicId,
  normalizeHeadlineTopicFields,
  reporterDefaultsSchema
} from "@newscg/shared";
import type { NewsCGStorage } from "./storage.js";

export type OverlaySubscriberRole = "output" | "monitor";

interface OverlaySubscriber {
  id: string;
  role: OverlaySubscriberRole;
  sendRaw: (chunk: string) => void;
  close: () => void;
}

export class NewsCGLiveController {
  private selectedGraphicId: string | null = null;
  private live: LiveState = {
    connection: "STANDALONE",
    commandStatus: "idle",
    selectedGraphicId: null,
    onAirGraphicId: null,
    actualOverlayInputGuid: null,
    onAirSnapshot: null,
    lastActionAt: null,
    error: null,
    overlayClientsCount: 0
  };
  private readonly idempotency = new Map<string, { signature: string; result: Promise<any>; expiresAt: number }>();
  private queue: Promise<unknown> = Promise.resolve();
  private readonly subscribers = new Map<string, OverlaySubscriber>();

  constructor(
    private readonly ctx: DurableObjectState,
    private readonly storage: NewsCGStorage
  ) {}

  private effectiveOnAirFields(graphic: GraphicItem | null, fields: Record<string, string> | null | undefined) {
    return fields ? normalizeHeadlineTopicFields(graphic?.templateType, fields) : null;
  }

  private getProgramGraphic(graphicId: string | null | undefined, snapshot?: unknown): GraphicItem | null {
    if (graphicId === newsAnchorGraphicId) {
      const defaults = newsAnchorDefaultsSchema.safeParse(snapshot);
      return defaults.success && defaults.data.name ? createNewsAnchorGraphic(defaults.data) : null;
    }
    if (graphicId === fieldReporterGraphicId) {
      const defaults = reporterDefaultsSchema.safeParse(snapshot);
      return defaults.success && defaults.data.name ? createFieldReporterGraphic(defaults.data) : null;
    }
    return graphicId ? this.storage.getGraphic(graphicId) : null;
  }

  private getOutputClientsCount(): number {
    let count = this.ctx.getWebSockets("output").length;
    for (const sub of this.subscribers.values()) {
      if (sub.role === "output") count++;
    }
    return count;
  }

  private buildSyncEvent(): OverlayEvent {
    const current = this.storage.getOnAir();
    const graphic = this.getProgramGraphic(current?.graphicId, current?.snapshot);
    const master = this.storage.getMasterOverlay();
    return {
      type: "SYNC",
      onAir: Boolean(current?.graphicId),
      graphic,
      fields: this.effectiveOnAirFields(graphic, current?.snapshot),
      master,
      revision: this.storage.getOverlayRevision()
    };
  }

  private sendWsSafe(ws: WebSocket, payload: string) {
    try {
      ws.send(payload);
    } catch {
      try {
        ws.close(1011, "Send failed");
      } catch {
        // already closed
      }
    }
  }

  broadcastLiveStateToMonitors() {
    const monitors = this.ctx.getWebSockets("monitor");
    if (monitors.length === 0 && this.subscribers.size === 0) return;
    const event: OverlayEvent = { type: "LIVE_STATE", state: this.getLiveState() };
    const json = JSON.stringify(event);
    for (const ws of monitors) {
      this.sendWsSafe(ws, json);
    }
    const ssePayload = `data: ${json}\n\n`;
    for (const sub of this.subscribers.values()) {
      if (sub.role !== "monitor") continue;
      try {
        sub.sendRaw(ssePayload);
      } catch {
        sub.close();
      }
    }
  }

  private broadcastOverlayEvent(event: OverlayEvent) {
    const revision = this.storage.nextOverlayRevision();
    const eventWithRevision: OverlayEvent = { ...event, revision };
    const json = JSON.stringify(eventWithRevision);
    for (const ws of this.ctx.getWebSockets()) {
      this.sendWsSafe(ws, json);
    }
    const payload = `data: ${json}\n\n`;
    for (const sub of this.subscribers.values()) {
      try {
        sub.sendRaw(payload);
      } catch {
        sub.close();
      }
    }
    this.broadcastLiveStateToMonitors();
  }

  handleWebSocketUpgrade(_request: Request, role: OverlaySubscriberRole): Response {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket];
    this.ctx.acceptWebSocket(server, [role]);

    // Send initial SYNC snapshot immediately
    this.sendWsSafe(server, JSON.stringify(this.buildSyncEvent()));
    if (role === "monitor") {
      this.sendWsSafe(server, JSON.stringify({ type: "LIVE_STATE", state: this.getLiveState() }));
    } else {
      // Output client connected — notify monitors immediately
      this.broadcastLiveStateToMonitors();
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  handleWebSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== "string") return;
    if (message === "ping") {
      this.sendWsSafe(ws, "pong");
      return;
    }
    if (message === "sync") {
      this.sendWsSafe(ws, JSON.stringify(this.buildSyncEvent()));
      const tags = this.ctx.getTags(ws);
      if (tags.includes("monitor")) {
        this.sendWsSafe(ws, JSON.stringify({ type: "LIVE_STATE", state: this.getLiveState() }));
      }
    }
  }

  handleWebSocketDisconnect(ws: WebSocket) {
    const tags = this.ctx.getTags(ws);
    try {
      ws.close(1000, "Closed");
    } catch {
      // already closed
    }
    if (tags.includes("output")) {
      this.broadcastLiveStateToMonitors();
    }
  }

  createSseResponse(request: Request, role: OverlaySubscriberRole): Response {
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const writer = writable.getWriter();
    const encoder = new TextEncoder();
    const id = crypto.randomUUID();
    let closed = false;
    let keepAlive: ReturnType<typeof setInterval> | null = null;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (keepAlive !== null) {
        clearInterval(keepAlive);
        keepAlive = null;
      }
      this.subscribers.delete(id);
      writer.close().catch(() => {});
      if (role === "output") {
        this.broadcastLiveStateToMonitors();
      }
    };

    const sendRaw = (chunk: string) => {
      if (closed) return;
      writer.write(encoder.encode(chunk)).catch(() => {
        cleanup();
      });
    };

    this.subscribers.set(id, { id, role, sendRaw, close: cleanup });

    const syncEvent = this.buildSyncEvent();
    sendRaw(": connected\n\n");
    sendRaw(`data: ${JSON.stringify(syncEvent)}\n\n`);
    if (role === "monitor") {
      sendRaw(`data: ${JSON.stringify({ type: "LIVE_STATE", state: this.getLiveState() })}\n\n`);
    } else {
      this.broadcastLiveStateToMonitors();
    }

    keepAlive = setInterval(() => {
      sendRaw(": ping\n\n");
    }, 25_000);

    request.signal.addEventListener("abort", cleanup, { once: true });

    return new Response(readable, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "Connection": "keep-alive",
        "X-Accel-Buffering": "no",
        "Access-Control-Allow-Origin": "*"
      }
    });
  }

  private enqueue<T>(key: string, signature: string, action: () => Promise<T>): Promise<T> {
    const now = Date.now();
    // Lazy expiry — no setTimeout so Durable Object can hibernate immediately when idle
    for (const [k, entry] of this.idempotency) {
      if (entry.expiresAt <= now) this.idempotency.delete(k);
    }
    const existing = this.idempotency.get(key);
    if (existing) {
      if (existing.signature !== signature) {
        const error = Object.assign(
          new Error("Idempotency-Key sudah digunakan untuk perintah atau data siaran berbeda. Gunakan kunci baru."),
          { status: 409, code: "IDEMPOTENCY_KEY_CONFLICT" }
        );
        return Promise.reject(error);
      }
      return existing.result;
    }
    const result = this.queue.then(action, action);
    this.queue = result.catch(() => undefined);
    this.idempotency.set(key, { signature, result, expiresAt: now + 60_000 });
    return result;
  }

  getLiveState(): LiveState {
    const persisted = this.storage.getOnAir();
    const outputClientsCount = this.getOutputClientsCount();
    const connection = outputClientsCount > 0 ? "CONNECTED" : "STANDALONE";
    return {
      ...this.live,
      selectedGraphicId: this.selectedGraphicId,
      connection,
      overlayClientsCount: outputClientsCount,
      onAirGraphicId: persisted?.graphicId || null,
      actualOverlayInputGuid: persisted?.graphicId ? "web-overlay" : null,
      onAirSnapshot: this.effectiveOnAirFields(
        this.getProgramGraphic(persisted?.graphicId, persisted?.snapshot),
        persisted?.snapshot
      )
    };
  }

  prepare(graphicId: string): LiveState {
    if (!this.storage.getGraphic(graphicId)) throw new Error("Grafis tidak ditemukan");
    this.selectedGraphicId = graphicId;
    this.live = { ...this.live, selectedGraphicId: this.selectedGraphicId, error: null };
    return this.getLiveState();
  }

  take(graphicId: string, idempotencyKey: string, options?: { presentation?: "clean"; fields?: Record<string, string> }) {
    return this.enqueue(
      idempotencyKey,
      `TAKE:${JSON.stringify([graphicId, options?.presentation ?? null, options?.fields ?? null])}`,
      async () => {
        const requestId = crypto.randomUUID();
        const graphic = this.storage.getGraphic(graphicId);
        this.live = { ...this.live, commandStatus: "pending", error: null, lastActionAt: new Date().toISOString() };

        try {
          if (!graphic) throw new Error("Grafis tidak ditemukan");
          if (!this.storage.getItem(graphic.itemId)?.cgRequired) throw new Error("TAKE diblokir: item rundown ditandai tanpa CG.");
          const previous = this.storage.getOnAir();
          const previousGraphic = previous?.graphicId ? this.storage.getGraphic(previous.graphicId) : null;
          const switchDetail = Boolean(
            previousGraphic &&
              previousGraphic.id !== graphic.id &&
              previousGraphic.itemId === graphic.itemId &&
              ["HEADLINE", "SOT"].includes(previousGraphic.templateType) &&
              ["HEADLINE", "SOT"].includes(graphic.templateType)
          );
          const sourceFields = options?.fields || graphic.draftFields;
          const normalized = normalizeHeadlineTopicFields(graphic.templateType, sourceFields);
          const effectiveFields: Record<string, string> =
            options?.presentation === "clean"
              ? { ...normalized, showLocation: "false", showKicker: "false", layoutStyle: "single" }
              : { ...normalized };
          if (switchDetail && previous?.snapshot && !options?.fields) {
            const snapshot = this.effectiveOnAirFields(previousGraphic, previous.snapshot) || {};
            effectiveFields.location = snapshot.location || effectiveFields.location || "";
            effectiveFields.showLocation = snapshot.showLocation ?? (snapshot.location?.trim() ? "true" : "false");
          }

          const master = this.storage.saveProgramWithTicker(graphic, effectiveFields);
          this.live = {
            ...this.live,
            commandStatus: "confirmed",
            onAirGraphicId: graphic.id,
            actualOverlayInputGuid: "web-overlay",
            onAirSnapshot: effectiveFields,
            error: null
          };
          this.broadcastOverlayEvent({ type: switchDetail ? "SWITCH_DETAIL" : "TAKE", graphic, fields: effectiveFields, master });
          const currentOutputs = this.getOutputClientsCount();
          const statusNote = currentOutputs > 0 ? `(${currentOutputs} output terhubung)` : "(siaga / belum ada output vMix-OBS)";
          this.storage.logAction("TAKE", "confirmed", `${graphic.templateType} terkonfirmasi ON AIR ${statusNote}`, graphic.id, requestId);
          return {
            requestId,
            commandStatus: "confirmed",
            actualOverlayInputGuid: "web-overlay",
            timestamp: new Date().toISOString(),
            error: null,
            state: this.getLiveState()
          };
        } catch (e: any) {
          this.live = { ...this.live, commandStatus: "failed", error: e.message };
          this.storage.logAction("TAKE", "failed", e.message, graphic?.id, requestId);
          return {
            requestId,
            commandStatus: "failed",
            actualOverlayInputGuid: null,
            timestamp: new Date().toISOString(),
            error: e.message,
            state: this.getLiveState()
          };
        }
      }
    );
  }

  takeNewsAnchor(input: LiveNewsAnchorInput, idempotencyKey: string) {
    return this.enqueue(
      idempotencyKey,
      `NEWS_ANCHOR:${JSON.stringify([input.action, input.defaults ?? null, input.rundownId ?? null])}`,
      async () => {
        const requestId = crypto.randomUUID();
        try {
          const defaults =
            input.defaults || (input.rundownId ? this.storage.getRundown(input.rundownId)?.newsAnchor : null) || this.storage.getNewsAnchorDefaults();
          if (!defaults.name.trim()) throw new Error("Isi Nama Anchor di Pengaturan Default News Anchor sebelum menayangkan.");
          const graphic = createNewsAnchorGraphic(defaults);
          const current = this.storage.getOnAir();
          const update = current?.graphicId === newsAnchorGraphicId;
          if (input.action === "update" && !update) throw new Error("UPDATE diblokir: news anchor tidak sedang ON AIR.");
          const fields = { ...graphic.draftFields };
          this.storage.saveOnAir(graphic.id, "web-overlay", 1, fields, "confirmed");
          this.live = {
            ...this.live,
            commandStatus: "confirmed",
            onAirGraphicId: graphic.id,
            onAirSnapshot: fields,
            actualOverlayInputGuid: "web-overlay",
            lastActionAt: new Date().toISOString(),
            error: null
          };
          this.broadcastOverlayEvent(
            update
              ? { type: "UPDATE", graphicId: graphic.id, fields, master: this.storage.getMasterOverlay() }
              : { type: "TAKE", graphic, fields, master: this.storage.getMasterOverlay() }
          );
          this.storage.logAction(update ? "UPDATE" : "TAKE", "confirmed", "News anchor default terkonfirmasi ON AIR", graphic.id, requestId);
          return {
            requestId,
            commandStatus: "confirmed",
            actualOverlayInputGuid: "web-overlay",
            timestamp: new Date().toISOString(),
            error: null,
            state: this.getLiveState()
          };
        } catch (error) {
          const message = error instanceof Error ? error.message : "News anchor gagal ditayangkan";
          this.live = { ...this.live, commandStatus: "failed", error: message };
          this.storage.logAction(input.action === "update" ? "UPDATE" : "TAKE", "failed", message, newsAnchorGraphicId, requestId);
          return {
            requestId,
            commandStatus: "failed",
            actualOverlayInputGuid: this.storage.getOnAir()?.inputGuid || null,
            timestamp: new Date().toISOString(),
            error: message,
            state: this.getLiveState()
          };
        }
      }
    );
  }

  takeFieldReporter(input: LiveReporterInput, idempotencyKey: string) {
    return this.enqueue(
      idempotencyKey,
      `FIELD_REPORTER:${JSON.stringify([input.action, input.defaults ?? null, input.rundownId ?? null])}`,
      async () => {
        const requestId = crypto.randomUUID();
        try {
          const defaults =
            input.defaults || (input.rundownId ? this.storage.getRundown(input.rundownId)?.reporter : null) || this.storage.getReporterDefaults();
          if (!defaults.name.trim()) throw new Error("Isi Nama Reporter Lapangan di Pengaturan Default Reporter Lapangan sebelum menayangkan.");
          const graphic = createFieldReporterGraphic(defaults);
          const current = this.storage.getOnAir();
          const update = current?.graphicId === fieldReporterGraphicId;
          if (input.action === "update" && !update) throw new Error("UPDATE diblokir: reporter lapangan tidak sedang ON AIR.");
          const fields = { ...graphic.draftFields };
          this.storage.saveOnAir(graphic.id, "web-overlay", 1, fields, "confirmed");
          this.live = {
            ...this.live,
            commandStatus: "confirmed",
            onAirGraphicId: graphic.id,
            onAirSnapshot: fields,
            actualOverlayInputGuid: "web-overlay",
            lastActionAt: new Date().toISOString(),
            error: null
          };
          this.broadcastOverlayEvent(
            update
              ? { type: "UPDATE", graphicId: graphic.id, fields, master: this.storage.getMasterOverlay() }
              : { type: "TAKE", graphic, fields, master: this.storage.getMasterOverlay() }
          );
          this.storage.logAction(update ? "UPDATE" : "TAKE", "confirmed", "Reporter lapangan default terkonfirmasi ON AIR", graphic.id, requestId);
          return {
            requestId,
            commandStatus: "confirmed",
            actualOverlayInputGuid: "web-overlay",
            timestamp: new Date().toISOString(),
            error: null,
            state: this.getLiveState()
          };
        } catch (error) {
          const message = error instanceof Error ? error.message : "Reporter lapangan gagal ditayangkan";
          this.live = { ...this.live, commandStatus: "failed", error: message };
          this.storage.logAction(input.action === "update" ? "UPDATE" : "TAKE", "failed", message, fieldReporterGraphicId, requestId);
          return {
            requestId,
            commandStatus: "failed",
            actualOverlayInputGuid: this.storage.getOnAir()?.inputGuid || null,
            timestamp: new Date().toISOString(),
            error: message,
            state: this.getLiveState()
          };
        }
      }
    );
  }

  updateLive(
    graphicId: string,
    idempotencyKey: string,
    options?: { syncComposition?: boolean; fields?: Record<string, string> }
  ) {
    return this.enqueue(
      idempotencyKey,
      `UPDATE:${JSON.stringify([graphicId, options?.syncComposition ?? false, options?.fields ?? null])}`,
      async () => {
        const requestId = crypto.randomUUID();
        try {
          const graphic = this.storage.getGraphic(graphicId);
          const current = this.storage.getOnAir();
          const previousGraphic = current?.graphicId ? this.storage.getGraphic(current.graphicId) : null;
          const switchDetail = Boolean(
            graphic &&
              previousGraphic &&
              previousGraphic.id !== graphic.id &&
              previousGraphic.itemId === graphic.itemId &&
              ["HEADLINE", "SOT"].includes(previousGraphic.templateType) &&
              ["HEADLINE", "SOT"].includes(graphic.templateType)
          );
          if (!graphic || !current || (current.graphicId !== graphicId && !switchDetail)) {
            throw new Error("UPDATE diblokir: grafis ini tidak terverifikasi ON AIR");
          }
          this.live = { ...this.live, commandStatus: "pending", error: null };

          const existingSnapshot = this.effectiveOnAirFields(previousGraphic, current.snapshot) || {};
          const effectiveFields: Record<string, string> = {
            ...normalizeHeadlineTopicFields(graphic.templateType, options?.fields || graphic.draftFields)
          };
          if (!options?.syncComposition && !options?.fields) {
            if (existingSnapshot.showLocation !== undefined) effectiveFields.showLocation = existingSnapshot.showLocation;
            if (existingSnapshot.showKicker !== undefined) effectiveFields.showKicker = existingSnapshot.showKicker;
            if (existingSnapshot.layoutStyle !== undefined) effectiveFields.layoutStyle = existingSnapshot.layoutStyle;
          }
          if (switchDetail && !options?.fields) {
            effectiveFields.location = existingSnapshot.location || effectiveFields.location || "";
            effectiveFields.showLocation = existingSnapshot.showLocation ?? (existingSnapshot.location?.trim() ? "true" : "false");
          }
          this.storage.markGraphicPushed(graphic.id, effectiveFields);
          this.storage.saveOnAir(graphic.id, "web-overlay", 1, effectiveFields, "confirmed");
          this.live = {
            ...this.live,
            commandStatus: "confirmed",
            onAirGraphicId: graphic.id,
            onAirSnapshot: effectiveFields,
            lastActionAt: new Date().toISOString(),
            error: null
          };
          this.broadcastOverlayEvent(
            switchDetail
              ? { type: "SWITCH_DETAIL", graphic, fields: effectiveFields, master: this.storage.getMasterOverlay() }
              : { type: "UPDATE", graphicId: graphic.id, fields: effectiveFields, master: this.storage.getMasterOverlay() }
          );
          this.storage.logAction("UPDATE", "confirmed", "Konten ON AIR diperbarui (Web Overlay)", graphic.id, requestId);
          return {
            requestId,
            commandStatus: "confirmed",
            actualOverlayInputGuid: "web-overlay",
            timestamp: new Date().toISOString(),
            error: null,
            state: this.getLiveState()
          };
        } catch (e: any) {
          this.live = { ...this.live, commandStatus: "failed", error: e.message };
          this.storage.logAction("UPDATE", "failed", e.message, graphicId, requestId);
          return {
            requestId,
            commandStatus: "failed",
            actualOverlayInputGuid: this.storage.getOnAir()?.inputGuid || null,
            timestamp: new Date().toISOString(),
            error: e.message,
            state: this.getLiveState()
          };
        }
      }
    );
  }

  takeVariantLive(graphicId: string, action: LiveVariantAction, idempotencyKey: string) {
    return this.enqueue(idempotencyKey, `VARIANT:${JSON.stringify([graphicId, action])}`, async () => {
      const requestId = crypto.randomUUID();
      try {
        const graphic = this.storage.getGraphic(graphicId);
        const current = this.storage.getOnAir();
        if (!graphic || !current || current.graphicId !== graphicId) {
          throw new Error("Perubahan varian diblokir: grafis ini tidak sedang ON AIR");
        }

        const currentSnapshot =
          this.effectiveOnAirFields(graphic, current.snapshot) || normalizeHeadlineTopicFields(graphic.templateType, graphic.draftFields);
        const updatedSnapshot = { ...currentSnapshot };

        if (action === "clean-headline") {
          updatedSnapshot.showLocation = "false";
          updatedSnapshot.showKicker = "false";
          updatedSnapshot.layoutStyle = "single";
        } else if (action === "toggle-location") {
          if (!currentSnapshot.location?.trim()) throw new Error("Data lokasi belum tersedia pada berita ini");
          updatedSnapshot.showLocation = currentSnapshot.showLocation !== "false" ? "false" : "true";
        } else if (action === "toggle-kicker") {
          if (!currentSnapshot.kicker?.trim()) throw new Error("Topik/kicker belum tersedia pada berita ini");
          updatedSnapshot.showKicker = currentSnapshot.showKicker !== "false" ? "false" : "true";
        } else if (action === "toggle-detail") {
          if (!currentSnapshot.subline?.trim()) throw new Error("Detail/subline belum tersedia pada berita ini");
          updatedSnapshot.layoutStyle = currentSnapshot.layoutStyle === "sub" ? "single" : "sub";
        } else {
          throw new Error(`Aksi varian '${action}' tidak dikenal`);
        }

        this.storage.saveOnAir(graphic.id, "web-overlay", 1, updatedSnapshot, "confirmed");
        this.live = {
          ...this.live,
          commandStatus: "confirmed",
          onAirSnapshot: updatedSnapshot,
          lastActionAt: new Date().toISOString(),
          error: null
        };
        this.broadcastOverlayEvent({
          type: "UPDATE",
          graphicId: graphic.id,
          fields: updatedSnapshot,
          master: this.storage.getMasterOverlay()
        });
        this.storage.logAction("VARIANT", "confirmed", `Varian ${action} diterapkan pada ${graphic.id}`, graphic.id, requestId);
        return {
          requestId,
          commandStatus: "confirmed",
          actualOverlayInputGuid: "web-overlay",
          timestamp: new Date().toISOString(),
          error: null,
          state: this.getLiveState()
        };
      } catch (e: any) {
        this.live = { ...this.live, commandStatus: "failed", error: e.message };
        this.storage.logAction("VARIANT", "failed", e.message, graphicId, requestId);
        return {
          requestId,
          commandStatus: "failed",
          actualOverlayInputGuid: this.storage.getOnAir()?.inputGuid || null,
          timestamp: new Date().toISOString(),
          error: e.message,
          state: this.getLiveState()
        };
      }
    });
  }

  clearLive(idempotencyKey: string) {
    return this.enqueue(idempotencyKey, "CLEAR", async () => {
      const requestId = crypto.randomUUID();
      try {
        const current = this.storage.getOnAir();
        if (!current?.graphicId) throw new Error("Tidak ada grafis NewsCG yang terverifikasi ON AIR");
        this.live = { ...this.live, commandStatus: "pending", error: null };
        this.storage.saveOnAir(null, null, 1, null, "confirmed");
        this.live = {
          ...this.live,
          commandStatus: "confirmed",
          onAirGraphicId: null,
          actualOverlayInputGuid: null,
          onAirSnapshot: null,
          lastActionAt: new Date().toISOString(),
          error: null
        };
        this.broadcastOverlayEvent({ type: "CLEAR", master: this.storage.getMasterOverlay() });
        this.storage.logAction("CLEAR", "confirmed", "Lower third NewsCG terkonfirmasi bersih (Web Overlay)", current.graphicId, requestId);
        return {
          requestId,
          commandStatus: "confirmed",
          actualOverlayInputGuid: null,
          timestamp: new Date().toISOString(),
          error: null,
          state: this.getLiveState()
        };
      } catch (e: any) {
        this.live = { ...this.live, commandStatus: "failed", error: e.message };
        const current = this.storage.getOnAir();
        this.storage.logAction("CLEAR", "failed", e.message, current?.graphicId, requestId);
        return {
          requestId,
          commandStatus: "failed",
          actualOverlayInputGuid: current?.inputGuid || null,
          timestamp: new Date().toISOString(),
          error: e.message,
          state: this.getLiveState()
        };
      }
    });
  }

  clearAllLive(idempotencyKey: string, options?: { immediate?: boolean }) {
    return this.enqueue(idempotencyKey, `CLEAR_ALL:${options?.immediate !== false}`, async () => {
      const requestId = crypto.randomUUID();
      try {
        this.live = { ...this.live, commandStatus: "pending", error: null };
        this.storage.saveMasterAndClearOnAir({
          showLogo: false,
          showTicker: false,
          showLiveBadge: false,
          showProgramLogo: false,
          showWeather: false,
          tickerText: "",
          tickerRundownId: null,
          tickerForDate: null
        });
        this.live = {
          ...this.live,
          commandStatus: "confirmed",
          onAirGraphicId: null,
          actualOverlayInputGuid: null,
          onAirSnapshot: null,
          lastActionAt: new Date().toISOString(),
          error: null
        };
        const immediate = options?.immediate !== false;
        this.broadcastOverlayEvent(immediate ? { type: "CLEAR_ALL_IMMEDIATE" } : { type: "CLEAR_ALL_ANIMATED" });
        this.storage.logAction("CLEAR_ALL", "confirmed", `Seluruh layer grafis (Blackout) dibersihkan (${immediate ? "Instan" : "Animasi"})`, null, requestId);
        return {
          requestId,
          commandStatus: "confirmed",
          actualOverlayInputGuid: null,
          timestamp: new Date().toISOString(),
          error: null,
          state: this.getLiveState()
        };
      } catch (error) {
        const message = `Gagal mengosongkan seluruh layer: ${error instanceof Error ? error.message : "Kesalahan penyimpanan"}`;
        this.live = { ...this.live, commandStatus: "failed", error: message };
        this.storage.logAction("CLEAR_ALL", "failed", message, this.storage.getOnAir()?.graphicId, requestId);
        return {
          requestId,
          commandStatus: "failed",
          actualOverlayInputGuid: this.storage.getOnAir()?.inputGuid || null,
          timestamp: new Date().toISOString(),
          error: message,
          state: this.getLiveState()
        };
      }
    });
  }

  setStage(mode: "empty" | "logo" | "full", idempotencyKey: string) {
    return this.enqueue(idempotencyKey, `STAGE:${mode}`, async () => {
      try {
        this.live = { ...this.live, commandStatus: "pending", error: null };
        const liputan7 = this.storage.getMasterOverlay().broadcastTemplate === "liputan7";
        const master = this.storage.saveMasterAndClearOnAir({
          showLogo: mode !== "empty",
          showTicker: mode === "full",
          showLiveBadge: mode === "full",
          showProgramLogo: liputan7 && mode !== "empty",
          showWeather: liputan7 && mode === "full"
        });
        this.live = { ...this.live, commandStatus: "confirmed", error: null, lastActionAt: new Date().toISOString() };
        this.broadcastOverlayEvent({ type: "SYNC", onAir: false, graphic: null, fields: null, master });
        this.storage.logAction("STAGE", "confirmed", `Preset ${mode}`);
        return { state: this.getLiveState(), master, commandStatus: "confirmed" };
      } catch (error) {
        const message = `Gagal menerapkan preset ${mode}: ${error instanceof Error ? error.message : "Kesalahan penyimpanan"}`;
        this.live = { ...this.live, commandStatus: "failed", error: message };
        this.storage.logAction("STAGE", "failed", message, this.storage.getOnAir()?.graphicId);
        return { state: this.getLiveState(), master: this.storage.getMasterOverlay(), commandStatus: "failed", error: message };
      }
    });
  }

  updateMasterState(patch: Partial<MasterOverlayState>): Promise<MasterOverlayState> {
    const action = () => {
      const updated = this.storage.saveMasterOverlay(patch);
      this.broadcastOverlayEvent({ type: "MASTER_UPDATE", master: updated });
      this.storage.logAction("MASTER", "confirmed", "Master broadcast layer diperbarui");
      return updated;
    };
    const result = this.queue.then(action, action);
    this.queue = result.catch(() => undefined);
    return result;
  }

  applyRundownTicker(rundownId: string, idempotencyKey: string, immediate = false) {
    return this.enqueue(idempotencyKey, `TICKER:${rundownId}:${immediate}`, async () => {
      const program = this.storage.getOnAir();
      const graphic = program?.graphicId ? this.storage.getGraphic(program.graphicId) : null;
      if (graphic && this.storage.getItem(graphic.itemId)?.rundownId !== rundownId) {
        throw Object.assign(
          new Error("Ticker berasal dari rundown berbeda dengan CG Program. TAKE rundown target atau CLEAR dengan instruksi operator terlebih dahulu."),
          { status: 409 }
        );
      }
      const master = this.storage.saveMasterOverlay(this.storage.rundownTickerSnapshot(rundownId, immediate));
      this.broadcastOverlayEvent({ type: "MASTER_UPDATE", master });
      this.storage.logAction("TICKER", "confirmed", `Ticker rundown ${rundownId} diterapkan`);
      return { commandStatus: "confirmed" as const, state: this.getLiveState(), master };
    });
  }
}
