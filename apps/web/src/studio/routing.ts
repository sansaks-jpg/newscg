export type StudioTab = "kontrol" | "rundown" | "settings";
export type SettingsSection = "template" | "defaults" | "output" | "hotkeys";

export type StudioRoute =
  | { kind: "lobby" }
  | {
      kind: "session";
      sessionId: string;
      tab: StudioTab;
      section?: SettingsSection;
      storyId?: string | null;
    };

const VALID_TABS = new Set<StudioTab>(["kontrol", "rundown", "settings"]);
const VALID_SECTIONS = new Set<SettingsSection>(["template", "defaults", "output", "hotkeys"]);

function parseTab(raw: string | null | undefined): StudioTab {
  if (raw && VALID_TABS.has(raw as StudioTab)) return raw as StudioTab;
  return "kontrol";
}

function parseSection(raw: string | null | undefined): SettingsSection | undefined {
  if (raw && VALID_SECTIONS.has(raw as SettingsSection)) return raw as SettingsSection;
  return undefined;
}

/**
 * Parse current browser URL into a deterministic StudioRoute.
 * Supported URLs:
 * - `/` or `/sessions` -> lobby
 * - `/sessions/:id` -> session (tab = kontrol)
 * - `/sessions/:id/:tab` -> session (tab = kontrol | rundown | settings)
 * - Legacy `/?session=:id&tab=:tab` -> session (automatically normalized)
 */
export function parseStudioRoute(
  pathname: string = window.location.pathname,
  search: string = window.location.search
): StudioRoute {
  const params = new URLSearchParams(search);
  const cleanPath = pathname.replace(/\/+$/, "") || "/";
  const segments = cleanPath.split("/").filter(Boolean);

  if (segments[0] === "sessions" && segments[1]) {
    const sessionId = decodeURIComponent(segments[1]);
    const tab = parseTab(segments[2]);
    const section = tab === "settings" ? parseSection(params.get("section")) : undefined;
    const storyId = params.get("story")?.trim() || null;
    return { kind: "session", sessionId, tab, section, storyId };
  }

  const querySession = params.get("session")?.trim();
  if (querySession) {
    const tab = parseTab(params.get("tab"));
    const section = tab === "settings" ? parseSection(params.get("section")) : undefined;
    const storyId = params.get("story")?.trim() || null;
    return { kind: "session", sessionId: querySession, tab, section, storyId };
  }

  return { kind: "lobby" };
}

/**
 * Serialize a StudioRoute into a clean browser path + query string.
 */
export function buildStudioPath(route: StudioRoute): string {
  if (route.kind === "lobby") return "/";
  const base = `/sessions/${encodeURIComponent(route.sessionId)}/${route.tab}`;
  const params = new URLSearchParams();
  if (route.tab === "settings" && route.section && route.section !== "template") {
    params.set("section", route.section);
  }
  if (route.storyId && (route.tab === "kontrol" || route.tab === "rundown")) {
    params.set("story", route.storyId);
  }
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

/**
 * Push or replace browser URL without triggering a page reload.
 */
export function syncStudioUrl(route: StudioRoute, mode: "push" | "replace" = "push"): void {
  const nextPath = buildStudioPath(route);
  const currentPath = `${window.location.pathname}${window.location.search}`;
  if (nextPath === currentPath) return;
  try {
    if (mode === "replace") {
      window.history.replaceState(null, "", nextPath);
    } else {
      window.history.pushState(null, "", nextPath);
    }
  } catch {
    // History API may be restricted in some sandboxed environments
  }
}

/**
 * Resolve session ID for `/output` (supports both `/output?session=ID` and `/output/ID`).
 */
export function parseOutputSessionId(
  pathname: string = window.location.pathname,
  search: string = window.location.search
): string {
  const querySession = new URLSearchParams(search).get("session")?.trim();
  if (querySession) return querySession;
  const cleanPath = pathname.replace(/\/+$/, "");
  const segments = cleanPath.split("/").filter(Boolean);
  if ((segments[0] === "output" || segments[0] === "overlay") && segments[1]) {
    return decodeURIComponent(segments[1]);
  }
  return "default";
}

export function isOutputPath(
  pathname: string = window.location.pathname,
  search: string = window.location.search
): boolean {
  const cleanPath = pathname.replace(/\/+$/, "");
  return (
    cleanPath === "/output" ||
    cleanPath.startsWith("/output/") ||
    cleanPath === "/overlay" ||
    cleanPath.startsWith("/overlay/") ||
    search.includes("overlay=1")
  );
}

export function buildOutputUrl(sessionId?: string | null): string {
  const id = sessionId?.trim();
  const query = id && id !== "default" ? `?session=${encodeURIComponent(id)}` : "";
  return `${window.location.origin}/output${query}`;
}
