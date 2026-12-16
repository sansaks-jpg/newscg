import type {
  AppSettings,
  GraphicItem,
  HeadlineDefaults,
  MasterOverlayState,
  NewsAnchorDefaults,
  ReporterDefaults,
  Rundown,
  RundownItem,
  WeatherForecast
} from "@newscg/shared";
import {
  appSettingsSchema,
  defaultAppSettings,
  defaultHeadlineDefaults,
  defaultMasterOverlayState,
  defaultNewsAnchorDefaults,
  defaultReporterDefaults,
  emptyRundownTicker,
  getRundownTickerSpeed,
  headlineDefaultsPatchSchema,
  headlineDefaultsSchema,
  masterOverlaySchema,
  newsAnchorDefaultsPatchSchema,
  newsAnchorDefaultsSchema,
  normalizeHeadlineTopicFields,
  reporterDefaultsPatchSchema,
  reporterDefaultsSchema,
  rundownBroadcastSchema,
  rundownTickerSchema,
  settingsPatchSchema,
  usesGlobalTickerTemplate
} from "@newscg/shared";
import type { ZodType } from "zod";

const json = <T>(value: string | null | undefined): T | null => (value ? (JSON.parse(value) as T) : null);

export interface UploadedLogoRecord {
  filename: string;
  mimeType: string;
  data: ArrayBuffer;
  width: number;
  height: number;
}

export class NewsCGStorage {
  private readonly sql: SqlStorage;
  private readonly settingsWarnings = new Set<string>();
  private readonly cachedRevisions = new Map<string, number>();
  private actionLogInsertCount = 0;

  constructor(private readonly storage: DurableObjectStorage) {
    this.sql = storage.sql;
  }

  private normalizeSessionId(sessionId?: string | null): string {
    const trimmed = sessionId?.trim();
    return trimmed ? trimmed : "default";
  }

  private masterKey(sessionId?: string | null): string {
    const sid = this.normalizeSessionId(sessionId);
    return sid === "default" ? "master_overlay" : `master_overlay:${sid}`;
  }

  private revisionKey(sessionId?: string | null): string {
    const sid = this.normalizeSessionId(sessionId);
    return sid === "default" ? "overlay_revision" : `overlay_revision:${sid}`;
  }

  initSchema(): void {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS rundowns (
        id TEXT PRIMARY KEY,
        program_name TEXT NOT NULL,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        broadcast_schedule TEXT,
        ticker TEXT,
        news_anchor TEXT,
        reporter TEXT
      );
      CREATE TABLE IF NOT EXISTS rundown_items (
        id TEXT PRIMARY KEY,
        rundown_id TEXT NOT NULL REFERENCES rundowns(id) ON DELETE CASCADE,
        slug TEXT NOT NULL,
        title TEXT NOT NULL,
        format TEXT NOT NULL,
        estimated_duration_seconds INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        cg_required INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE IF NOT EXISTS graphic_items (
        id TEXT PRIMARY KEY,
        item_id TEXT NOT NULL REFERENCES rundown_items(id) ON DELETE CASCADE,
        template_type TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        draft_fields TEXT NOT NULL,
        last_pushed_fields TEXT
      );
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS on_air_state (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        graphic_id TEXT,
        input_guid TEXT,
        overlay_number INTEGER,
        snapshot TEXT,
        status TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS session_on_air_state (
        session_id TEXT PRIMARY KEY,
        graphic_id TEXT,
        input_guid TEXT,
        overlay_number INTEGER,
        snapshot TEXT,
        status TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS action_logs (
        id TEXT PRIMARY KEY,
        action TEXT NOT NULL,
        status TEXT NOT NULL,
        message TEXT NOT NULL,
        graphic_id TEXT,
        request_id TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_action_logs_created_at ON action_logs(created_at DESC);
      CREATE TABLE IF NOT EXISTS uploaded_logos (
        filename TEXT PRIMARY KEY,
        mime_type TEXT NOT NULL,
        data BLOB NOT NULL,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      PRAGMA foreign_keys = ON;
    `);
    this.sql.exec("INSERT OR IGNORE INTO migrations(version, applied_at) VALUES (1, datetime('now'))");
    this.seedIfEmpty();
  }

  private one<T extends Record<string, SqlStorageValue>>(query: string, ...bindings: SqlStorageValue[]): T | undefined {
    return this.sql.exec<T>(query, ...bindings).toArray()[0];
  }

  private all<T extends Record<string, SqlStorageValue>>(query: string, ...bindings: SqlStorageValue[]): T[] {
    return this.sql.exec<T>(query, ...bindings).toArray();
  }

  private run(query: string, ...bindings: SqlStorageValue[]) {
    return this.sql.exec(query, ...bindings);
  }

  private touch(id: string) {
    this.run("UPDATE rundowns SET updated_at = ? WHERE id = ?", new Date().toISOString(), id);
  }

  seedIfEmpty(): void {
    const row = this.one<{ count: number }>("SELECT COUNT(*) AS count FROM rundowns");
    if (row && Number(row.count) > 0) return;
    const rd = this.createRundown({ id: "NEWS-001", programName: "NEWS LIVE", title: "Rundown Siaran", items: [] });
    this.logAction("SYSTEM", "confirmed", `Rundown baru ${rd.id} dibuat (bersih)`);
  }

  getRundowns(): Rundown[] {
    const rundownRows = this.all<any>("SELECT * FROM rundowns ORDER BY updated_at DESC");
    if (rundownRows.length === 0) return [];

    const allItems = this.all<any>("SELECT * FROM rundown_items ORDER BY sort_order, rowid");
    const allGraphics = this.all<any>("SELECT * FROM graphic_items ORDER BY sort_order, rowid");

    const graphicsByItem = new Map<string, GraphicItem[]>();
    for (const g of allGraphics) {
      const list = graphicsByItem.get(g.item_id) ?? [];
      list.push(this.readGraphicRow(g));
      graphicsByItem.set(g.item_id, list);
    }

    const itemsByRundown = new Map<string, RundownItem[]>();
    for (const row of allItems) {
      const item: RundownItem = {
        id: row.id,
        rundownId: row.rundown_id,
        slug: row.slug,
        title: row.title,
        format: row.format,
        cgRequired: Boolean(row.cg_required),
        estimatedDurationSeconds: Number(row.estimated_duration_seconds),
        sortOrder: Number(row.sort_order),
        graphics: graphicsByItem.get(row.id) ?? []
      };
      const list = itemsByRundown.get(row.rundown_id) ?? [];
      list.push(item);
      itemsByRundown.set(row.rundown_id, list);
    }

    const defaultAnchor = this.getNewsAnchorDefaults();
    const defaultReporter = this.getReporterDefaults();

    return rundownRows.map((row) => {
      const rawAnchor = json<NewsAnchorDefaults>(row.news_anchor);
      const rawReporter = json<ReporterDefaults>(row.reporter);
      const newsAnchor = rawAnchor ? newsAnchorDefaultsSchema.parse(rawAnchor) : defaultAnchor;
      const reporter = rawReporter ? reporterDefaultsSchema.parse(rawReporter) : defaultReporter;
      return {
        id: row.id,
        programName: row.program_name,
        title: row.title,
        updatedAt: row.updated_at,
        items: itemsByRundown.get(row.id) ?? [],
        broadcastSchedule: json(row.broadcast_schedule),
        ticker: rundownTickerSchema.parse(json(row.ticker) ?? { ...emptyRundownTicker, sources: [] }),
        newsAnchor,
        reporter
      };
    });
  }

  getRundown(id: string): Rundown | null {
    const row = this.one<any>("SELECT * FROM rundowns WHERE id = ?", id);
    return row ? this.readRundownRow(row) : null;
  }

  private readRundownRow(row: any): Rundown {
    const items = this.all<any>("SELECT * FROM rundown_items WHERE rundown_id = ? ORDER BY sort_order, rowid", row.id).map((i) =>
      this.readItemRow(i)
    );
    const rawAnchor = json<NewsAnchorDefaults>(row.news_anchor);
    const rawReporter = json<ReporterDefaults>(row.reporter);
    const newsAnchor = rawAnchor ? newsAnchorDefaultsSchema.parse(rawAnchor) : this.getNewsAnchorDefaults();
    const reporter = rawReporter ? reporterDefaultsSchema.parse(rawReporter) : this.getReporterDefaults();

    return {
      id: row.id,
      programName: row.program_name,
      title: row.title,
      updatedAt: row.updated_at,
      items,
      broadcastSchedule: json(row.broadcast_schedule),
      ticker: rundownTickerSchema.parse(json(row.ticker) ?? { ...emptyRundownTicker, sources: [] }),
      newsAnchor,
      reporter
    };
  }

  private readItemRow(row: any): RundownItem {
    const graphics = this.all<any>("SELECT * FROM graphic_items WHERE item_id = ? ORDER BY sort_order, rowid", row.id).map((g) =>
      this.readGraphicRow(g)
    );
    return {
      id: row.id,
      rundownId: row.rundown_id,
      slug: row.slug,
      title: row.title,
      format: row.format,
      cgRequired: Boolean(row.cg_required),
      estimatedDurationSeconds: Number(row.estimated_duration_seconds),
      sortOrder: Number(row.sort_order),
      graphics
    };
  }

  getItem(id: string): RundownItem | null {
    const row = this.one<any>("SELECT * FROM rundown_items WHERE id = ?", id);
    return row ? this.readItemRow(row) : null;
  }

  private readGraphicRow(row: any): GraphicItem {
    const draftFields = normalizeHeadlineTopicFields(row.template_type, json<Record<string, string>>(row.draft_fields) || {});
    return {
      id: row.id,
      itemId: row.item_id,
      templateType: row.template_type,
      sortOrder: Number(row.sort_order),
      draftFields,
      lastPushedFields: json(row.last_pushed_fields)
    };
  }

  getGraphic(id: string): GraphicItem | null {
    const row = this.one<any>("SELECT * FROM graphic_items WHERE id = ?", id);
    return row ? this.readGraphicRow(row) : null;
  }

  createRundown(
    input: {
      id?: string;
      programName: string;
      title: string;
      items?: any[];
      broadcastSchedule?: Rundown["broadcastSchedule"];
      ticker?: Rundown["ticker"];
      newsAnchor?: Rundown["newsAnchor"];
      reporter?: Rundown["reporter"];
    },
    options?: { regenerateIds?: boolean }
  ): Rundown {
    return this.storage.transactionSync(() => {
      const broadcast = rundownBroadcastSchema.parse({
        broadcastSchedule: input.broadcastSchedule ?? null,
        ticker: input.ticker ?? emptyRundownTicker
      });
      const id = options?.regenerateIds || !input.id ? `RD-${crypto.randomUUID().slice(0, 8).toUpperCase()}` : input.id;
      const now = new Date().toISOString();
      const newsAnchor = input.newsAnchor ? newsAnchorDefaultsSchema.parse(input.newsAnchor) : this.getNewsAnchorDefaults();
      const reporter = input.reporter ? reporterDefaultsSchema.parse(input.reporter) : this.getReporterDefaults();
      this.run(
        "INSERT INTO rundowns(id, program_name, title, created_at, updated_at, broadcast_schedule, ticker, news_anchor, reporter) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        id,
        input.programName,
        input.title,
        now,
        now,
        JSON.stringify(broadcast.broadcastSchedule),
        JSON.stringify(broadcast.ticker),
        JSON.stringify(newsAnchor),
        JSON.stringify(reporter)
      );
      for (const item of input.items || []) {
        const itemId = options?.regenerateIds || !item.id ? crypto.randomUUID() : item.id;
        this.run(
          "INSERT INTO rundown_items(id,rundown_id,slug,title,format,estimated_duration_seconds,sort_order,cg_required) VALUES (?,?,?,?,?,?,?,?)",
          itemId,
          id,
          item.slug,
          item.title,
          item.format,
          item.estimatedDurationSeconds,
          item.sortOrder,
          Number(item.cgRequired ?? item.format !== "LAINNYA")
        );
        for (const graphic of item.graphics || []) {
          const graphicId = options?.regenerateIds || !graphic.id ? crypto.randomUUID() : graphic.id;
          this.run(
            "INSERT INTO graphic_items(id,item_id,template_type,sort_order,draft_fields,last_pushed_fields) VALUES (?, ?, ?, ?, ?, NULL)",
            graphicId,
            itemId,
            graphic.templateType,
            graphic.sortOrder,
            JSON.stringify(normalizeHeadlineTopicFields(graphic.templateType, graphic.draftFields))
          );
        }
      }
      return this.getRundown(id)!;
    });
  }

  reorderRundownItems(rundownId: string, itemIds: string[]): Rundown | null {
    return this.storage.transactionSync(() => {
      const now = new Date().toISOString();
      for (let i = 0; i < itemIds.length; i++) {
        this.run("UPDATE rundown_items SET sort_order = ? WHERE id = ? AND rundown_id = ?", i, itemIds[i]!, rundownId);
      }
      this.run("UPDATE rundowns SET updated_at = ? WHERE id = ?", now, rundownId);
      return this.getRundown(rundownId);
    });
  }

  updateRundown(id: string, patch: any): Rundown | null {
    const current = this.getRundown(id);
    if (!current) return null;
    const broadcast = rundownBroadcastSchema.parse({
      broadcastSchedule: patch.broadcastSchedule !== undefined ? patch.broadcastSchedule : current.broadcastSchedule ?? null,
      ticker: patch.ticker ?? current.ticker ?? emptyRundownTicker
    });
    const newsAnchor =
      patch.newsAnchor !== undefined
        ? patch.newsAnchor
          ? newsAnchorDefaultsSchema.parse({ ...(current.newsAnchor || this.getNewsAnchorDefaults()), ...patch.newsAnchor })
          : null
        : current.newsAnchor ?? this.getNewsAnchorDefaults();
    const reporter =
      patch.reporter !== undefined
        ? patch.reporter
          ? reporterDefaultsSchema.parse({ ...(current.reporter || this.getReporterDefaults()), ...patch.reporter })
          : null
        : current.reporter ?? this.getReporterDefaults();

    this.run(
      "UPDATE rundowns SET program_name = ?, title = ?, updated_at = ?, broadcast_schedule = ?, ticker = ?, news_anchor = ?, reporter = ? WHERE id = ?",
      patch.programName ?? current.programName,
      patch.title ?? current.title,
      new Date().toISOString(),
      JSON.stringify(broadcast.broadcastSchedule),
      JSON.stringify(broadcast.ticker),
      JSON.stringify(newsAnchor),
      JSON.stringify(reporter),
      id
    );
    return this.getRundown(id);
  }

  deleteRundown(id: string): boolean {
    const cursor = this.run("DELETE FROM rundowns WHERE id = ?", id);
    if (cursor.rowsWritten > 0) {
      this.run("DELETE FROM session_on_air_state WHERE session_id = ?", id);
      this.run("DELETE FROM settings WHERE key IN (?, ?)", this.masterKey(id), this.revisionKey(id));
      this.cachedRevisions.delete(id);
    }
    return cursor.rowsWritten > 0;
  }

  createItem(rundownId: string, input: any): RundownItem | null {
    const id = crypto.randomUUID();
    this.run(
      "INSERT INTO rundown_items(id,rundown_id,slug,title,format,estimated_duration_seconds,sort_order,cg_required) VALUES (?,?,?,?,?,?,?,?)",
      id,
      rundownId,
      input.slug,
      input.title,
      input.format,
      input.estimatedDurationSeconds,
      input.sortOrder,
      Number(input.cgRequired ?? input.format !== "LAINNYA")
    );
    this.touch(rundownId);
    return this.getRundown(rundownId)?.items.find((x) => x.id === id) || null;
  }

  updateItem(id: string, patch: any): RundownItem | null {
    const row = this.one<any>("SELECT * FROM rundown_items WHERE id = ?", id);
    if (!row) return null;
    this.run(
      "UPDATE rundown_items SET slug=?,title=?,format=?,estimated_duration_seconds=?,sort_order=?,cg_required=? WHERE id=?",
      patch.slug ?? row.slug,
      patch.title ?? row.title,
      patch.format ?? row.format,
      patch.estimatedDurationSeconds ?? row.estimated_duration_seconds,
      patch.sortOrder ?? row.sort_order,
      Number(patch.cgRequired ?? Boolean(row.cg_required)),
      id
    );
    this.touch(row.rundown_id);
    return this.readItemRow(this.one<any>("SELECT * FROM rundown_items WHERE id=?", id)!);
  }

  deleteItem(id: string): boolean {
    const row = this.one<{ rundown_id: string }>("SELECT rundown_id FROM rundown_items WHERE id=?", id);
    if (!row) return false;
    const changed = this.run("DELETE FROM rundown_items WHERE id=?", id).rowsWritten > 0;
    this.touch(row.rundown_id);
    return changed;
  }

  createGraphic(itemId: string, input: any): GraphicItem {
    const id = input.id || crypto.randomUUID();
    this.run(
      "INSERT INTO graphic_items(id,item_id,template_type,sort_order,draft_fields,last_pushed_fields) VALUES (?, ?, ?, ?, ?, NULL)",
      id,
      itemId,
      input.templateType,
      input.sortOrder,
      JSON.stringify(normalizeHeadlineTopicFields(input.templateType, input.draftFields))
    );
    return this.getGraphic(id)!;
  }

  updateGraphic(id: string, patch: any): GraphicItem | null {
    const current = this.getGraphic(id);
    if (!current) return null;
    const currentFields = normalizeHeadlineTopicFields(current.templateType, current.draftFields);
    const mergedFields = normalizeHeadlineTopicFields(
      patch.templateType ?? current.templateType,
      patch.draftFields !== undefined ? { ...currentFields, ...patch.draftFields } : currentFields,
      patch.draftFields
    );
    this.run(
      "UPDATE graphic_items SET template_type=?,sort_order=?,draft_fields=? WHERE id=?",
      patch.templateType ?? current.templateType,
      patch.sortOrder ?? current.sortOrder,
      JSON.stringify(mergedFields),
      id
    );
    return this.getGraphic(id);
  }

  deleteGraphic(id: string): boolean {
    return this.run("DELETE FROM graphic_items WHERE id=?", id).rowsWritten > 0;
  }

  saveStory(rundownId: string, itemId: string | null, input: any): RundownItem {
    return this.storage.transactionSync(() => {
      const rundown = this.getRundown(rundownId);
      if (!rundown) throw new Error("Rundown tidak ditemukan");
      const current = itemId ? rundown.items.find((i) => i.id === itemId) : null;
      if (itemId && !current) throw new Error("Berita tidak ditemukan");
      const ids = input.graphics.filter((g: any) => g.id).map((g: any) => g.id);
      if (new Set(ids).size !== ids.length || ids.some((id: string) => !current?.graphics.some((g) => g.id === id))) {
        throw new Error("ID grafis tidak valid untuk berita ini");
      }
      const onAirId = this.getOnAir()?.graphicId;
      if (current?.graphics.some((g) => g.id === onAirId && !ids.includes(g.id))) {
        throw new Error("CG sedang tayang. Sembunyikan sebelum menghapus.");
      }
      const programGraphic = current?.graphics.find((g) => g.id === onAirId);
      if (programGraphic && input.graphics.some((g: any) => g.id === programGraphic.id && g.templateType !== programGraphic.templateType)) {
        throw new Error("Tipe CG yang sedang ON AIR tidak dapat diganti. Buat cue baru atau CLEAR dengan instruksi operator terlebih dahulu.");
      }
      const item = current ? this.updateItem(current.id, input)! : this.createItem(rundownId, input)!;
      for (const g of current?.graphics || []) {
        if (!ids.includes(g.id)) this.deleteGraphic(g.id);
      }
      for (const g of input.graphics) {
        g.id ? this.updateGraphic(g.id, g) : this.createGraphic(item.id, g);
      }
      return this.getRundown(rundownId)!.items.find((i) => i.id === item.id)!;
    });
  }

  markGraphicPushed(id: string, fields: Record<string, string>): void {
    this.run("UPDATE graphic_items SET last_pushed_fields=? WHERE id=?", JSON.stringify(fields), id);
  }

  private warnStoredSettings(key: string, problem: string) {
    const warningKey = `${key}:${problem}`;
    if (this.settingsWarnings.has(warningKey)) return;
    this.settingsWarnings.add(warningKey);
    console.warn(`Pengaturan tersimpan '${key}' tidak valid (${problem}). Nilai aman digunakan; data asli tetap disimpan.`);
  }

  private readStoredSettingsObject(key: string): Record<string, unknown> {
    const row = this.one<{ value: string }>("SELECT value FROM settings WHERE key = ?", key);
    if (!row) return {};
    try {
      const value: unknown = JSON.parse(row.value);
      if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
      this.warnStoredSettings(key, "isi harus berupa objek");
    } catch {
      this.warnStoredSettings(key, "JSON rusak");
    }
    return {};
  }

  private readValidatedSettingsFields(key: string, shape: Record<string, ZodType>) {
    const stored = this.readStoredSettingsObject(key);
    return Object.fromEntries(
      Object.entries(shape).flatMap(([field, schema]) => {
        if (!Object.hasOwn(stored, field)) return [];
        const parsed = schema.safeParse(stored[field]);
        if (!parsed.success) {
          this.warnStoredSettings(key, `field ${field}`);
          return [];
        }
        return [[field, parsed.data]];
      })
    );
  }

  private writeSettingsObject(key: string, patch: Record<string, unknown>) {
    const row = this.one<{ value: string }>("SELECT value FROM settings WHERE key = ?", key);
    let stored: Record<string, unknown> = {};
    if (row) {
      try {
        const value: unknown = JSON.parse(row.value);
        if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Bukan objek");
        stored = value as Record<string, unknown>;
      } catch {
        const backupKey = `recovery:${key}:${crypto.randomUUID()}`;
        this.run(
          "INSERT INTO settings(key,value) VALUES(?,?)",
          backupKey,
          JSON.stringify({ sourceKey: key, rawValue: row.value, createdAt: new Date().toISOString() })
        );
      }
    }
    this.run(
      "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      key,
      JSON.stringify({ ...stored, ...patch })
    );
  }

  getSettings(): AppSettings {
    const row = this.one<{ value: string }>("SELECT value FROM settings WHERE key = 'outputMode'");
    if (!row) return { ...defaultAppSettings };
    try {
      const parsed = appSettingsSchema.safeParse({ outputMode: JSON.parse(row.value) });
      if (parsed.success) return parsed.data;
      this.warnStoredSettings("outputMode", "nilai tidak didukung");
    } catch {
      this.warnStoredSettings("outputMode", "JSON rusak");
    }
    return { ...defaultAppSettings };
  }

  saveSettings(patch: unknown): AppSettings {
    return this.storage.transactionSync(() => {
      const parsed = settingsPatchSchema.parse(patch);
      for (const [key, value] of Object.entries(parsed)) {
        this.run(
          "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
          key,
          JSON.stringify(value)
        );
      }
      return this.getSettings();
    });
  }

  logAction(action: string, status: string, message: string, graphicId?: string | null, requestId?: string): void {
    this.run(
      "INSERT INTO action_logs VALUES(?,?,?,?,?,?,?)",
      crypto.randomUUID(),
      action,
      status,
      message,
      graphicId || null,
      requestId || null,
      new Date().toISOString()
    );
    this.actionLogInsertCount++;
    if (this.actionLogInsertCount >= 25) {
      this.actionLogInsertCount = 0;
      this.run(
        "DELETE FROM action_logs WHERE id NOT IN (SELECT id FROM action_logs ORDER BY created_at DESC LIMIT 500)"
      );
    }
  }

  getOverlayRevision(sessionId?: string | null): number {
    const sid = this.normalizeSessionId(sessionId);
    const cached = this.cachedRevisions.get(sid);
    if (cached !== undefined) return cached;
    const row = this.one<{ value: string }>("SELECT value FROM settings WHERE key = ?", this.revisionKey(sid));
    const parsed = row ? Number(row.value) : 1;
    const rev = Number.isFinite(parsed) && parsed >= 1 ? Math.trunc(parsed) : 1;
    this.cachedRevisions.set(sid, rev);
    return rev;
  }

  nextOverlayRevision(sessionId?: string | null): number {
    const sid = this.normalizeSessionId(sessionId);
    const next = this.getOverlayRevision(sid) + 1;
    this.cachedRevisions.set(sid, next);
    this.run(
      "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      this.revisionKey(sid),
      String(next)
    );
    return next;
  }

  getActions(limit = 50) {
    const safeLimit = Math.trunc(Math.max(1, Math.min(Number.isFinite(Number(limit)) ? Number(limit) : 50, 200)));
    return this.all("SELECT * FROM action_logs ORDER BY created_at DESC LIMIT ?", safeLimit);
  }

  saveOnAir(
    graphicId: string | null,
    inputGuid: string | null,
    overlayNumber: number,
    snapshot: Record<string, string> | null,
    status: string,
    sessionId?: string | null
  ): void {
    const sid = this.normalizeSessionId(sessionId);
    const now = new Date().toISOString();
    const snapJson = snapshot ? JSON.stringify(snapshot) : null;
    this.run(
      "INSERT INTO session_on_air_state VALUES(?,?,?,?,?,?,?) ON CONFLICT(session_id) DO UPDATE SET graphic_id=excluded.graphic_id,input_guid=excluded.input_guid,overlay_number=excluded.overlay_number,snapshot=excluded.snapshot,status=excluded.status,updated_at=excluded.updated_at",
      sid,
      graphicId,
      inputGuid,
      overlayNumber,
      snapJson,
      status,
      now
    );
    if (sid === "default") {
      this.run(
        "INSERT INTO on_air_state VALUES(1,?,?,?,?,?,?) ON CONFLICT(singleton) DO UPDATE SET graphic_id=excluded.graphic_id,input_guid=excluded.input_guid,overlay_number=excluded.overlay_number,snapshot=excluded.snapshot,status=excluded.status,updated_at=excluded.updated_at",
        graphicId,
        inputGuid,
        overlayNumber,
        snapJson,
        status,
        now
      );
    }
  }

  getOnAir(sessionId?: string | null) {
    const sid = this.normalizeSessionId(sessionId);
    let row = this.one<any>("SELECT * FROM session_on_air_state WHERE session_id=?", sid);
    if (!row && sid === "default") {
      row = this.one<any>("SELECT * FROM on_air_state WHERE singleton=1");
    }
    return row
      ? {
          graphicId: row.graphic_id as string | null,
          inputGuid: row.input_guid as string | null,
          overlayNumber: Number(row.overlay_number),
          snapshot: json<Record<string, string>>(row.snapshot),
          status: row.status as string,
          updatedAt: row.updated_at as string
        }
      : null;
  }

  isGraphicOnAirInAnySession(graphicId: string): boolean {
    const row = this.one<{ ok: number }>(
      "SELECT 1 AS ok FROM session_on_air_state WHERE graphic_id = ? LIMIT 1",
      graphicId
    );
    if (row) return true;
    const legacy = this.one<{ ok: number }>(
      "SELECT 1 AS ok FROM on_air_state WHERE singleton = 1 AND graphic_id = ? LIMIT 1",
      graphicId
    );
    return Boolean(legacy);
  }

  saveMasterAndClearOnAir(patch: Partial<MasterOverlayState>, sessionId?: string | null): MasterOverlayState {
    return this.storage.transactionSync(() => {
      const master = this.saveMasterOverlay(patch, sessionId);
      this.saveOnAir(null, null, 1, null, "confirmed", sessionId);
      return master;
    });
  }

  getMasterOverlay(sessionId?: string | null): MasterOverlayState {
    const sid = this.normalizeSessionId(sessionId);
    const key = this.masterKey(sid);
    const sessionRow = this.one<{ value: string }>("SELECT value FROM settings WHERE key = ?", key);
    const fields = sessionRow
      ? this.readValidatedSettingsFields(key, masterOverlaySchema.shape)
      : sid !== "default"
        ? this.readValidatedSettingsFields("master_overlay", masterOverlaySchema.shape)
        : {};
    const master = masterOverlaySchema.parse({
      ...defaultMasterOverlayState,
      ...fields
    });
    if (usesGlobalTickerTemplate(master.broadcastTemplate)) {
      return master;
    }
    const tickerOwnerExists = master.tickerRundownId && this.one("SELECT 1 AS ok FROM rundowns WHERE id=?", master.tickerRundownId);
    return tickerOwnerExists ? master : { ...master, tickerText: "", tickerRundownId: null, tickerForDate: null };
  }

  saveMasterOverlay(patch: Partial<MasterOverlayState>, sessionId?: string | null): MasterOverlayState {
    return this.storage.transactionSync(() => {
      const sid = this.normalizeSessionId(sessionId);
      const current = this.getMasterOverlay(sid);
      const textChanged = patch.tickerText !== undefined && patch.tickerText.trim() !== current.tickerText.trim();
      const speedChanged = patch.tickerSpeed !== undefined && patch.tickerSpeed !== current.tickerSpeed;
      const revision =
        patch.tickerRevision !== undefined
          ? patch.tickerRevision
          : textChanged || speedChanged
            ? (current.tickerRevision ?? 0) + 1
            : current.tickerRevision;
      const patchWithRevision = { ...patch, ...(revision !== undefined ? { tickerRevision: revision } : {}) };
      const parsed = masterOverlaySchema.partial().parse(patchWithRevision);
      const updated = masterOverlaySchema.parse({ ...current, ...parsed });
      const key = this.masterKey(sid);
      // Seed full current state on first write to an isolated rundown session so future default changes don't leak in
      const exists = this.one<{ value: string }>("SELECT value FROM settings WHERE key = ?", key);
      this.writeSettingsObject(key, exists ? parsed : updated);
      return updated;
    });
  }

  rundownTickerSnapshot(rundownId: string, immediate = false, sessionId?: string | null): Partial<MasterOverlayState> {
    const rundown = this.getRundown(rundownId);
    if (!rundown) throw Object.assign(new Error("Rundown ticker tidak ditemukan"), { status: 404 });
    const ticker = rundown.ticker ?? emptyRundownTicker;
    rundownBroadcastSchema.parse({ broadcastSchedule: rundown.broadcastSchedule ?? null, ticker });
    const current = this.getMasterOverlay(sessionId);
    const changedRundown = current.tickerRundownId !== rundown.id;
    return {
      tickerText: ticker.text,
      tickerSpeed: getRundownTickerSpeed(ticker),
      tickerRundownId: rundown.id,
      tickerForDate: rundown.broadcastSchedule?.date ?? null,
      tickerRevision: changedRundown || immediate ? (current.tickerRevision ?? 0) + 1 : current.tickerRevision ?? 0
    };
  }

  saveProgramWithTicker(graphic: GraphicItem, fields: Record<string, string>, sessionId?: string | null): MasterOverlayState {
    return this.storage.transactionSync(() => {
      const item = this.getItem(graphic.itemId);
      if (!item) throw new Error("Berita rundown tidak ditemukan");
      this.markGraphicPushed(graphic.id, fields);
      this.saveOnAir(graphic.id, "web-overlay", 1, fields, "confirmed", sessionId);
      const currentMaster = this.getMasterOverlay(sessionId);
      if (usesGlobalTickerTemplate(currentMaster.broadcastTemplate)) {
        return currentMaster;
      }
      return this.saveMasterOverlay(this.rundownTickerSnapshot(item.rundownId, false, sessionId), sessionId);
    });
  }

  getHeadlineDefaults(): HeadlineDefaults {
    return headlineDefaultsSchema.parse({
      ...defaultHeadlineDefaults,
      ...this.readValidatedSettingsFields("headline_defaults", headlineDefaultsSchema.shape)
    });
  }

  saveHeadlineDefaults(patch: Partial<HeadlineDefaults>): HeadlineDefaults {
    return this.storage.transactionSync(() => {
      const parsed = headlineDefaultsPatchSchema.parse(patch);
      const updated = headlineDefaultsSchema.parse({ ...this.getHeadlineDefaults(), ...parsed });
      this.writeSettingsObject("headline_defaults", parsed);
      return updated;
    });
  }

  getNewsAnchorDefaults(): NewsAnchorDefaults {
    return newsAnchorDefaultsSchema.parse({
      ...defaultNewsAnchorDefaults,
      ...this.readValidatedSettingsFields("news_anchor_defaults", newsAnchorDefaultsSchema.shape)
    });
  }

  saveNewsAnchorDefaults(patch: Partial<NewsAnchorDefaults>): NewsAnchorDefaults {
    return this.storage.transactionSync(() => {
      const parsed = newsAnchorDefaultsPatchSchema.parse(patch);
      const updated = newsAnchorDefaultsSchema.parse({ ...this.getNewsAnchorDefaults(), ...parsed });
      this.writeSettingsObject("news_anchor_defaults", parsed);
      return updated;
    });
  }

  getReporterDefaults(): ReporterDefaults {
    return reporterDefaultsSchema.parse({
      ...defaultReporterDefaults,
      ...this.readValidatedSettingsFields("reporter_defaults", reporterDefaultsSchema.shape)
    });
  }

  saveReporterDefaults(patch: Partial<ReporterDefaults>): ReporterDefaults {
    return this.storage.transactionSync(() => {
      const parsed = reporterDefaultsPatchSchema.parse(patch);
      const updated = reporterDefaultsSchema.parse({ ...this.getReporterDefaults(), ...parsed });
      this.writeSettingsObject("reporter_defaults", parsed);
      return updated;
    });
  }

  saveCachedWeather(adm4: string, forecast: WeatherForecast): void {
    try {
      this.run(
        "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        `weather_cache_${adm4}`,
        JSON.stringify(forecast)
      );
    } catch (err) {
      console.warn("Gagal menyimpan cache cuaca ke SQLite:", err);
    }
  }

  getCachedWeather(adm4: string): WeatherForecast | null {
    try {
      const row = this.one<{ value: string }>("SELECT value FROM settings WHERE key = ?", `weather_cache_${adm4}`);
      if (!row) return null;
      return JSON.parse(row.value) as WeatherForecast;
    } catch {
      return null;
    }
  }

  saveUploadedLogo(record: UploadedLogoRecord): void {
    this.run(
      "INSERT INTO uploaded_logos(filename, mime_type, data, width, height, created_at) VALUES(?,?,?,?,?,?)",
      record.filename,
      record.mimeType,
      record.data,
      record.width,
      record.height,
      new Date().toISOString()
    );
  }

  getUploadedLogo(filename: string): UploadedLogoRecord | null {
    const row = this.one<{ filename: string; mime_type: string; data: ArrayBuffer; width: number; height: number }>(
      "SELECT filename, mime_type, data, width, height FROM uploaded_logos WHERE filename = ?",
      filename
    );
    if (!row) return null;
    return {
      filename: row.filename,
      mimeType: row.mime_type,
      data: row.data,
      width: Number(row.width),
      height: Number(row.height)
    };
  }
}
