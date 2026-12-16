import { DurableObject } from "cloudflare:workers";
import {
  actionLogLimitSchema,
  bccMasterOverlayPatchSchema,
  broadcastLogoMimeTypeSchema,
  broadcastLogoUploadSpec,
  graphicInputSchema,
  graphicPatchSchema,
  headlineDefaultsPatchSchema,
  liveClearAllInputSchema,
  liveClearInputSchema,
  liveNewsAnchorInputSchema,
  livePrepareInputSchema,
  liveReporterInputSchema,
  liveStageInputSchema,
  liveTakeInputSchema,
  liveTickerInputSchema,
  liveUpdateInputSchema,
  liveVariantInputSchema,
  masterOverlayPatchSchema,
  newsAnchorDefaultsPatchSchema,
  reporterDefaultsPatchSchema,
  rundownBroadcastSchema,
  rundownImportInputSchema,
  rundownInputSchema,
  rundownItemInputSchema,
  rundownItemPatchSchema,
  rundownPatchSchema,
  rundownReorderInputSchema,
  settingsPatchSchema,
  storySaveInputSchema,
  usesGlobalTickerTemplate,
  validateGraphicPatch,
  weatherLocationSchema
} from "@newscg/shared";
import { agentApiDiscovery, agentOpenApi } from "../../server/src/agentApi.js";
import agentsMd from "../../../AGENTS.md";
import aiAgentApiMd from "../../../docs/AI_AGENT_API.md";
import aiRundownGuideMd from "../../../docs/AI_RUNDOWN_GUIDE.md";
import cgGuideMd from "../../../docs/CG_GUIDE.md";
import { NewsCGLiveController } from "./liveController.js";
import { LogoUploadError, validateLogoImageBytes } from "./logoUpload.js";
import { NewsCGStorage } from "./storage.js";
import { createWeatherService } from "./weather.js";

const IDEMPOTENT_LIVE_PATHS = new Set([
  "/api/live/news-anchor",
  "/api/live/reporter",
  "/api/live/take",
  "/api/live/update",
  "/api/live/variant",
  "/api/live/clear",
  "/api/live/clear-all",
  "/api/live/stage",
  "/api/live/ticker"
]);

function corsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Idempotency-Key, X-NewsCG-Session"
  };
  if (origin) {
    headers["Access-Control-Allow-Credentials"] = "true";
    headers["Vary"] = "Origin";
  }
  return headers;
}

const statelessWeatherCache = new Map<string, any>();
const edgeWeatherService = createWeatherService({
  getCachedWeather: (adm4) => statelessWeatherCache.get(adm4) ?? null,
  saveCachedWeather: (adm4, forecast) => {
    if (statelessWeatherCache.size >= 128) {
      statelessWeatherCache.delete(statelessWeatherCache.keys().next().value!);
    }
    statelessWeatherCache.set(adm4, forecast);
  }
});

function jsonResponse(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders
    }
  });
}

function markdownResponse(content: string): Response {
  return new Response(content, {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8"
    }
  });
}

class RequestBodyError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function readJsonBody(request: Request, maxBytes = 2 * 1024 * 1024): Promise<any> {
  const contentLength = request.headers.get("content-length");
  if (contentLength && Number(contentLength) > maxBytes) {
    throw new RequestBodyError("Ukuran data melebihi batas 2 MB. Kurangi isi permintaan.", 413);
  }
  const buffer = await request.arrayBuffer();
  if (buffer.byteLength > maxBytes) {
    throw new RequestBodyError("Ukuran data melebihi batas 2 MB. Kurangi isi permintaan.", 413);
  }
  if (buffer.byteLength === 0) return undefined;
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    throw new RequestBodyError("Encoding data tidak didukung. Gunakan UTF-8 tanpa kompresi yang tidak didukung.", 415);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new RequestBodyError("Format JSON tidak valid. Periksa data yang dikirim.", 400);
  }
}

export class NewsCGController extends DurableObject<Env> {
  private readonly store: NewsCGStorage;
  private readonly live: NewsCGLiveController;
  private readonly getWeatherForecast: (adm4: string) => Promise<any>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.store = new NewsCGStorage(ctx.storage);
    this.live = new NewsCGLiveController(ctx, this.store);
    this.getWeatherForecast = createWeatherService(this.store);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    ctx.blockConcurrencyWhile(async () => {
      this.store.initSchema();
    });
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): void {
    this.live.handleWebSocketMessage(ws, message);
  }

  webSocketClose(ws: WebSocket): void {
    this.live.handleWebSocketDisconnect(ws);
  }

  webSocketError(ws: WebSocket): void {
    this.live.handleWebSocketDisconnect(ws);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();
    const origin = request.headers.get("origin");
    const cors = corsHeaders(origin);

    try {
      const response = await this.route(request, url, path, method);
      if (response.status === 101 || response.webSocket) {
        return response;
      }
      const headers = new Headers(response.headers);
      for (const [k, v] of Object.entries(cors)) {
        if (!headers.has(k)) headers.set(k, v);
      }
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers
      });
    } catch (err: any) {
      if (err instanceof RequestBodyError) {
        return jsonResponse({ error: err.message }, err.status, cors);
      }
      if (err instanceof LogoUploadError) {
        return jsonResponse({ error: err.message }, err.status, cors);
      }
      if (err?.code === "IDEMPOTENCY_KEY_CONFLICT" && err?.status === 409) {
        return jsonResponse({ error: err.message }, 409, cors);
      }
      if (path === "/api/live/ticker" && [404, 409].includes(err?.status)) {
        return jsonResponse({ error: err.message }, err.status, cors);
      }
      if (err?.status >= 400 && err?.status < 500) {
        return jsonResponse({ error: err.message || "Permintaan tidak valid atau tidak dapat dibaca." }, err.status, cors);
      }
      console.error("Kesalahan server NewsCG (Worker DO)", err);
      return jsonResponse({ error: "Terjadi kesalahan server. Periksa log NewsCG atau coba kembali." }, 500, cors);
    }
  }

  private async route(request: Request, url: URL, path: string, method: string): Promise<Response> {
    const sessionId = url.searchParams.get("session")?.trim() || request.headers.get("X-NewsCG-Session")?.trim() || "default";

    // Sessions summary (1 rundown = 1 isolated broadcast session)
    if (method === "GET" && path === "/api/sessions") {
      return jsonResponse(this.live.getSessionsSummary());
    }

    // Serve uploaded logos from SQLite
    if (method === "GET" && path.startsWith("/uploads/")) {
      const filename = decodeURIComponent(path.slice("/uploads/".length));
      if (!filename || filename.includes("/") || filename.includes("..")) {
        return jsonResponse({ error: "Berkas tidak ditemukan" }, 404);
      }
      const logo = this.store.getUploadedLogo(filename);
      if (!logo) return jsonResponse({ error: "Logo tidak ditemukan" }, 404);
      return new Response(logo.data, {
        status: 200,
        headers: {
          "Content-Type": logo.mimeType,
          "Cache-Control": "public, max-age=31536000, immutable"
        }
      });
    }

    // Logo upload
    if (method === "POST" && path === "/api/uploads/logo") {
      const contentType = request.headers.get("Content-Type")?.toLowerCase().split(";")[0]?.trim();
      const parsedMime = broadcastLogoMimeTypeSchema.safeParse(contentType);
      if (!parsedMime.success) {
        return jsonResponse({ error: "Format logo tidak didukung. Pilih PNG, JPEG, WebP, atau SVG." }, 415);
      }
      const contentLength = request.headers.get("content-length");
      if (contentLength && Number(contentLength) > broadcastLogoUploadSpec.maxBytes) {
        return jsonResponse({ error: "Ukuran logo melebihi batas 2 MB." }, 413);
      }
      const buffer = await request.arrayBuffer();
      if (buffer.byteLength === 0) {
        return jsonResponse({ error: "File gambar logo tidak valid atau kosong" }, 400);
      }
      const image = validateLogoImageBytes(new Uint8Array(buffer), parsedMime.data);
      const filename = `logo-${crypto.randomUUID()}.${image.extension}`;
      this.store.saveUploadedLogo({
        filename,
        mimeType: parsedMime.data,
        data: buffer,
        width: image.width,
        height: image.height
      });
      return jsonResponse({ url: `/uploads/${filename}`, width: image.width, height: image.height });
    }

    // Weather
    if (method === "GET" && path === "/api/weather") {
      const parsed = weatherLocationSchema.shape.adm4.safeParse(url.searchParams.get("adm4") ?? undefined);
      if (!parsed.success) {
        return jsonResponse({ error: "Pilih kode wilayah cuaca yang valid, misalnya 31.71.03.1001." }, 400);
      }
      try {
        return jsonResponse(await this.getWeatherForecast(parsed.data));
      } catch (error) {
        return jsonResponse({ error: error instanceof Error ? error.message : "Prakiraan cuaca belum tersedia" }, 503);
      }
    }

    // Rundowns
    if (method === "GET" && path === "/api/rundowns") {
      return jsonResponse(this.store.getRundowns());
    }
    if (method === "POST" && path === "/api/rundowns") {
      const body = await readJsonBody(request);
      const parsed = rundownInputSchema.safeParse(body);
      if (!parsed.success) return jsonResponse({ error: "Data rundown tidak valid", details: parsed.error.issues }, 400);
      return jsonResponse(this.store.createRundown(parsed.data, { regenerateIds: true }), 201);
    }
    if (method === "POST" && path === "/api/rundowns/import") {
      const body = await readJsonBody(request);
      const parsed = rundownImportInputSchema.safeParse(body);
      if (!parsed.success) return jsonResponse({ error: "Berkas impor tidak valid", details: parsed.error.issues }, 400);
      const rundown = "rundown" in parsed.data ? parsed.data.rundown : parsed.data;
      return jsonResponse(this.store.createRundown(rundown, { regenerateIds: true }), 201);
    }

    let match: RegExpMatchArray | null;
    if ((match = path.match(/^\/api\/rundowns\/([^/]+)$/))) {
      const id = decodeURIComponent(match[1]!);
      if (method === "GET") {
        const r = this.store.getRundown(id);
        return r ? jsonResponse(r) : jsonResponse({ error: "Rundown tidak ditemukan" }, 404);
      }
      if (method === "PATCH") {
        const body = await readJsonBody(request);
        const parsed = rundownPatchSchema.safeParse(body);
        if (!parsed.success) return jsonResponse({ error: "Data pembaruan rundown tidak valid", details: parsed.error.issues }, 400);
        const current = this.store.getRundown(id);
        if (!current) return jsonResponse({ error: "Rundown tidak ditemukan" }, 404);
        const broadcast = rundownBroadcastSchema.safeParse({ ...current, ...parsed.data });
        if (!broadcast.success) return jsonResponse({ error: "Jadwal atau sumber ticker tidak sesuai rundown", details: broadcast.error.issues }, 400);
        return jsonResponse(this.store.updateRundown(id, parsed.data));
      }
      if (method === "DELETE") {
        const tickerMaster = this.store.getMasterOverlay(id);
        if (tickerMaster.tickerRundownId === id && tickerMaster.tickerText.trim() && this.live.getLiveState(id).onAirGraphicId) {
          return jsonResponse(
            {
              error:
                "Rundown masih menjadi sumber ticker ON AIR/Program. Terapkan ticker rundown lain atau CLEAR ALL dengan instruksi operator sebelum menghapus."
            },
            409
          );
        }
        const r = this.store.getRundown(id);
        if (!r) return jsonResponse({ error: "Rundown tidak ditemukan" }, 404);
        if (r.items.some((i) => i.graphics.some((g) => this.store.isGraphicOnAirInAnySession(g.id)))) {
          return jsonResponse({ error: "Grafis dalam rundown ini sedang ON AIR. CLEAR siaran terlebih dahulu." }, 409);
        }
        return new Response(null, { status: this.store.deleteRundown(id) ? 204 : 404 });
      }
    }

    if (method === "PUT" && (match = path.match(/^\/api\/rundowns\/([^/]+)\/story$/))) {
      const id = decodeURIComponent(match[1]!);
      const body = await readJsonBody(request);
      const parsed = storySaveInputSchema.safeParse(body);
      if (!parsed.success) return jsonResponse({ error: "Periksa judul, durasi, dan isi CG.", details: parsed.error.issues }, 400);
      const rundown = this.store.getRundown(id);
      if (!rundown) return jsonResponse({ error: "Rundown tidak ditemukan" }, 404);
      if (parsed.data.itemId && !rundown.items.some((item) => item.id === parsed.data.itemId)) {
        return jsonResponse({ error: "Berita tidak ditemukan" }, 404);
      }
      try {
        return jsonResponse(this.store.saveStory(id, parsed.data.itemId ?? null, parsed.data));
      } catch (error) {
        if (
          error instanceof Error &&
          ["ID grafis tidak valid", "CG sedang tayang", "Tipe CG yang sedang ON AIR"].some((m) => error.message.startsWith(m))
        ) {
          return jsonResponse({ error: error.message }, 409);
        }
        throw error;
      }
    }

    if (method === "POST" && (match = path.match(/^\/api\/rundowns\/([^/]+)\/reorder$/))) {
      const id = decodeURIComponent(match[1]!);
      const body = await readJsonBody(request);
      const parsed = rundownReorderInputSchema.safeParse(body);
      if (!parsed.success) {
        return jsonResponse({ error: "itemIds harus memuat ID berita unik dalam urutan yang diinginkan", details: parsed.error.issues }, 400);
      }
      const rundown = this.store.getRundown(id);
      if (!rundown) return jsonResponse({ error: "Rundown tidak ditemukan" }, 404);
      const ids = new Set(rundown.items.map((item) => item.id));
      if (parsed.data.itemIds.length !== ids.size || parsed.data.itemIds.some((itemId) => !ids.has(itemId))) {
        return jsonResponse({ error: "Sertakan seluruh ID berita dari rundown ini tepat satu kali." }, 400);
      }
      return jsonResponse(this.store.reorderRundownItems(id, parsed.data.itemIds));
    }

    if (method === "POST" && (match = path.match(/^\/api\/rundowns\/([^/]+)\/items$/))) {
      const id = decodeURIComponent(match[1]!);
      const r = this.store.getRundown(id);
      if (!r) return jsonResponse({ error: "Rundown tidak ditemukan" }, 404);
      const body = await readJsonBody(request);
      const parsed = rundownItemInputSchema.safeParse(body);
      if (!parsed.success) return jsonResponse({ error: "Data berita tidak valid", details: parsed.error.issues }, 400);
      return jsonResponse(this.store.createItem(id, parsed.data), 201);
    }

    if (method === "GET" && (match = path.match(/^\/api\/rundowns\/([^/]+)\/export$/))) {
      const id = decodeURIComponent(match[1]!);
      const r = this.store.getRundown(id);
      if (!r) return jsonResponse({ error: "Rundown tidak ditemukan" }, 404);
      return jsonResponse(
        { schemaVersion: 1, exportedAt: new Date().toISOString(), rundown: r },
        200,
        { "Content-Disposition": `attachment; filename="${r.id}.json"` }
      );
    }

    // Items
    if ((match = path.match(/^\/api\/items\/([^/]+)$/))) {
      const id = decodeURIComponent(match[1]!);
      if (method === "GET") {
        const item = this.store.getItem(id);
        return item ? jsonResponse(item) : jsonResponse({ error: "Berita tidak ditemukan" }, 404);
      }
      if (method === "PATCH") {
        const body = await readJsonBody(request);
        const parsed = rundownItemPatchSchema.safeParse(body);
        if (!parsed.success) return jsonResponse({ error: "Data pembaruan berita tidak valid", details: parsed.error.issues }, 400);
        const r = this.store.updateItem(id, parsed.data);
        return r ? jsonResponse(r) : jsonResponse({ error: "Berita tidak ditemukan" }, 404);
      }
      if (method === "DELETE") {
        const item = this.store.getItem(id);
        if (!item) return jsonResponse({ error: "Berita tidak ditemukan" }, 404);
        if (item.graphics.some((g) => this.store.isGraphicOnAirInAnySession(g.id))) {
          return jsonResponse({ error: "Berita terkait ON AIR. CLEAR terlebih dahulu." }, 409);
        }
        this.store.deleteItem(id);
        return new Response(null, { status: 204 });
      }
    }

    if (method === "POST" && (match = path.match(/^\/api\/items\/([^/]+)\/graphics$/))) {
      const id = decodeURIComponent(match[1]!);
      const item = this.store.getItem(id);
      if (!item) return jsonResponse({ error: "Berita tidak ditemukan" }, 404);
      const body = await readJsonBody(request);
      const parsed = graphicInputSchema.safeParse(body);
      if (!parsed.success) return jsonResponse({ error: "Data grafis tidak valid", details: parsed.error.issues }, 400);
      return jsonResponse(this.store.createGraphic(id, parsed.data), 201);
    }

    // Graphics
    if ((match = path.match(/^\/api\/graphics\/([^/]+)$/))) {
      const id = decodeURIComponent(match[1]!);
      if (method === "GET") {
        const graphic = this.store.getGraphic(id);
        return graphic ? jsonResponse(graphic) : jsonResponse({ error: "Grafis tidak ditemukan" }, 404);
      }
      if (method === "PATCH") {
        const current = this.store.getGraphic(id);
        if (!current) return jsonResponse({ error: "Grafis tidak ditemukan" }, 404);
        const body = await readJsonBody(request);
        const parsed = graphicPatchSchema.safeParse(body);
        if (!parsed.success) return jsonResponse({ error: "Data grafis tidak valid", details: parsed.error.issues }, 400);
        if (Object.keys(parsed.data).length === 1 && parsed.data.draftFields && Object.keys(parsed.data.draftFields).length === 0) {
          return jsonResponse({ error: "Isi minimal satu field grafis yang dapat diperbarui." }, 400);
        }
        if (
          this.store.isGraphicOnAirInAnySession(current.id) &&
          parsed.data.templateType &&
          parsed.data.templateType !== current.templateType
        ) {
          return jsonResponse(
            { error: "Tipe CG yang sedang ON AIR tidak dapat diganti. Buat cue baru atau CLEAR dengan instruksi operator terlebih dahulu." },
            409
          );
        }
        const validated = validateGraphicPatch(current, parsed.data);
        if (!validated.success) return jsonResponse({ error: "Validasi field grafis gagal", details: validated.error.issues }, 400);
        return jsonResponse(this.store.updateGraphic(id, { ...parsed.data, draftFields: validated.data }));
      }
      if (method === "DELETE") {
        if (!this.store.getGraphic(id)) return jsonResponse({ error: "Grafis tidak ditemukan" }, 404);
        if (this.store.isGraphicOnAirInAnySession(id)) {
          return jsonResponse({ error: "Grafis sedang ON AIR. CLEAR terlebih dahulu." }, 409);
        }
        this.store.deleteGraphic(id);
        return new Response(null, { status: 204 });
      }
    }

    // Settings
    if (path === "/api/settings") {
      if (method === "GET") return jsonResponse(this.store.getSettings());
      if (method === "PATCH") {
        const body = await readJsonBody(request);
        const parsed = settingsPatchSchema.safeParse(body);
        if (!parsed.success) return jsonResponse({ error: "Data pengaturan tidak valid", details: parsed.error.issues }, 400);
        return jsonResponse(this.store.saveSettings(parsed.data));
      }
    }
    if (path === "/api/settings/headline-defaults") {
      if (method === "GET") return jsonResponse(this.store.getHeadlineDefaults());
      if (method === "PATCH") {
        const body = await readJsonBody(request);
        const parsed = headlineDefaultsPatchSchema.safeParse(body);
        if (!parsed.success) {
          return jsonResponse({ error: "Data default headline tidak valid. Sertakan minimal satu field.", details: parsed.error.issues }, 400);
        }
        return jsonResponse(this.store.saveHeadlineDefaults(parsed.data));
      }
    }
    if (path === "/api/settings/news-anchor-defaults") {
      if (method === "GET") return jsonResponse(this.store.getNewsAnchorDefaults());
      if (method === "PATCH") {
        const body = await readJsonBody(request);
        const parsed = newsAnchorDefaultsPatchSchema.safeParse(body);
        if (!parsed.success) return jsonResponse({ error: "Default news anchor tidak valid.", details: parsed.error.issues }, 400);
        return jsonResponse(this.store.saveNewsAnchorDefaults(parsed.data));
      }
    }
    if (path === "/api/settings/reporter-defaults") {
      if (method === "GET") return jsonResponse(this.store.getReporterDefaults());
      if (method === "PATCH") {
        const body = await readJsonBody(request);
        const parsed = reporterDefaultsPatchSchema.safeParse(body);
        if (!parsed.success) return jsonResponse({ error: "Default reporter lapangan tidak valid.", details: parsed.error.issues }, 400);
        return jsonResponse(this.store.saveReporterDefaults(parsed.data));
      }
    }

    // Live endpoints (isolated per sessionId)
    if (method === "GET" && path === "/api/live/state") {
      return jsonResponse(this.live.getLiveState(sessionId));
    }
    if (path === "/api/live/master") {
      if (method === "GET") return jsonResponse(this.store.getMasterOverlay(sessionId));
      if (method === "PATCH") {
        const body = await readJsonBody(request);
        const current = this.store.getMasterOverlay(sessionId);
        const hasGlobalTicker = usesGlobalTickerTemplate(body?.broadcastTemplate ?? current.broadcastTemplate);
        const schema = hasGlobalTicker ? bccMasterOverlayPatchSchema : masterOverlayPatchSchema;
        const parsed = schema.safeParse(body);
        if (!parsed.success) {
          const error = hasGlobalTicker
            ? "Pengaturan master template tidak valid."
            : "Pengaturan master tidak valid. Teks dan kecepatan ticker diatur melalui rundown.";
          return jsonResponse({ error, details: parsed.error.issues }, 400);
        }
        return jsonResponse(await this.live.updateMasterState(parsed.data, sessionId));
      }
    }
    if (method === "GET" && path === "/api/live/ws") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return jsonResponse({ error: "Koneksi WebSocket diperlukan (Upgrade: websocket)." }, 426);
      }
      const roleParam = url.searchParams.get("role");
      if (roleParam !== null && roleParam !== "monitor" && roleParam !== "output") {
        return jsonResponse({ error: "Parameter role harus monitor atau output." }, 400);
      }
      const role = roleParam === "monitor" ? "monitor" : "output";
      return this.live.handleWebSocketUpgrade(request, role, sessionId);
    }
    if (method === "GET" && path === "/api/live/stream") {
      const roleParam = url.searchParams.get("role");
      if (roleParam !== null && roleParam !== "monitor" && roleParam !== "output") {
        return jsonResponse({ error: "Parameter role harus monitor atau output." }, 400);
      }
      const role = roleParam === "monitor" ? "monitor" : "output";
      return this.live.createSseResponse(request, role, sessionId);
    }

    // Idempotency-Key header check for POST live routes
    let headerIdempotencyKey: string | undefined;
    if (method === "POST" && IDEMPOTENT_LIVE_PATHS.has(path)) {
      const header = request.headers.get("Idempotency-Key");
      if (header !== null) {
        const parsed = liveClearInputSchema.shape.idempotencyKey.safeParse(header);
        if (!parsed.success) {
          return jsonResponse({ error: "Idempotency-Key harus berupa teks sepanjang 1–200 karakter." }, 400);
        }
        headerIdempotencyKey = parsed.data;
      }
    }

    if (method === "POST" && path === "/api/live/prepare") {
      const body = await readJsonBody(request);
      const parsed = livePrepareInputSchema.safeParse(body);
      if (!parsed.success) return jsonResponse({ error: "graphicId wajib diisi dengan ID CG", details: parsed.error.issues }, 400);
      try {
        return jsonResponse(this.live.prepare(parsed.data.graphicId, sessionId));
      } catch (error) {
        if (error instanceof Error && error.message === "Grafis tidak ditemukan") {
          return jsonResponse({ error: error.message }, 404);
        }
        throw error;
      }
    }
    if (method === "POST" && path === "/api/live/take") {
      const body = await readJsonBody(request);
      const parsed = liveTakeInputSchema.safeParse(body);
      if (!parsed.success) return jsonResponse({ error: "Data TAKE tidak valid", details: parsed.error.issues }, 400);
      const key = headerIdempotencyKey || parsed.data.idempotencyKey || crypto.randomUUID();
      return jsonResponse(
        await this.live.take(parsed.data.graphicId, key, { presentation: parsed.data.presentation, fields: parsed.data.fields, sessionId })
      );
    }
    if (method === "POST" && path === "/api/live/news-anchor") {
      const body = await readJsonBody(request);
      const parsed = liveNewsAnchorInputSchema.safeParse(body);
      if (!parsed.success) return jsonResponse({ error: "Perintah news anchor tidak valid.", details: parsed.error.issues }, 400);
      const key = headerIdempotencyKey || parsed.data.idempotencyKey || crypto.randomUUID();
      return jsonResponse(await this.live.takeNewsAnchor(parsed.data, key, sessionId));
    }
    if (method === "POST" && path === "/api/live/reporter") {
      const body = await readJsonBody(request);
      const parsed = liveReporterInputSchema.safeParse(body);
      if (!parsed.success) return jsonResponse({ error: "Perintah reporter lapangan tidak valid.", details: parsed.error.issues }, 400);
      const key = headerIdempotencyKey || parsed.data.idempotencyKey || crypto.randomUUID();
      return jsonResponse(await this.live.takeFieldReporter(parsed.data, key, sessionId));
    }
    if (method === "POST" && path === "/api/live/variant") {
      const body = await readJsonBody(request);
      const parsed = liveVariantInputSchema.safeParse(body);
      if (!parsed.success) return jsonResponse({ error: "graphicId dan action varian wajib diisi dengan benar", details: parsed.error.issues }, 400);
      const key = headerIdempotencyKey || parsed.data.idempotencyKey || crypto.randomUUID();
      return jsonResponse(await this.live.takeVariantLive(parsed.data.graphicId, parsed.data.action, key, sessionId));
    }
    if (method === "POST" && path === "/api/live/update") {
      const body = await readJsonBody(request);
      const parsed = liveUpdateInputSchema.safeParse(body);
      if (!parsed.success) return jsonResponse({ error: "Data UPDATE tidak valid", details: parsed.error.issues }, 400);
      const key = headerIdempotencyKey || parsed.data.idempotencyKey || crypto.randomUUID();
      return jsonResponse(
        await this.live.updateLive(parsed.data.graphicId, key, { syncComposition: parsed.data.syncComposition, fields: parsed.data.fields, sessionId })
      );
    }
    if (method === "POST" && path === "/api/live/clear") {
      const body = (await readJsonBody(request)) ?? {};
      const parsed = liveClearInputSchema.safeParse(body);
      if (!parsed.success) return jsonResponse({ error: "Data CLEAR tidak valid", details: parsed.error.issues }, 400);
      const key = headerIdempotencyKey || parsed.data.idempotencyKey || crypto.randomUUID();
      return jsonResponse(await this.live.clearLive(key, sessionId));
    }
    if (method === "POST" && path === "/api/live/clear-all") {
      const body = (await readJsonBody(request)) ?? {};
      const parsed = liveClearAllInputSchema.safeParse(body);
      if (!parsed.success) {
        return jsonResponse({ error: "Data CLEAR ALL tidak valid. immediate harus boolean true/false.", details: parsed.error.issues }, 400);
      }
      const key = headerIdempotencyKey || parsed.data.idempotencyKey || crypto.randomUUID();
      return jsonResponse(await this.live.clearAllLive(key, { immediate: parsed.data.immediate, sessionId }));
    }
    if (method === "POST" && path === "/api/live/stage") {
      const body = await readJsonBody(request);
      const parsed = liveStageInputSchema.safeParse(body);
      if (!parsed.success) {
        return jsonResponse({ error: "Preset tidak valid. Isi mode dengan empty, logo, atau full.", details: parsed.error.issues }, 400);
      }
      return jsonResponse(await this.live.setStage(parsed.data.mode, headerIdempotencyKey || crypto.randomUUID(), sessionId));
    }
    if (method === "POST" && path === "/api/live/ticker") {
      const body = await readJsonBody(request);
      const parsed = liveTickerInputSchema.safeParse(body);
      if (!parsed.success) return jsonResponse({ error: "Pilih rundown untuk menerapkan ticker", details: parsed.error.issues }, 400);
      return jsonResponse(await this.live.applyRundownTicker(parsed.data.rundownId, headerIdempotencyKey || crypto.randomUUID(), parsed.data.immediate, sessionId));
    }

    if (method === "GET" && path === "/api/actions") {
      const parsed = actionLogLimitSchema.safeParse(url.searchParams.get("limit") ?? undefined);
      if (!parsed.success) return jsonResponse({ error: "Batas riwayat aksi harus berupa bilangan bulat antara 1 dan 200." }, 400);
      return jsonResponse(this.store.getActions(parsed.data));
    }

    return jsonResponse({ error: "Endpoint API tidak ditemukan" }, 404);
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();
    const cors = corsHeaders(request.headers.get("origin"));

    if (method === "OPTIONS" && (path.startsWith("/api/") || path.startsWith("/uploads/"))) {
      return new Response(null, { status: 204, headers: cors });
    }

    // Stateless endpoints served directly from edge Worker without waking Durable Object
    if (method === "GET") {
      if (path === "/api/health") {
        return jsonResponse({ ok: true, service: "NewsCG", runtime: "cloudflare-workers", time: new Date().toISOString() }, 200, cors);
      }
      if (path === "/api/weather") {
        const parsed = weatherLocationSchema.shape.adm4.safeParse(url.searchParams.get("adm4") ?? undefined);
        if (!parsed.success) {
          return jsonResponse({ error: "Pilih kode wilayah cuaca yang valid, misalnya 31.71.03.1001." }, 400, cors);
        }
        const cacheKey = new Request(new URL(`/api/weather?adm4=${encodeURIComponent(parsed.data)}`, url.origin).toString());
        const cache = await caches.open("newscg-edge-v1");
        const cached = await cache.match(cacheKey);
        if (cached) {
          const headers = new Headers(cached.headers);
          for (const [k, v] of Object.entries(cors)) headers.set(k, v);
          return new Response(cached.body, { status: cached.status, headers });
        }
        try {
          const forecast = await edgeWeatherService(parsed.data);
          const response = jsonResponse(forecast, 200, {
            ...cors,
            "Cache-Control": "public, max-age=600, s-maxage=600"
          });
          ctx.waitUntil(cache.put(cacheKey, response.clone()));
          return response;
        } catch (error) {
          return jsonResponse({ error: error instanceof Error ? error.message : "Prakiraan cuaca belum tersedia" }, 503, cors);
        }
      }
      if (path.startsWith("/uploads/")) {
        const cacheKey = new Request(url.toString());
        const cache = await caches.open("newscg-edge-v1");
        const cached = await cache.match(cacheKey);
        if (cached) {
          const headers = new Headers(cached.headers);
          for (const [k, v] of Object.entries(cors)) headers.set(k, v);
          return new Response(cached.body, { status: cached.status, headers });
        }
        const stub = env.NEWSCG_DO.getByName("default");
        const response = await stub.fetch(request);
        if (response.ok) {
          ctx.waitUntil(cache.put(cacheKey, response.clone()));
        }
        return response;
      }
      if (path === "/api/agent") {
        return jsonResponse(agentApiDiscovery, 200, cors);
      }
      if (path === "/api/agent/openapi.json") {
        return jsonResponse(agentOpenApi, 200, cors);
      }
      if (path === "/api/agent/guide.md") {
        return markdownResponse(aiAgentApiMd);
      }
      if (path === "/api/agent/rundown-guide.md") {
        return markdownResponse(aiRundownGuideMd);
      }
      if (path === "/api/agent/cg-guide.md") {
        return markdownResponse(cgGuideMd);
      }
      if (["/api/agent/AGENTS.md", "/api/agent/agents.md", "/api/AGENTS.md", "/api/agents.md", "/AGENTS.md"].includes(path)) {
        return markdownResponse(agentsMd);
      }
    }

    // Stateful API & uploaded logo routes handled by singleton SQLite-backed Durable Object
    if (path.startsWith("/api/") || path.startsWith("/uploads/")) {
      const stub = env.NEWSCG_DO.getByName("default");
      return stub.fetch(request);
    }

    // Serve static frontend assets directly from the same Worker (zero Pages proxy hop)
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    // Unmatched non-API routes on the backend Worker
    return jsonResponse({ error: "Not Found", service: "NewsCG Worker Backend" }, 404, cors);
  }
};
