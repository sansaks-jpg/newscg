import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { AppSettings, GraphicItem, HeadlineDefaults, MasterOverlayState, NewsAnchorDefaults, ReporterDefaults, Rundown, RundownItem, WeatherForecast } from "@newscg/shared";
import { defaultNewsAnchorDefaults, defaultReporterDefaults, newsAnchorDefaultsPatchSchema, newsAnchorDefaultsSchema, reporterDefaultsPatchSchema, reporterDefaultsSchema } from "@newscg/shared";
import { appSettingsSchema, defaultAppSettings, defaultHeadlineDefaults, defaultMasterOverlayState, usesGlobalTickerTemplate, emptyRundownTicker, rundownBroadcastSchema, rundownTickerSchema, getRundownTickerSpeed, headlineDefaultsPatchSchema, headlineDefaultsSchema, masterOverlaySchema, normalizeHeadlineTopicFields, settingsPatchSchema } from "@newscg/shared";
import type { ZodType } from "zod";

const serverRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dbPath = resolve(serverRoot, process.env.DATABASE_PATH || "./data/newscg.db");
mkdirSync(dirname(dbPath), { recursive: true });
export const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS rundowns (
  id TEXT PRIMARY KEY, program_name TEXT NOT NULL, title TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS rundown_items (
  id TEXT PRIMARY KEY, rundown_id TEXT NOT NULL REFERENCES rundowns(id) ON DELETE CASCADE,
  slug TEXT NOT NULL, title TEXT NOT NULL, format TEXT NOT NULL,
  estimated_duration_seconds INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS graphic_items (
  id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES rundown_items(id) ON DELETE CASCADE,
  template_type TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0,
  draft_fields TEXT NOT NULL, last_pushed_fields TEXT
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS on_air_state (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1), graphic_id TEXT, input_guid TEXT,
  overlay_number INTEGER, snapshot TEXT, status TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS action_logs (
  id TEXT PRIMARY KEY, action TEXT NOT NULL, status TEXT NOT NULL, message TEXT NOT NULL,
  graphic_id TEXT, request_id TEXT, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_action_logs_created_at ON action_logs(created_at DESC);
INSERT OR IGNORE INTO migrations(version, applied_at) VALUES (1, datetime('now'));
`);
const itemColumns = db.prepare("PRAGMA table_info(rundown_items)").all() as Array<{ name: string }>;
if (!itemColumns.some((column) => column.name === "cg_required")) {
  db.exec("ALTER TABLE rundown_items ADD COLUMN cg_required INTEGER NOT NULL DEFAULT 1");
  db.exec("UPDATE rundown_items SET cg_required = 0 WHERE format = 'LAINNYA' AND NOT EXISTS (SELECT 1 FROM graphic_items WHERE item_id = rundown_items.id)");
}

db.transaction(() => {
  const graphicColumns = db.prepare("PRAGMA table_info(graphic_items)").all() as Array<{ name: string }>;
  if (graphicColumns.some((column) => column.name === "status")) {
    db.exec("ALTER TABLE graphic_items DROP COLUMN status");
  }
  db.prepare("INSERT OR IGNORE INTO migrations(version, applied_at) VALUES (2, datetime('now'))").run();
})();

const json = <T>(value: string | null): T | null => value ? JSON.parse(value) as T : null;

db.transaction(() => {
  const columns = db.prepare("PRAGMA table_info(rundowns)").all() as Array<{ name: string }>;
  if (!columns.some(column => column.name === "broadcast_schedule")) db.exec("ALTER TABLE rundowns ADD COLUMN broadcast_schedule TEXT");
  if (!columns.some(column => column.name === "ticker")) db.exec("ALTER TABLE rundowns ADD COLUMN ticker TEXT");
  if (!columns.some(column => column.name === "news_anchor")) db.exec("ALTER TABLE rundowns ADD COLUMN news_anchor TEXT");
  if (!columns.some(column => column.name === "reporter")) db.exec("ALTER TABLE rundowns ADD COLUMN reporter TEXT");
  // Legacy shared ticker remains in raw settings for recovery, but is never assigned to a rundown.
  db.prepare("INSERT OR IGNORE INTO migrations(version, applied_at) VALUES (3, datetime('now'))").run();
})();

export function getRundowns(): Rundown[] {
  return (db.prepare("SELECT * FROM rundowns ORDER BY updated_at DESC").all() as any[]).map(readRundownRow);
}
export function getRundown(id: string): Rundown | null {
  const row = db.prepare("SELECT * FROM rundowns WHERE id = ?").get(id) as any;
  return row ? readRundownRow(row) : null;
}
function readRundownRow(row: any): Rundown {
  const items = (db.prepare("SELECT * FROM rundown_items WHERE rundown_id = ? ORDER BY sort_order, rowid").all(row.id) as any[]).map(readItemRow);
  const rawAnchor = json<NewsAnchorDefaults>(row.news_anchor);
  const rawReporter = json<ReporterDefaults>(row.reporter);
  const newsAnchor = rawAnchor ? newsAnchorDefaultsSchema.parse(rawAnchor) : getNewsAnchorDefaults();
  const reporter = rawReporter ? reporterDefaultsSchema.parse(rawReporter) : getReporterDefaults();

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
function readItemRow(row: any): RundownItem {
  const graphics = (db.prepare("SELECT * FROM graphic_items WHERE item_id = ? ORDER BY sort_order, rowid").all(row.id) as any[]).map(readGraphicRow);
  return { id: row.id, rundownId: row.rundown_id, slug: row.slug, title: row.title, format: row.format, cgRequired: Boolean(row.cg_required), estimatedDurationSeconds: row.estimated_duration_seconds, sortOrder: row.sort_order, graphics };
}
export function getItem(id: string): RundownItem | null {
  const row = db.prepare("SELECT * FROM rundown_items WHERE id = ?").get(id) as any;
  return row ? readItemRow(row) : null;
}
function readGraphicRow(row: any): GraphicItem {
  const draftFields = normalizeHeadlineTopicFields(row.template_type, json<Record<string, string>>(row.draft_fields) || {});
  return { id: row.id, itemId: row.item_id, templateType: row.template_type, sortOrder: row.sort_order, draftFields, lastPushedFields: json(row.last_pushed_fields) };
}
export function getGraphic(id: string): GraphicItem | null {
  const row = db.prepare("SELECT * FROM graphic_items WHERE id = ?").get(id) as any;
  return row ? readGraphicRow(row) : null;
}

export const createRundown = db.transaction((input: { id?: string; programName: string; title: string; items?: any[]; broadcastSchedule?: Rundown["broadcastSchedule"]; ticker?: Rundown["ticker"]; newsAnchor?: Rundown["newsAnchor"]; reporter?: Rundown["reporter"] }, options?: { regenerateIds?: boolean }) => {
  const broadcast = rundownBroadcastSchema.parse({ broadcastSchedule: input.broadcastSchedule ?? null, ticker: input.ticker ?? emptyRundownTicker });
  const id = (options?.regenerateIds || !input.id) ? `RD-${randomUUID().slice(0, 8).toUpperCase()}` : input.id;
  const now = new Date().toISOString();
  const newsAnchor = input.newsAnchor ? newsAnchorDefaultsSchema.parse(input.newsAnchor) : getNewsAnchorDefaults();
  const reporter = input.reporter ? reporterDefaultsSchema.parse(input.reporter) : getReporterDefaults();
  db.prepare("INSERT INTO rundowns(id, program_name, title, created_at, updated_at, broadcast_schedule, ticker, news_anchor, reporter) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    id, input.programName, input.title, now, now, JSON.stringify(broadcast.broadcastSchedule), JSON.stringify(broadcast.ticker), JSON.stringify(newsAnchor), JSON.stringify(reporter)
  );
  for (const item of input.items || []) {
    const itemId = (options?.regenerateIds || !item.id) ? randomUUID() : item.id;
    db.prepare("INSERT INTO rundown_items(id,rundown_id,slug,title,format,estimated_duration_seconds,sort_order,cg_required) VALUES (?,?,?,?,?,?,?,?)").run(itemId, id, item.slug, item.title, item.format, item.estimatedDurationSeconds, item.sortOrder, Number(item.cgRequired ?? item.format !== "LAINNYA"));
    for (const graphic of item.graphics || []) {
      const graphicId = (options?.regenerateIds || !graphic.id) ? randomUUID() : graphic.id;
      db.prepare("INSERT INTO graphic_items(id,item_id,template_type,sort_order,draft_fields,last_pushed_fields) VALUES (?, ?, ?, ?, ?, NULL)").run(graphicId, itemId, graphic.templateType, graphic.sortOrder, JSON.stringify(normalizeHeadlineTopicFields(graphic.templateType, graphic.draftFields)));
    }
  }
  return getRundown(id)!;
});

export const reorderRundownItems = db.transaction((rundownId: string, itemIds: string[]) => {
  const now = new Date().toISOString();
  for (let i = 0; i < itemIds.length; i++) {
    db.prepare("UPDATE rundown_items SET sort_order = ? WHERE id = ? AND rundown_id = ?").run(i, itemIds[i], rundownId);
  }
  db.prepare("UPDATE rundowns SET updated_at = ? WHERE id = ?").run(now, rundownId);
  return getRundown(rundownId);
});

export function updateRundown(id: string, patch: any) {
  const current = getRundown(id); if (!current) return null;
  const broadcast = rundownBroadcastSchema.parse({ broadcastSchedule: patch.broadcastSchedule !== undefined ? patch.broadcastSchedule : current.broadcastSchedule ?? null, ticker: patch.ticker ?? current.ticker ?? emptyRundownTicker });
  const newsAnchor = patch.newsAnchor !== undefined
    ? (patch.newsAnchor ? newsAnchorDefaultsSchema.parse({ ...(current.newsAnchor || getNewsAnchorDefaults()), ...patch.newsAnchor }) : null)
    : (current.newsAnchor ?? getNewsAnchorDefaults());
  const reporter = patch.reporter !== undefined
    ? (patch.reporter ? reporterDefaultsSchema.parse({ ...(current.reporter || getReporterDefaults()), ...patch.reporter }) : null)
    : (current.reporter ?? getReporterDefaults());

  db.prepare("UPDATE rundowns SET program_name = ?, title = ?, updated_at = ?, broadcast_schedule = ?, ticker = ?, news_anchor = ?, reporter = ? WHERE id = ?").run(
    patch.programName ?? current.programName,
    patch.title ?? current.title,
    new Date().toISOString(),
    JSON.stringify(broadcast.broadcastSchedule),
    JSON.stringify(broadcast.ticker),
    JSON.stringify(newsAnchor),
    JSON.stringify(reporter),
    id
  );
  return getRundown(id);
}
export function deleteRundown(id: string) { return db.prepare("DELETE FROM rundowns WHERE id = ?").run(id).changes > 0; }
export function createItem(rundownId: string, input: any) {
  const id = randomUUID();
  db.prepare("INSERT INTO rundown_items(id,rundown_id,slug,title,format,estimated_duration_seconds,sort_order,cg_required) VALUES (?,?,?,?,?,?,?,?)").run(id, rundownId, input.slug, input.title, input.format, input.estimatedDurationSeconds, input.sortOrder, Number(input.cgRequired ?? input.format !== "LAINNYA"));
  touch(rundownId); return (getRundown(rundownId)?.items.find(x => x.id === id)) || null;
}
export function updateItem(id: string, patch: any) {
  const row = db.prepare("SELECT * FROM rundown_items WHERE id = ?").get(id) as any; if (!row) return null;
  db.prepare("UPDATE rundown_items SET slug=?,title=?,format=?,estimated_duration_seconds=?,sort_order=?,cg_required=? WHERE id=?").run(patch.slug ?? row.slug, patch.title ?? row.title, patch.format ?? row.format, patch.estimatedDurationSeconds ?? row.estimated_duration_seconds, patch.sortOrder ?? row.sort_order, Number(patch.cgRequired ?? Boolean(row.cg_required)), id);
  touch(row.rundown_id); return readItemRow(db.prepare("SELECT * FROM rundown_items WHERE id=?").get(id));
}
export function deleteItem(id: string) {
  const row = db.prepare("SELECT rundown_id FROM rundown_items WHERE id=?").get(id) as any; if (!row) return false;
  const changed = db.prepare("DELETE FROM rundown_items WHERE id=?").run(id).changes > 0; touch(row.rundown_id); return changed;
}
export function createGraphic(itemId: string, input: any) {
  const id = input.id || randomUUID();
  db.prepare("INSERT INTO graphic_items(id,item_id,template_type,sort_order,draft_fields,last_pushed_fields) VALUES (?, ?, ?, ?, ?, NULL)").run(id, itemId, input.templateType, input.sortOrder, JSON.stringify(normalizeHeadlineTopicFields(input.templateType, input.draftFields)));
  return getGraphic(id)!;
}
export function updateGraphic(id: string, patch: any) {
  const current = getGraphic(id); if (!current) return null;
  const currentFields = normalizeHeadlineTopicFields(current.templateType, current.draftFields);
  const mergedFields = normalizeHeadlineTopicFields(patch.templateType ?? current.templateType,
    patch.draftFields !== undefined ? { ...currentFields, ...patch.draftFields } : currentFields, patch.draftFields);
  db.prepare("UPDATE graphic_items SET template_type=?,sort_order=?,draft_fields=? WHERE id=?").run(patch.templateType ?? current.templateType, patch.sortOrder ?? current.sortOrder, JSON.stringify(mergedFields), id);
  return getGraphic(id);
}
export function deleteGraphic(id: string) { return db.prepare("DELETE FROM graphic_items WHERE id=?").run(id).changes > 0; }
export const saveStory = db.transaction((rundownId: string, itemId: string | null, input: any) => {
  const rundown = getRundown(rundownId);
  if (!rundown) throw new Error("Rundown tidak ditemukan");
  const current = itemId ? rundown.items.find(i => i.id === itemId) : null;
  if (itemId && !current) throw new Error("Berita tidak ditemukan");
  const ids = input.graphics.filter((g: any) => g.id).map((g: any) => g.id);
  if (new Set(ids).size !== ids.length || ids.some((id: string) => !current?.graphics.some(g => g.id === id))) throw new Error("ID grafis tidak valid untuk berita ini");
  const onAirId = getOnAir()?.graphicId;
  if (current?.graphics.some(g => g.id === onAirId && !ids.includes(g.id))) throw new Error("CG sedang tayang. Sembunyikan sebelum menghapus.");
  const programGraphic = current?.graphics.find(g => g.id === onAirId);
  if (programGraphic && input.graphics.some((g: any) => g.id === programGraphic.id && g.templateType !== programGraphic.templateType)) {
    throw new Error("Tipe CG yang sedang ON AIR tidak dapat diganti. Buat cue baru atau CLEAR dengan instruksi operator terlebih dahulu.");
  }
  const item = current ? updateItem(current.id, input)! : createItem(rundownId, input)!;
  for (const g of current?.graphics || []) if (!ids.includes(g.id)) deleteGraphic(g.id);
  for (const g of input.graphics) g.id ? updateGraphic(g.id, g) : createGraphic(item.id, g);
  return getRundown(rundownId)!.items.find(i => i.id === item.id)!;
});
export function markGraphicPushed(id: string, fields: Record<string, string>) { db.prepare("UPDATE graphic_items SET last_pushed_fields=? WHERE id=?").run(JSON.stringify(fields), id); }
function touch(id: string) { db.prepare("UPDATE rundowns SET updated_at=? WHERE id=?").run(new Date().toISOString(), id); }

const settingsWarnings = new Set<string>();
function warnStoredSettings(key: string, problem: string) {
  const warningKey = `${key}:${problem}`;
  if (settingsWarnings.has(warningKey)) return;
  settingsWarnings.add(warningKey);
  console.warn(`Pengaturan tersimpan '${key}' tidak valid (${problem}). Nilai aman digunakan; data asli tetap disimpan.`);
}
function readStoredSettingsObject(key: string): Record<string, unknown> {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  if (!row) return {};
  try {
    const value: unknown = JSON.parse(row.value);
    if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
    warnStoredSettings(key, "isi harus berupa objek");
  } catch {
    warnStoredSettings(key, "JSON rusak");
  }
  return {};
}
function readValidatedSettingsFields(key: string, shape: Record<string, ZodType>) {
  const stored = readStoredSettingsObject(key);
  return Object.fromEntries(Object.entries(shape).flatMap(([field, schema]) => {
    if (!Object.hasOwn(stored, field)) return [];
    const parsed = schema.safeParse(stored[field]);
    if (!parsed.success) {
      warnStoredSettings(key, `field ${field}`);
      return [];
    }
    return [[field, parsed.data]];
  }));
}
function writeSettingsObject(key: string, patch: Record<string, unknown>) {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  let stored: Record<string, unknown> = {};
  if (row) {
    try {
      const value: unknown = JSON.parse(row.value);
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Bukan objek");
      stored = value as Record<string, unknown>;
    } catch {
      const backupKey = `recovery:${key}:${randomUUID()}`;
      db.prepare("INSERT INTO settings(key,value) VALUES(?,?)").run(backupKey, JSON.stringify({ sourceKey: key, rawValue: row.value, createdAt: new Date().toISOString() }));
      console.warn(`Cadangan pengaturan rusak '${key}' disimpan sebelum perubahan diterapkan.`);
    }
  }
  db.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(key, JSON.stringify({ ...stored, ...patch }));
}
function getSettingsInternal() {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'outputMode'").get() as { value: string } | undefined;
  if (!row) return { ...defaultAppSettings };
  try {
    const parsed = appSettingsSchema.safeParse({ outputMode: JSON.parse(row.value) });
    if (parsed.success) return parsed.data;
    warnStoredSettings("outputMode", "nilai tidak didukung");
  } catch {
    warnStoredSettings("outputMode", "JSON rusak");
  }
  return { ...defaultAppSettings };
}
export function getSettings(): AppSettings { return getSettingsInternal(); }
export const saveSettings = db.transaction((patch: unknown) => {
  const parsed = settingsPatchSchema.parse(patch);
  for (const [key, value] of Object.entries(parsed)) {
    db.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(key, JSON.stringify(value));
  }
  return getSettings();
});
export function logAction(action: string, status: string, message: string, graphicId?: string | null, requestId?: string) {
  db.prepare("INSERT INTO action_logs VALUES(?,?,?,?,?,?,?)").run(randomUUID(), action, status, message, graphicId || null, requestId || null, new Date().toISOString());
}
export function getActions(limit = 50) {
  const safeLimit = Math.trunc(Math.max(1, Math.min(Number.isFinite(Number(limit)) ? Number(limit) : 50, 200)));
  return db.prepare("SELECT * FROM action_logs ORDER BY created_at DESC LIMIT ?").all(safeLimit);
}
export function saveOnAir(graphicId: string | null, inputGuid: string | null, overlayNumber: number, snapshot: Record<string,string> | null, status: string) {
  db.prepare("INSERT INTO on_air_state VALUES(1,?,?,?,?,?,?) ON CONFLICT(singleton) DO UPDATE SET graphic_id=excluded.graphic_id,input_guid=excluded.input_guid,overlay_number=excluded.overlay_number,snapshot=excluded.snapshot,status=excluded.status,updated_at=excluded.updated_at").run(graphicId, inputGuid, overlayNumber, snapshot ? JSON.stringify(snapshot) : null, status, new Date().toISOString());
}
export function getOnAir() { const row = db.prepare("SELECT * FROM on_air_state WHERE singleton=1").get() as any; return row ? { graphicId: row.graphic_id, inputGuid: row.input_guid, overlayNumber: row.overlay_number, snapshot: json(row.snapshot), status: row.status, updatedAt: row.updated_at } : null; }

// One broadcast state transition: never commit the master if Program reset fails.
export const saveMasterAndClearOnAir = db.transaction((patch: Partial<MasterOverlayState>): MasterOverlayState => {
  const master = saveMasterOverlay(patch);
  saveOnAir(null, null, 1, null, "confirmed");
  return master;
});

export function getMasterOverlay(): MasterOverlayState {
  const master = masterOverlaySchema.parse({ ...defaultMasterOverlayState, ...readValidatedSettingsFields("master_overlay", masterOverlaySchema.shape) });
  if (usesGlobalTickerTemplate(master.broadcastTemplate)) {
    return master;
  }
  const tickerOwnerExists = master.tickerRundownId && db.prepare("SELECT 1 FROM rundowns WHERE id=?").get(master.tickerRundownId);
  return tickerOwnerExists ? master : { ...master, tickerText: "", tickerRundownId: null, tickerForDate: null };
}

export const saveMasterOverlay = db.transaction((patch: Partial<MasterOverlayState>): MasterOverlayState => {
  const current = getMasterOverlay();
  const textChanged = patch.tickerText !== undefined && patch.tickerText.trim() !== current.tickerText.trim();
  const speedChanged = patch.tickerSpeed !== undefined && patch.tickerSpeed !== current.tickerSpeed;
  const revision = patch.tickerRevision !== undefined
    ? patch.tickerRevision
    : ((textChanged || speedChanged) ? (current.tickerRevision ?? 0) + 1 : current.tickerRevision);
  const patchWithRevision = { ...patch, ...(revision !== undefined ? { tickerRevision: revision } : {}) };
  const parsed = masterOverlaySchema.partial().parse(patchWithRevision);
  const updated = masterOverlaySchema.parse({ ...current, ...parsed });
  writeSettingsObject("master_overlay", parsed);
  return updated;
});

export function rundownTickerSnapshot(rundownId: string, immediate = false): Partial<MasterOverlayState> {
  const rundown = getRundown(rundownId);
  if (!rundown) throw Object.assign(new Error("Rundown ticker tidak ditemukan"), { status: 404 });
  const ticker = rundown.ticker ?? emptyRundownTicker;
  rundownBroadcastSchema.parse({ broadcastSchedule: rundown.broadcastSchedule ?? null, ticker });
  const current = getMasterOverlay();
  const changedRundown = current.tickerRundownId !== rundown.id;
  return { tickerText: ticker.text, tickerSpeed: getRundownTickerSpeed(ticker), tickerRundownId: rundown.id, tickerForDate: rundown.broadcastSchedule?.date ?? null,
    tickerRevision: changedRundown || immediate ? (current.tickerRevision ?? 0) + 1 : current.tickerRevision ?? 0 };
}

export const saveProgramWithTicker = db.transaction((graphic: GraphicItem, fields: Record<string, string>) => {
  const item = getItem(graphic.itemId);
  if (!item) throw new Error("Berita rundown tidak ditemukan");
  markGraphicPushed(graphic.id, fields);
  saveOnAir(graphic.id, "web-overlay", 1, fields, "confirmed");
  const currentMaster = getMasterOverlay();
  if (usesGlobalTickerTemplate(currentMaster.broadcastTemplate)) {
    return currentMaster;
  }
  return saveMasterOverlay(rundownTickerSnapshot(item.rundownId));
});

export function getHeadlineDefaults(): HeadlineDefaults {
  return headlineDefaultsSchema.parse({ ...defaultHeadlineDefaults, ...readValidatedSettingsFields("headline_defaults", headlineDefaultsSchema.shape) });
}

export const saveHeadlineDefaults = db.transaction((patch: Partial<HeadlineDefaults>): HeadlineDefaults => {
  const parsed = headlineDefaultsPatchSchema.parse(patch);
  const updated = headlineDefaultsSchema.parse({ ...getHeadlineDefaults(), ...parsed });
  writeSettingsObject("headline_defaults", parsed);
  return updated;
});

export function getNewsAnchorDefaults(): NewsAnchorDefaults {
  return newsAnchorDefaultsSchema.parse({ ...defaultNewsAnchorDefaults, ...readValidatedSettingsFields("news_anchor_defaults", newsAnchorDefaultsSchema.shape) });
}
export const saveNewsAnchorDefaults = db.transaction((patch: Partial<NewsAnchorDefaults>): NewsAnchorDefaults => {
  const parsed = newsAnchorDefaultsPatchSchema.parse(patch);
  const updated = newsAnchorDefaultsSchema.parse({ ...getNewsAnchorDefaults(), ...parsed });
  writeSettingsObject("news_anchor_defaults", parsed);
  return updated;
});

export function getReporterDefaults(): ReporterDefaults {
  return reporterDefaultsSchema.parse({ ...defaultReporterDefaults, ...readValidatedSettingsFields("reporter_defaults", reporterDefaultsSchema.shape) });
}
export const saveReporterDefaults = db.transaction((patch: Partial<ReporterDefaults>): ReporterDefaults => {
  const parsed = reporterDefaultsPatchSchema.parse(patch);
  const updated = reporterDefaultsSchema.parse({ ...getReporterDefaults(), ...parsed });
  writeSettingsObject("reporter_defaults", parsed);
  return updated;
});

export function seedIfEmpty() {
  if ((db.prepare("SELECT COUNT(*) count FROM rundowns").get() as any).count) return;
  const rd = createRundown({ id: "NEWS-001", programName: "NEWS LIVE", title: "Rundown Siaran", items: [] });
  logAction("SYSTEM", "confirmed", `Rundown baru ${rd.id} dibuat (bersih)`);
}

export function saveCachedWeather(adm4: string, forecast: WeatherForecast): void {
  try {
    db.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
      .run(`weather_cache_${adm4}`, JSON.stringify(forecast));
  } catch (err) {
    console.warn("Gagal menyimpan cache cuaca ke SQLite:", err);
  }
}

export function getCachedWeather(adm4: string): WeatherForecast | null {
  try {
    const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(`weather_cache_${adm4}`) as { value: string } | undefined;
    if (!row) return null;
    return JSON.parse(row.value) as WeatherForecast;
  } catch {
    return null;
  }
}
