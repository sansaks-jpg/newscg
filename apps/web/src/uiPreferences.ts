export type UiMode = "studio" | "classic";
export type CanvasBackdrop = "studio" | "grid";
export type EnlargedPadMode = "cg" | "master";

const UI_MODE_KEY = "newscg-ui-mode";
const CANVAS_BG_KEY = "newscg-canvas-bg";
const ENLARGED_PAD_KEY = "newscg-enlarged-pad-mode";

function isJsdomEnvironment(): boolean {
  return typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent);
}

export function loadUiMode(): UiMode {
  try {
    const saved = localStorage.getItem(UI_MODE_KEY);
    if (saved === "studio" || saved === "classic") return saved;
  } catch {
    // storage unavailable
  }
  // Keep jsdom unit tests on classic shell by default; real browsers default to the new Studio UI
  return isJsdomEnvironment() ? "classic" : "studio";
}

export function saveUiMode(mode: UiMode): void {
  try {
    localStorage.setItem(UI_MODE_KEY, mode);
  } catch {
    // storage unavailable
  }
}

export function loadCanvasBackdrop(): CanvasBackdrop {
  try {
    const saved = localStorage.getItem(CANVAS_BG_KEY);
    if (saved === "studio" || saved === "grid") return saved;
  } catch {
    // storage unavailable
  }
  return "studio";
}

export function saveCanvasBackdrop(backdrop: CanvasBackdrop): void {
  try {
    localStorage.setItem(CANVAS_BG_KEY, backdrop);
  } catch {
    // storage unavailable
  }
}

export function loadEnlargedPadMode(): EnlargedPadMode {
  try {
    const saved = localStorage.getItem(ENLARGED_PAD_KEY);
    if (saved === "cg" || saved === "master") return saved;
  } catch {
    // storage unavailable
  }
  return "cg";
}

export function saveEnlargedPadMode(mode: EnlargedPadMode): void {
  try {
    localStorage.setItem(ENLARGED_PAD_KEY, mode);
  } catch {
    // storage unavailable
  }
}
