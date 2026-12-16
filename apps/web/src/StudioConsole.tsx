import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  Maximize2,
  Minimize2,
  RotateCcw,
  Tv,
  Undo2,
  X
} from "lucide-react";
import type {
  GraphicItem,
  LiveState,
  MasterOverlayState,
  NewsAnchorDefaults,
  ReporterDefaults,
  Rundown,
  TemplateType
} from "@newscg/shared";
import {
  createFieldReporterGraphic,
  createNewsAnchorGraphic,
  defaultNewsAnchorDefaults,
  defaultReporterDefaults,
  fieldReporterGraphicId,
  newsAnchorGraphicId,
  normalizeHeadlineTopicFields
} from "@newscg/shared";
import { BroadcastGraphic } from "./BroadcastGraphic";
import { useOverlayPlayback } from "./useOverlayPlayback";
import { mutate } from "./api";
import type { CanvasBackdrop, EnlargedPadMode } from "./uiPreferences";

type StudioTab = "kontrol" | "rundown" | "settings";

interface StudioConsoleProps {
  rundown: Rundown;
  live: LiveState;
  master: MasterOverlayState;
  canvasBackdrop: CanvasBackdrop;
  enlargedPadMode: EnlargedPadMode;
  onChangeEnlargedPadMode: (mode: EnlargedPadMode) => void;
  onBackToSessions: () => void;
  onUpdateMaster: (patch: Partial<MasterOverlayState>) => Promise<void>;
  onRefresh: () => Promise<void>;
  onLiveChange: (state: LiveState) => void;
  onCopyOutputUrl: (sessionId: string) => Promise<void>;
  onToast: (msg: string) => void;
  initialTab?: StudioTab;
  renderRundownTab: () => React.ReactNode;
  renderSettingsTab: () => React.ReactNode;
}

function formatWibClock(): string {
  return new Date().toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "Asia/Jakarta"
  });
}

function formatElapsed(sinceIso: string | null): string {
  if (!sinceIso) return "00:00";
  const sec = Math.max(0, Math.floor((Date.now() - Date.parse(sinceIso)) / 1000));
  const mm = String(Math.floor(sec / 60)).padStart(2, "0");
  const ss = String(sec % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function isTextInputElement(el: HTMLElement | null): boolean {
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true;
  if (el.tagName === "INPUT") {
    const type = (el as HTMLInputElement).type?.toLowerCase() || "text";
    return !["button", "submit", "reset", "checkbox", "radio"].includes(type);
  }
  return false;
}

interface StudioMonitorProps {
  kind: "preview" | "program";
  type: TemplateType | null;
  fields: Record<string, string> | null;
  master: MasterOverlayState;
  canvasBackdrop: CanvasBackdrop;
  isExiting?: boolean;
  exitAll?: boolean;
  blackout?: boolean;
  contentKey?: string | number;
  statusText: string;
  isLiveActive?: boolean;
}

function StudioMonitor({
  kind,
  type,
  fields,
  master,
  canvasBackdrop,
  isExiting = false,
  exitAll = false,
  blackout = false,
  contentKey,
  statusText,
  isLiveActive = false
}: StudioMonitorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.3);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setScale(w / 1920);
    };
    update();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  const isPreview = kind === "preview";
  const borderColor = isPreview
    ? "border-[#16A34A]"
    : isLiveActive
      ? "border-[#DC2626]"
      : "border-[#323846]";
  const headerBg = isPreview
    ? "bg-[#14532D] text-[#DCFCE7]"
    : isLiveActive
      ? "bg-[#991B1B] text-white"
      : "bg-[#1F232B] text-[#CBD5E1]";

  return (
    <section
      aria-label={isPreview ? "Monitor Preview" : "Monitor Program"}
      className={`flex flex-col rounded overflow-hidden border-2 bg-[#0B0D11] ${borderColor}`}
    >
      <div className={`h-6 px-2.5 flex items-center justify-between gap-2 shrink-0 ${headerBg}`}>
        <span className="font-bold text-[11px] tracking-wider uppercase">
          {isPreview ? "PREVIEW" : "PROGRAM"}
        </span>
        <span className="sc-mono text-[10.5px] font-semibold">{statusText}</span>
      </div>

      <div ref={containerRef} className="relative w-full aspect-video bg-[#0B0D11] overflow-hidden">
        <div
          style={{
            width: 1920,
            height: 1080,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
            pointerEvents: "none",
            position: "relative"
          }}
        >
          <div className={canvasBackdrop === "studio" ? "sc-canvas-studio" : "sc-canvas-grid"} />
          <div className="sc-safe-title" />
          {!blackout && (
            <BroadcastGraphic
              type={type}
              fields={fields}
              master={master}
              isExiting={isExiting}
              exitAll={exitAll}
              contentKey={contentKey}
              isLive={!isPreview}
            />
          )}
        </div>
      </div>
    </section>
  );
}

export function StudioConsole({
  rundown,
  live,
  master,
  canvasBackdrop,
  enlargedPadMode,
  onChangeEnlargedPadMode,
  onBackToSessions,
  onUpdateMaster,
  onRefresh,
  onLiveChange,
  onCopyOutputUrl,
  onToast,
  initialTab = "kontrol",
  renderRundownTab,
  renderSettingsTab
}: StudioConsoleProps) {
  const [tab, setTab] = useState<StudioTab>(initialTab);
  const [kontrolMode, setKontrolMode] = useState<"edit" | "live">("edit");
  const [helpOpen, setHelpOpen] = useState(false);
  const [clock, setClock] = useState(() => formatWibClock());
  const [flashedKey, setFlashedKey] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [selectedStoryId, setSelectedStoryId] = useState<string>(() => rundown.items[0]?.id || "");
  const [selectedGraphicId, setSelectedGraphicId] = useState<string>(
    () => rundown.items[0]?.graphics[0]?.id || ""
  );
  const [presetMode, setPresetMode] = useState<"cue" | "anchor" | "reporter">("cue");

  const [stagedFields, setStagedFields] = useState<Record<string, string>>({});
  const [fieldHistory, setFieldHistory] = useState<Record<string, string>[]>([]);

  const [stagedMaster, setStagedMaster] = useState<MasterOverlayState>(master);
  const [masterMuted, setMasterMuted] = useState(false);
  const savedMasterBeforeMuteRef = useRef<Partial<MasterOverlayState> | null>(null);

  const [blackoutProgress, setBlackoutProgress] = useState(0);
  const holdStartRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  const programPlayback = useOverlayPlayback({ role: "monitor", sessionId: rundown.id });

  useEffect(() => {
    const id = setInterval(() => setClock(formatWibClock()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    setStagedMaster(master);
  }, [master]);

  useEffect(() => {
    const story = rundown.items.find((i) => i.id === selectedStoryId) || rundown.items[0];
    if (!story) {
      setSelectedStoryId("");
      setSelectedGraphicId("");
      setStagedFields({});
      return;
    }
    if (story.id !== selectedStoryId) setSelectedStoryId(story.id);
    const graphic = story.graphics.find((g) => g.id === selectedGraphicId) || story.graphics[0];
    if (graphic && graphic.id !== selectedGraphicId) {
      setSelectedGraphicId(graphic.id);
      setPresetMode("cue");
      setStagedFields(normalizeHeadlineTopicFields(graphic.templateType, graphic.draftFields));
      setFieldHistory([]);
    }
  }, [rundown, selectedStoryId, selectedGraphicId]);

  const activeStory = useMemo(
    () => rundown.items.find((i) => i.id === selectedStoryId) || rundown.items[0] || null,
    [rundown.items, selectedStoryId]
  );

  const activeCue: GraphicItem | null = useMemo(() => {
    if (!activeStory) return null;
    return activeStory.graphics.find((g) => g.id === selectedGraphicId) || activeStory.graphics[0] || null;
  }, [activeStory, selectedGraphicId]);

  useEffect(() => {
    if (activeCue && presetMode === "cue" && Object.keys(stagedFields).length === 0) {
      setStagedFields(normalizeHeadlineTopicFields(activeCue.templateType, activeCue.draftFields));
    }
  }, [activeCue?.id]);

  const anchorDefaults: NewsAnchorDefaults = rundown.newsAnchor ?? defaultNewsAnchorDefaults;
  const reporterDefaults: ReporterDefaults = rundown.reporter ?? defaultReporterDefaults;

  const previewGraphic: GraphicItem | null = useMemo(() => {
    if (presetMode === "anchor") return createNewsAnchorGraphic(anchorDefaults);
    if (presetMode === "reporter") return createFieldReporterGraphic(reporterDefaults);
    return activeCue;
  }, [presetMode, anchorDefaults, reporterDefaults, activeCue]);

  const effectivePreviewFields: Record<string, string> | null = useMemo(() => {
    if (presetMode === "anchor") return createNewsAnchorGraphic(anchorDefaults).draftFields;
    if (presetMode === "reporter") return createFieldReporterGraphic(reporterDefaults).draftFields;
    if (!activeCue) return null;
    return normalizeHeadlineTopicFields(activeCue.templateType, stagedFields);
  }, [presetMode, anchorDefaults, reporterDefaults, activeCue, stagedFields]);

  const flashKey = useCallback((key: string) => {
    setFlashedKey(key);
    setTimeout(() => setFlashedKey((prev) => (prev === key ? null : prev)), 180);
  }, []);

  const selectStory = useCallback((storyId: string) => {
    const story = rundown.items.find((i) => i.id === storyId);
    if (!story) return;
    setSelectedStoryId(story.id);
    setPresetMode("cue");
    const primary = story.graphics.find((g) => g.templateType !== "SOT") || story.graphics[0];
    if (primary) {
      setSelectedGraphicId(primary.id);
      setStagedFields(normalizeHeadlineTopicFields(primary.templateType, primary.draftFields));
      setFieldHistory([]);
    } else {
      setSelectedGraphicId("");
      setStagedFields({});
    }
  }, [rundown.items]);

  const selectCue = useCallback((graphic: GraphicItem) => {
    setSelectedGraphicId(graphic.id);
    setPresetMode("cue");
    setStagedFields(normalizeHeadlineTopicFields(graphic.templateType, graphic.draftFields));
    setFieldHistory([]);
  }, []);

  const updateField = useCallback((key: string, value: string) => {
    setPresetMode("cue");
    setStagedFields((prev) => {
      setFieldHistory((h) => [...h.slice(-19), prev]);
      return { ...prev, [key]: value };
    });
  }, []);

  const handleUndoPreview = useCallback(() => {
    setFieldHistory((h) => {
      if (h.length === 0) return h;
      const previous = h[h.length - 1]!;
      setStagedFields(previous);
      return h.slice(0, -1);
    });
    flashKey("UNDO");
  }, [flashKey]);

  const handleResetPreview = useCallback(() => {
    if (!activeCue) return;
    setPresetMode("cue");
    setStagedFields(normalizeHeadlineTopicFields(activeCue.templateType, activeCue.draftFields));
    setFieldHistory([]);
    flashKey("R");
  }, [activeCue, flashKey]);

  const toggleKicker = useCallback(() => {
    flashKey("T");
    setPresetMode("cue");
    setStagedFields((prev) => {
      setFieldHistory((h) => [...h.slice(-19), prev]);
      const currentlyOn = prev.showKicker !== "false" && Boolean(prev.kicker?.trim());
      return { ...prev, showKicker: currentlyOn ? "false" : "true" };
    });
  }, [flashKey]);

  const toggleLocation = useCallback(() => {
    flashKey("L");
    setPresetMode("cue");
    setStagedFields((prev) => {
      setFieldHistory((h) => [...h.slice(-19), prev]);
      const currentlyOn = prev.showLocation !== "false" && Boolean(prev.location?.trim());
      return { ...prev, showLocation: currentlyOn ? "false" : "true" };
    });
  }, [flashKey]);

  const toggleDetail = useCallback(() => {
    flashKey("D");
    setPresetMode("cue");
    setStagedFields((prev) => {
      setFieldHistory((h) => [...h.slice(-19), prev]);
      const isSub = prev.layoutStyle !== "single" && Boolean(prev.subline?.trim());
      return { ...prev, layoutStyle: isSub ? "single" : "sub", showDetail: isSub ? "false" : "true" };
    });
  }, [flashKey]);

  const stageCleanHeadline = useCallback(() => {
    flashKey("H");
    setPresetMode("cue");
    const headlineCue = activeStory?.graphics.find((g) => g.templateType === "HEADLINE") || activeCue;
    if (headlineCue && headlineCue.id !== selectedGraphicId) {
      setSelectedGraphicId(headlineCue.id);
      const base = normalizeHeadlineTopicFields(headlineCue.templateType, headlineCue.draftFields);
      setStagedFields({ ...base, showKicker: "false", showLocation: "false", layoutStyle: "single", showDetail: "false" });
      return;
    }
    setStagedFields((prev) => {
      setFieldHistory((h) => [...h.slice(-19), prev]);
      return { ...prev, showKicker: "false", showLocation: "false", layoutStyle: "single", showDetail: "false" };
    });
  }, [activeStory, activeCue, selectedGraphicId, flashKey]);

  const sotCues = useMemo(
    () => (activeStory?.graphics || []).filter((g) => g.templateType === "SOT"),
    [activeStory]
  );

  const stageSot = useCallback((direction?: -1 | 1) => {
    if (sotCues.length === 0) {
      onToast("Berita ini belum memiliki cue SOT.");
      return;
    }
    flashKey("K");
    const currentIdx = sotCues.findIndex((g) => g.id === selectedGraphicId);
    let nextIdx = 0;
    if (direction === 1) nextIdx = currentIdx >= 0 ? (currentIdx + 1) % sotCues.length : 0;
    else if (direction === -1) nextIdx = currentIdx >= 0 ? (currentIdx - 1 + sotCues.length) % sotCues.length : sotCues.length - 1;
    else nextIdx = currentIdx >= 0 ? currentIdx : 0;
    selectCue(sotCues[nextIdx]!);
  }, [sotCues, selectedGraphicId, selectCue, flashKey, onToast]);

  const persistDraftIfDirty = useCallback(async () => {
    if (presetMode !== "cue" || !activeCue) return;
    const normalized = normalizeHeadlineTopicFields(activeCue.templateType, stagedFields);
    const saved = normalizeHeadlineTopicFields(activeCue.templateType, activeCue.draftFields);
    if (JSON.stringify(normalized) === JSON.stringify(saved)) return;
    await mutate(`/api/graphics/${encodeURIComponent(activeCue.id)}`, "PATCH", { draftFields: normalized });
    void onRefresh();
  }, [presetMode, activeCue, stagedFields, onRefresh]);

  const handleTake = useCallback(async () => {
    flashKey("TAKE");
    try {
      if (presetMode === "anchor") {
        const res = await mutate<{ state: LiveState; error?: string }>("/api/live/news-anchor", "POST", {
          action: live.onAirGraphicId === newsAnchorGraphicId ? "update" : "take",
          rundownId: rundown.id
        }, true);
        if (res.error) onToast(res.error);
        if (res.state) onLiveChange(res.state);
        return;
      }
      if (presetMode === "reporter") {
        const res = await mutate<{ state: LiveState; error?: string }>("/api/live/reporter", "POST", {
          action: live.onAirGraphicId === fieldReporterGraphicId ? "update" : "take",
          rundownId: rundown.id
        }, true);
        if (res.error) onToast(res.error);
        if (res.state) onLiveChange(res.state);
        return;
      }
      if (!activeCue) {
        onToast("Pilih cue CG terlebih dahulu.");
        return;
      }
      await persistDraftIfDirty().catch(() => {});
      const isSameOnAir = live.onAirGraphicId === activeCue.id;
      const endpoint = isSameOnAir ? "/api/live/update" : "/api/live/take";
      const payload = isSameOnAir
        ? { graphicId: activeCue.id, syncComposition: true, fields: effectivePreviewFields ?? undefined }
        : { graphicId: activeCue.id, fields: effectivePreviewFields ?? undefined };
      const res = await mutate<{ state: LiveState; error?: string }>(endpoint, "POST", payload, true);
      if (res.error) onToast(res.error);
      if (res.state) onLiveChange(res.state);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal mengirim TAKE");
    }
  }, [presetMode, activeCue, live.onAirGraphicId, rundown.id, effectivePreviewFields, persistDraftIfDirty, onLiveChange, onToast, flashKey]);

  const handleUpdateLive = useCallback(async () => {
    flashKey("UPDATE");
    try {
      if (presetMode === "anchor") {
        const res = await mutate<{ state: LiveState; error?: string }>("/api/live/news-anchor", "POST", {
          action: "update",
          rundownId: rundown.id
        }, true);
        if (res.error) onToast(res.error);
        if (res.state) onLiveChange(res.state);
        return;
      }
      if (presetMode === "reporter") {
        const res = await mutate<{ state: LiveState; error?: string }>("/api/live/reporter", "POST", {
          action: "update",
          rundownId: rundown.id
        }, true);
        if (res.error) onToast(res.error);
        if (res.state) onLiveChange(res.state);
        return;
      }
      if (!activeCue) return;
      await persistDraftIfDirty().catch(() => {});
      const res = await mutate<{ state: LiveState; error?: string }>("/api/live/update", "POST", {
        graphicId: activeCue.id,
        syncComposition: true,
        fields: effectivePreviewFields ?? undefined
      }, true);
      if (res.error) onToast(res.error);
      if (res.state) onLiveChange(res.state);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal UPDATE");
    }
  }, [presetMode, activeCue, rundown.id, effectivePreviewFields, persistDraftIfDirty, onLiveChange, onToast, flashKey]);

  const handleClear = useCallback(async () => {
    flashKey("CLEAR");
    try {
      const res = await mutate<{ state: LiveState; error?: string }>("/api/live/clear", "POST", {}, true);
      if (res.error) onToast(res.error);
      if (res.state) onLiveChange(res.state);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal CLEAR");
    }
  }, [onLiveChange, onToast, flashKey]);

  const handleClearAll = useCallback(async (immediate: boolean) => {
    flashKey(immediate ? "BLACKOUT" : "ALL_OUT");
    try {
      const res = await mutate<{ state: LiveState; error?: string }>("/api/live/clear-all", "POST", { immediate }, true);
      if (res.error) onToast(res.error);
      if (res.state) onLiveChange(res.state);
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal CLEAR ALL");
    }
  }, [onLiveChange, onRefresh, onToast, flashKey]);

  const toggleStagedMasterKey = useCallback((control: "logo" | "live" | "ticker" | "weather") => {
    flashKey(`M_${control}`);
    setStagedMaster((prev) => {
      if (control === "logo") {
        if (prev.broadcastTemplate === "liputan7") {
          return { ...prev, showProgramLogo: !prev.showProgramLogo, showLogo: !prev.showProgramLogo };
        }
        return { ...prev, showLogo: !prev.showLogo };
      }
      if (control === "live") return { ...prev, showLiveBadge: !prev.showLiveBadge };
      if (control === "ticker") return { ...prev, showTicker: !prev.showTicker };
      return { ...prev, showWeather: !prev.showWeather };
    });
  }, [flashKey]);

  const applyMaster = useCallback(async () => {
    flashKey("M");
    await onUpdateMaster({
      showLogo: stagedMaster.showLogo,
      showProgramLogo: stagedMaster.showProgramLogo,
      showLiveBadge: stagedMaster.showLiveBadge,
      showTicker: stagedMaster.showTicker,
      showWeather: stagedMaster.showWeather
    });
    setMasterMuted(false);
  }, [stagedMaster, onUpdateMaster, flashKey]);

  const activateAllBranding = useCallback(async () => {
    flashKey("M_5");
    const isLiputan7 = master.broadcastTemplate === "liputan7";
    await onUpdateMaster({
      showLogo: true,
      showTicker: true,
      ...(isLiputan7 ? { showProgramLogo: true, showWeather: true } : {})
    });
    setMasterMuted(false);
  }, [master.broadcastTemplate, onUpdateMaster, flashKey]);

  const toggleMasterMute = useCallback(async () => {
    flashKey("M_0");
    if (!masterMuted) {
      savedMasterBeforeMuteRef.current = {
        showLogo: master.showLogo,
        showProgramLogo: master.showProgramLogo,
        showLiveBadge: master.showLiveBadge,
        showTicker: master.showTicker,
        showWeather: master.showWeather
      };
      await onUpdateMaster({
        showLogo: false,
        showProgramLogo: false,
        showLiveBadge: false,
        showTicker: false,
        showWeather: false
      });
      setMasterMuted(true);
    } else {
      await onUpdateMaster(savedMasterBeforeMuteRef.current || { showLogo: true, showTicker: true });
      setMasterMuted(false);
    }
  }, [masterMuted, master, onUpdateMaster, flashKey]);

  const startBlackoutHold = () => {
    holdStartRef.current = performance.now();
    const tick = (now: number) => {
      if (holdStartRef.current === null) return;
      const elapsed = now - holdStartRef.current;
      setBlackoutProgress(Math.min(100, (elapsed / 1000) * 100));
      if (elapsed >= 1000) {
        holdStartRef.current = null;
        setBlackoutProgress(0);
        void handleClearAll(true);
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const cancelBlackoutHold = () => {
    holdStartRef.current = null;
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setBlackoutProgress(0);
  };

  useEffect(() => () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
  }, []);

  // Capture-phase keyboard handler: ALWAYS works even when a button has focus / Tab ring!
  useEffect(() => {
    if (tab !== "kontrol") return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (isTextInputElement(target)) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        e.stopPropagation();
        handleUndoPreview();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const k = e.key.toLowerCase();
      const consume = () => {
        e.preventDefault();
        e.stopPropagation();
        if (target && target.tagName === "BUTTON") {
          target.blur();
        }
      };

      if (e.key === " " || e.key === "Enter") {
        consume();
        void handleTake();
      } else if (k === "u") {
        consume();
        void handleUpdateLive();
      } else if (e.key === "Escape" || k === "c") {
        consume();
        void handleClear();
      } else if (k === "h") {
        consume();
        stageCleanHeadline();
      } else if (k === "t") {
        consume();
        toggleKicker();
      } else if (k === "l") {
        consume();
        toggleLocation();
      } else if (k === "d") {
        consume();
        toggleDetail();
      } else if (k === "k") {
        consume();
        stageSot();
      } else if (e.key === "PageDown") {
        consume();
        stageSot(1);
      } else if (e.key === "PageUp") {
        consume();
        stageSot(-1);
      } else if (k === "p") {
        consume();
        flashKey("P");
        setPresetMode((m) => (m === "anchor" ? "cue" : "anchor"));
      } else if (k === "o") {
        consume();
        flashKey("O");
        setPresetMode((m) => (m === "reporter" ? "cue" : "reporter"));
      } else if (k === "r") {
        consume();
        handleResetPreview();
      } else if (k === "e") {
        consume();
        setKontrolMode((m) => (m === "live" ? "edit" : "live"));
      } else if (k === "m") {
        consume();
        void applyMaster();
      } else if (k === "1") {
        consume();
        toggleStagedMasterKey("logo");
      } else if (k === "2") {
        consume();
        toggleStagedMasterKey("live");
      } else if (k === "3") {
        consume();
        toggleStagedMasterKey("ticker");
      } else if (k === "4") {
        consume();
        toggleStagedMasterKey("weather");
      } else if (k === "5") {
        consume();
        void activateAllBranding();
      } else if (k === "0") {
        consume();
        void toggleMasterMute();
      } else if (e.key === "?") {
        consume();
        setHelpOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    tab,
    handleTake,
    handleUpdateLive,
    handleClear,
    handleUndoPreview,
    handleResetPreview,
    stageCleanHeadline,
    toggleKicker,
    toggleLocation,
    toggleDetail,
    stageSot,
    applyMaster,
    toggleStagedMasterKey,
    activateAllBranding,
    toggleMasterMute,
    flashKey
  ]);

  const isOnAir = Boolean(live.onAirGraphicId);
  const isSameCueOnAir = Boolean(
    previewGraphic &&
      live.onAirGraphicId === previewGraphic.id &&
      JSON.stringify(effectivePreviewFields) === JSON.stringify(live.onAirSnapshot)
  );
  const hasCueDiffOnAir = Boolean(
    previewGraphic && live.onAirGraphicId === previewGraphic.id && !isSameCueOnAir
  );
  const hasMasterDiff =
    stagedMaster.showLogo !== master.showLogo ||
    stagedMaster.showProgramLogo !== master.showProgramLogo ||
    stagedMaster.showLiveBadge !== master.showLiveBadge ||
    stagedMaster.showTicker !== master.showTicker ||
    stagedMaster.showWeather !== master.showWeather;

  const isKickerOn = effectivePreviewFields?.showKicker !== "false" && Boolean(effectivePreviewFields?.kicker?.trim());
  const isLocationOn = effectivePreviewFields?.showLocation !== "false" && Boolean(effectivePreviewFields?.location?.trim());
  const isDetailOn = effectivePreviewFields?.layoutStyle !== "single" && Boolean(effectivePreviewFields?.subline?.trim());
  const isSotSelected = presetMode === "cue" && activeCue?.templateType === "SOT";

  const masterLayerItems = [
    { key: "1", id: "logo" as const, label: master.broadcastTemplate === "liputan7" ? "Logo Program" : "Logo", pvw: master.broadcastTemplate === "liputan7" ? stagedMaster.showProgramLogo : stagedMaster.showLogo, pgm: master.broadcastTemplate === "liputan7" ? master.showProgramLogo : master.showLogo },
    { key: "2", id: "live" as const, label: "LIVE", pvw: stagedMaster.showLiveBadge, pgm: master.showLiveBadge },
    { key: "3", id: "ticker" as const, label: "Ticker", pvw: stagedMaster.showTicker, pgm: master.showTicker },
    { key: "4", id: "weather" as const, label: "Cuaca", pvw: stagedMaster.showWeather, pgm: master.showWeather }
  ];

  return (
    <div className="sc-root">
      {/* Clean vMix Header */}
      <header className={`sc-header ${isOnAir ? "is-on-air" : ""}`}>
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBackToSessions}
            className="h-7 px-2 rounded hover:bg-[#232730] text-[#9CA3AF] hover:text-white inline-flex items-center gap-1 font-semibold text-[12.5px] shrink-0"
          >
            <ChevronLeft size={15} />
            <span>Sesi</span>
          </button>
          <span className="text-[#4B5563] hidden sm:inline">/</span>
          <span className="font-bold text-[13px] text-white truncate hidden sm:inline max-w-[240px]">
            {rundown.programName}
          </span>
        </div>

        <nav aria-label="Navigasi" className="flex items-center gap-1 h-full shrink-0">
          {(
            [
              { id: "kontrol", label: "Kontrol" },
              { id: "rundown", label: "Rundown" },
              { id: "settings", label: "Pengaturan" }
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`h-full px-3 text-[12.5px] font-semibold border-b-2 transition-colors ${
                tab === item.id
                  ? "border-[#3B82F6] text-white bg-[#232730]/50"
                  : "border-transparent text-[#9CA3AF] hover:text-white"
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`sc-mono h-6 px-2 rounded text-[11px] font-bold inline-flex items-center ${
              isOnAir ? "bg-[#DC2626] text-white" : "bg-[#232730] text-[#9CA3AF]"
            }`}
          >
            {isOnAir ? "ON AIR" : "STANDBY"}
          </span>

          <button
            type="button"
            onClick={async () => {
              await onCopyOutputUrl(rundown.id);
              setCopiedUrl(true);
              setTimeout(() => setCopiedUrl(false), 1600);
            }}
            title="Salin URL Output OBS/vMix untuk sesi ini"
            className="h-6 px-2 rounded bg-[#232730] hover:bg-[#2D3340] border border-[#323846] text-[11.5px] text-[#D1D5DB] hover:text-white inline-flex items-center gap-1.5"
          >
            <Tv size={12} className={live.overlayClientsCount > 0 ? "text-[#22C55E]" : "text-[#9CA3AF]"} />
            <span className="sc-mono hidden sm:inline">
              {copiedUrl ? "Disalin" : `Output (${live.overlayClientsCount})`}
            </span>
          </button>

          <span className="sc-mono text-[12px] font-semibold text-[#D1D5DB] hidden lg:inline">
            {clock} WIB
          </span>
        </div>
      </header>

      {/* TAB 1: KONTROL */}
      {tab === "kontrol" && (
        <main className="flex-1 min-h-0 flex flex-col gap-2 p-2.5 overflow-y-auto lg:overflow-hidden">
          {/* UPPER DECK: Dual 16:9 vMix Monitors + Simple Center Switcher */}
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_156px_minmax(0,1fr)] gap-2 items-stretch shrink-0">
            <div className="min-w-0 flex flex-col justify-center">
              <div className="w-full max-w-[580px] mx-auto">
                <StudioMonitor
                  kind="preview"
                  type={previewGraphic?.templateType || null}
                  fields={effectivePreviewFields}
                  master={stagedMaster}
                  canvasBackdrop={canvasBackdrop}
                  statusText={isSameCueOnAir ? "Sama dgn PGM" : "Siap"}
                />
              </div>
            </div>

            {/* Clean vMix Center Transition Controls */}
            <section className="sc-panel p-2 flex flex-col justify-between gap-1.5">
              <div className="grid grid-cols-3 lg:grid-cols-1 gap-1.5">
                <button
                  type="button"
                  disabled={!previewGraphic || isSameCueOnAir}
                  onClick={() => void handleTake()}
                  className={`h-12 lg:h-14 rounded font-bold text-[14px] flex flex-col items-center justify-center leading-tight ${
                    isSameCueOnAir
                      ? "bg-[#143320] border border-[#16A34A]/50 text-[#86EFAC]"
                      : "bg-[#16A34A] hover:bg-[#15803D] text-white"
                  } ${flashedKey === "TAKE" ? "sc-flashed" : ""}`}
                >
                  <span>{isSameCueOnAir ? "LIVE" : "TAKE"}</span>
                  <span className="sc-mono text-[10px] font-normal opacity-85">Space</span>
                </button>

                <button
                  type="button"
                  disabled={!isOnAir || isSameCueOnAir}
                  onClick={() => void handleUpdateLive()}
                  className={`h-12 lg:h-9 rounded border font-bold text-[12px] flex items-center justify-center gap-1.5 ${
                    hasCueDiffOnAir
                      ? "bg-[#D97706] border-[#F59E0B] text-white"
                      : "bg-[#232730] border-[#323846] text-[#F59E0B] hover:bg-[#2B303C]"
                  } ${flashedKey === "UPDATE" ? "sc-flashed" : ""}`}
                >
                  <span>UPDATE</span>
                  <span className="sc-mono text-[10px] opacity-75">U</span>
                </button>

                <button
                  type="button"
                  disabled={!isOnAir}
                  onClick={() => void handleClear()}
                  className={`h-12 lg:h-9 rounded border border-[#DC2626]/60 bg-[#232730] hover:bg-[#DC2626]/15 text-[#F87171] font-bold text-[12px] flex items-center justify-center gap-1.5 ${
                    flashedKey === "CLEAR" ? "sc-flashed" : ""
                  }`}
                >
                  <span>CLEAR</span>
                  <span className="sc-mono text-[10px] opacity-75">Esc</span>
                </button>
              </div>

              <div className="border-t border-[#262B35] pt-1.5 grid grid-cols-2 lg:grid-cols-1 gap-1">
                <button
                  type="button"
                  onClick={() => void handleClearAll(false)}
                  className="h-7 rounded bg-[#232730] hover:bg-[#2C323E] text-[#CBD5E1] font-semibold text-[11px]"
                >
                  ALL OUT
                </button>

                <button
                  type="button"
                  onMouseDown={startBlackoutHold}
                  onMouseUp={cancelBlackoutHold}
                  onMouseLeave={cancelBlackoutHold}
                  onTouchStart={startBlackoutHold}
                  onTouchEnd={cancelBlackoutHold}
                  className="relative overflow-hidden h-7 rounded bg-[#261417] hover:bg-[#35181C] border border-[#991B1B] text-[#FCA5A5] font-semibold text-[10.5px]"
                >
                  {blackoutProgress > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-0 left-0 bg-[#DC2626]/60 pointer-events-none"
                      style={{ width: `${blackoutProgress}%` }}
                    />
                  )}
                  <span className="relative z-10">BLACKOUT (1s)</span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-1 pt-1 border-t border-[#262B35]">
                <button
                  type="button"
                  disabled={fieldHistory.length === 0}
                  onClick={handleUndoPreview}
                  title="Batalkan edit Preview (Ctrl+Z)"
                  className="h-7 flex-1 rounded hover:bg-[#232730] text-[#9CA3AF] hover:text-white inline-flex items-center justify-center gap-1 text-[11px] disabled:opacity-35"
                >
                  <Undo2 size={12} />
                  <span>Batal</span>
                </button>

                <button
                  type="button"
                  onClick={() => setKontrolMode((m) => (m === "live" ? "edit" : "live"))}
                  title="Perbesar Tombol Kontrol (E)"
                  className={`h-7 px-2 rounded inline-flex items-center justify-center ${
                    kontrolMode === "live"
                      ? "bg-[#2563EB] text-white"
                      : "hover:bg-[#232730] text-[#9CA3AF] hover:text-white"
                  }`}
                >
                  {kontrolMode === "live" ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                </button>

                <button
                  type="button"
                  onClick={() => setHelpOpen(true)}
                  title="Pintasan Keyboard (?)"
                  className="h-7 px-2 rounded hover:bg-[#232730] text-[#9CA3AF] hover:text-white inline-flex items-center justify-center"
                >
                  <HelpCircle size={13} />
                </button>
              </div>
            </section>

            <div className="min-w-0 flex flex-col justify-center">
              <div className="w-full max-w-[580px] mx-auto">
                <StudioMonitor
                  kind="program"
                  type={programPlayback.graphic?.templateType || null}
                  fields={programPlayback.fields}
                  master={programPlayback.master}
                  canvasBackdrop={canvasBackdrop}
                  isExiting={programPlayback.exiting}
                  exitAll={programPlayback.exitAll}
                  blackout={programPlayback.blackout}
                  contentKey={programPlayback.animationKey}
                  isLiveActive={isOnAir}
                  statusText={isOnAir ? `ON AIR · ${formatElapsed(live.lastActionAt)}` : "STANDBY"}
                />
              </div>
            </div>
          </div>

          {/* LOWER DECK */}
          {kontrolMode === "live" ? (
            /* ENLARGED LIVE PAD DECK — Simple, Big, Uncluttered */
            <div className="flex-1 min-h-[240px] grid grid-cols-1 lg:grid-cols-[290px_1fr] gap-2 lg:overflow-hidden">
              <aside className="sc-panel flex flex-col min-h-0 overflow-hidden">
                <div className="sc-panel-head">
                  <span className="font-semibold text-[12px] text-white">
                    Berita ({rundown.items.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setKontrolMode("edit")}
                    className="text-[11px] font-semibold text-[#60A5FA] hover:text-[#93C5FD]"
                  >
                    Editor
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto p-1 flex flex-col gap-0.5">
                  {rundown.items.map((story, idx) => {
                    const isCurrent = story.id === activeStory?.id;
                    const storyOnAir = story.graphics.some((g) => g.id === live.onAirGraphicId);
                    return (
                      <button
                        key={story.id}
                        type="button"
                        onClick={() => selectStory(story.id)}
                        className={`w-full px-2.5 py-2 rounded text-left flex items-center gap-2 ${
                          isCurrent
                            ? "bg-[#1D2B45] text-white"
                            : "text-[#D1D5DB] hover:bg-[#232730]"
                        }`}
                      >
                        <span className="sc-mono text-[11px] text-[#6B7280] w-4 shrink-0">{idx + 1}</span>
                        <span className="flex-1 text-[12px] font-medium truncate">{story.title}</span>
                        {storyOnAir && <span className="w-2 h-2 rounded-full bg-[#DC2626] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </aside>

              <section className="sc-panel p-3 flex flex-col gap-2.5 min-h-0 overflow-y-auto">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex bg-[#121418] border border-[#2A2F3A] rounded p-0.5">
                    <button
                      type="button"
                      onClick={() => onChangeEnlargedPadMode("cg")}
                      className={`h-7 px-3 rounded text-[12px] font-semibold ${
                        enlargedPadMode === "cg" ? "bg-[#2563EB] text-white" : "text-[#9CA3AF] hover:text-white"
                      }`}
                    >
                      Kontrol CG
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeEnlargedPadMode("master")}
                      className={`h-7 px-3 rounded text-[12px] font-semibold ${
                        enlargedPadMode === "master" ? "bg-[#2563EB] text-white" : "text-[#9CA3AF] hover:text-white"
                      }`}
                    >
                      Overlay Master
                    </button>
                  </div>

                  {enlargedPadMode === "master" && (
                    <button
                      type="button"
                      onClick={() => void applyMaster()}
                      className={`h-7 px-3.5 rounded font-semibold text-[12px] ${
                        hasMasterDiff ? "bg-[#D97706] text-white" : "bg-[#2563EB] text-white"
                      }`}
                    >
                      Apply Master (M)
                    </button>
                  )}
                </div>

                {enlargedPadMode === "cg" ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 flex-1">
                    <button
                      type="button"
                      onClick={stageCleanHeadline}
                      className={`sc-pad ${presetMode === "cue" && !isSotSelected && !isKickerOn && !isLocationOn && !isDetailOn ? "is-active" : ""} ${flashedKey === "H" ? "sc-flashed" : ""}`}
                    >
                      <span className="sc-mono text-[20px] font-bold text-white">H</span>
                      <span className="font-bold text-[13.5px] text-white">Headline</span>
                    </button>

                    <button
                      type="button"
                      onClick={toggleKicker}
                      className={`sc-pad ${isKickerOn ? "is-active" : ""} ${flashedKey === "T" ? "sc-flashed" : ""}`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="sc-mono text-[20px] font-bold text-white">T</span>
                        <span className={`sc-mono text-[11px] font-bold ${isKickerOn ? "text-[#22C55E]" : "text-[#6B7280]"}`}>
                          {isKickerOn ? "ON" : "OFF"}
                        </span>
                      </div>
                      <span className="font-bold text-[13.5px] text-white">Topik</span>
                    </button>

                    <button
                      type="button"
                      onClick={toggleLocation}
                      className={`sc-pad ${isLocationOn ? "is-active" : ""} ${flashedKey === "L" ? "sc-flashed" : ""}`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="sc-mono text-[20px] font-bold text-white">L</span>
                        <span className={`sc-mono text-[11px] font-bold ${isLocationOn ? "text-[#22C55E]" : "text-[#6B7280]"}`}>
                          {isLocationOn ? "ON" : "OFF"}
                        </span>
                      </div>
                      <span className="font-bold text-[13.5px] text-white">Lokasi</span>
                    </button>

                    <button
                      type="button"
                      onClick={toggleDetail}
                      className={`sc-pad ${isDetailOn ? "is-active" : ""} ${flashedKey === "D" ? "sc-flashed" : ""}`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="sc-mono text-[20px] font-bold text-white">D</span>
                        <span className={`sc-mono text-[11px] font-bold ${isDetailOn ? "text-[#22C55E]" : "text-[#6B7280]"}`}>
                          {isDetailOn ? "ON" : "OFF"}
                        </span>
                      </div>
                      <span className="font-bold text-[13.5px] text-white">Detail</span>
                    </button>

                    <div className={`sc-pad ${isSotSelected ? "is-active" : ""}`}>
                      <div className="flex items-center justify-between w-full">
                        <button
                          type="button"
                          onClick={() => stageSot()}
                          className="bg-transparent border-0 p-0 text-left flex-1"
                        >
                          <span className="sc-mono text-[20px] font-bold text-white">K</span>
                        </button>
                        {sotCues.length > 1 && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => stageSot(-1)}
                              className="w-6 h-6 rounded bg-[#232730] hover:bg-[#2F3542] text-white inline-flex items-center justify-center"
                            >
                              <ChevronLeft size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => stageSot(1)}
                              className="w-6 h-6 rounded bg-[#232730] hover:bg-[#2F3542] text-white inline-flex items-center justify-center"
                            >
                              <ChevronRight size={13} />
                            </button>
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => stageSot()}
                        className="bg-transparent border-0 p-0 text-left font-bold text-[13.5px] text-white"
                      >
                        SOT ({sotCues.length})
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        flashKey("P");
                        setPresetMode((m) => (m === "anchor" ? "cue" : "anchor"));
                      }}
                      className={`sc-pad ${presetMode === "anchor" ? "is-active" : ""} ${flashedKey === "P" ? "sc-flashed" : ""}`}
                    >
                      <span className="sc-mono text-[20px] font-bold text-white">P</span>
                      <span className="font-bold text-[13.5px] text-white">Anchor</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        flashKey("O");
                        setPresetMode((m) => (m === "reporter" ? "cue" : "reporter"));
                      }}
                      className={`sc-pad ${presetMode === "reporter" ? "is-active" : ""} ${flashedKey === "O" ? "sc-flashed" : ""}`}
                    >
                      <span className="sc-mono text-[20px] font-bold text-white">O</span>
                      <span className="font-bold text-[13.5px] text-white">Reporter</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleResetPreview}
                      className={`sc-pad ${flashedKey === "R" ? "sc-flashed" : ""}`}
                    >
                      <span className="sc-mono text-[20px] font-bold text-[#9CA3AF]">R</span>
                      <span className="font-bold text-[13.5px] text-[#D1D5DB]">Reset Cue</span>
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 flex-1">
                    {masterLayerItems.map((layer) => {
                      const diff = layer.pvw !== layer.pgm;
                      return (
                        <button
                          key={layer.id}
                          type="button"
                          onClick={() => toggleStagedMasterKey(layer.id)}
                          className={`sc-pad ${diff ? "is-diff" : layer.pgm ? "is-active" : ""} ${flashedKey === `M_${layer.id}` ? "sc-flashed" : ""}`}
                        >
                          <div className="flex items-center justify-between w-full">
                            <span className="sc-mono text-[20px] font-bold text-white">{layer.key}</span>
                            <span className={`sc-mono text-[10.5px] font-bold ${layer.pgm ? "text-[#EF4444]" : layer.pvw ? "text-[#22C55E]" : "text-[#6B7280]"}`}>
                              {layer.pgm ? "ON" : layer.pvw ? "PVW" : "OFF"}
                            </span>
                          </div>
                          <span className="font-bold text-[13.5px] text-white">{layer.label}</span>
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() => void activateAllBranding()}
                      className={`sc-pad ${flashedKey === "M_5" ? "sc-flashed" : ""}`}
                    >
                      <span className="sc-mono text-[20px] font-bold text-[#60A5FA]">5</span>
                      <span className="font-bold text-[13.5px] text-white">All Live</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void toggleMasterMute()}
                      className={`sc-pad ${masterMuted ? "is-danger" : ""} ${flashedKey === "M_0" ? "sc-flashed" : ""}`}
                    >
                      <span className="sc-mono text-[20px] font-bold text-[#F87171]">0</span>
                      <span className="font-bold text-[13.5px] text-white">{masterMuted ? "Unmute" : "Mute"}</span>
                    </button>
                  </div>
                )}
              </section>
            </div>
          ) : (
            /* NORMAL 3-COLUMN vMIX DECK — Minimal, Clean, Zero Clutter */
            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[260px_1fr_230px] gap-2 lg:overflow-hidden">
              {/* COL 1: Daftar Berita */}
              <aside className="sc-panel flex flex-col min-h-[200px] lg:min-h-0 overflow-hidden">
                <div className="sc-panel-head">
                  <span className="font-semibold text-[12px] text-white">
                    Berita ({rundown.items.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setTab("rundown")}
                    className="text-[11px] font-semibold text-[#60A5FA] hover:text-[#93C5FD]"
                  >
                    Kelola
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-1 flex flex-col gap-0.5">
                  {rundown.items.map((story, idx) => {
                    const isCurrent = story.id === activeStory?.id;
                    const storyOnAir = story.graphics.some((g) => g.id === live.onAirGraphicId);
                    return (
                      <React.Fragment key={story.id}>
                        <button
                          type="button"
                          onClick={() => selectStory(story.id)}
                          className={`w-full px-2 py-1.5 rounded text-left flex items-center gap-2 ${
                            isCurrent
                              ? "bg-[#1D2B45] text-white"
                              : "text-[#D1D5DB] hover:bg-[#232730]"
                          }`}
                        >
                          <span className="sc-mono text-[11px] text-[#6B7280] w-4 shrink-0">{idx + 1}</span>
                          <span className="flex-1 text-[12px] font-medium truncate">{story.title}</span>
                          {storyOnAir && <span className="w-2 h-2 rounded-full bg-[#DC2626] shrink-0" />}
                        </button>

                        {isCurrent &&
                          story.graphics
                            .filter((g) => g.templateType === "SOT")
                            .map((sot, sIdx) => (
                              <button
                                key={sot.id}
                                type="button"
                                onClick={() => selectCue(sot)}
                                className={`ml-6 px-2 py-1 rounded text-left text-[11.5px] flex items-center justify-between gap-2 ${
                                  selectedGraphicId === sot.id && presetMode === "cue"
                                    ? "bg-[#2563EB]/30 text-white"
                                    : "text-[#9CA3AF] hover:bg-[#232730] hover:text-white"
                                }`}
                              >
                                <span className="truncate">
                                  SOT {sIdx + 1} · {sot.draftFields.name || "Narasumber"}
                                </span>
                                {live.onAirGraphicId === sot.id && (
                                  <span className="w-1.5 h-1.5 rounded-full bg-[#DC2626] shrink-0" />
                                )}
                              </button>
                            ))}
                      </React.Fragment>
                    );
                  })}
                </div>
              </aside>

              {/* COL 2: Simple Preview Editor */}
              <section className="sc-panel flex flex-col min-h-0 overflow-hidden">
                <div className="sc-panel-head">
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: "cue", label: "Berita", active: presetMode === "cue" && !isSotSelected, onClick: () => setPresetMode("cue") },
                        { id: "sot", label: "SOT (K)", active: isSotSelected, onClick: () => stageSot() },
                        { id: "anchor", label: "Anchor (P)", active: presetMode === "anchor", onClick: () => setPresetMode((m) => (m === "anchor" ? "cue" : "anchor")) },
                        { id: "reporter", label: "Reporter (O)", active: presetMode === "reporter", onClick: () => setPresetMode((m) => (m === "reporter" ? "cue" : "reporter")) }
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={m.onClick}
                        className={`h-6 px-2.5 rounded text-[11.5px] font-semibold ${
                          m.active ? "bg-[#2563EB] text-white" : "text-[#9CA3AF] hover:text-white hover:bg-[#232730]"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={handleResetPreview}
                    title="Reset teks (R)"
                    className="text-[11px] text-[#9CA3AF] hover:text-white inline-flex items-center gap-1"
                  >
                    <RotateCcw size={11} />
                    <span>Reset</span>
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2.5">
                  {presetMode !== "cue" ? (
                    <div className="p-3 rounded bg-[#121418] border border-[#2A2F3A]">
                      <div className="text-[13.5px] font-bold text-white">
                        {presetMode === "anchor" ? anchorDefaults.name || "(Nama Anchor kosong)" : reporterDefaults.name || "(Nama Reporter kosong)"}
                      </div>
                      <div className="text-[12px] text-[#9CA3AF] mt-0.5">
                        {presetMode === "anchor" ? anchorDefaults.role : `${reporterDefaults.role}${reporterDefaults.location ? ` · ${reporterDefaults.location}` : ""}`}
                      </div>
                    </div>
                  ) : !activeCue ? (
                    <div className="text-[12px] text-[#6B7280] p-4 text-center">
                      Pilih berita di kiri untuk mulai.
                    </div>
                  ) : (
                    <>
                      {(activeCue.templateType === "SOT" || activeCue.templateType === "REPORTER") && (
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] text-[#9CA3AF] mb-1">Nama</label>
                            <input
                              value={stagedFields.name ?? ""}
                              onChange={(e) => updateField("name", e.target.value)}
                              onBlur={() => void persistDraftIfDirty()}
                              className="sc-input"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-[#9CA3AF] mb-1">Jabatan</label>
                            <input
                              value={stagedFields.role ?? ""}
                              onChange={(e) => updateField("role", e.target.value)}
                              onBlur={() => void persistDraftIfDirty()}
                              className="sc-input"
                            />
                          </div>
                        </div>
                      )}

                      <div>
                        <label className="block text-[11px] text-[#9CA3AF] mb-1">Headline</label>
                        <input
                          value={stagedFields.headline ?? ""}
                          onChange={(e) => updateField("headline", e.target.value)}
                          onBlur={() => void persistDraftIfDirty()}
                          className="sc-input font-semibold"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] text-[#9CA3AF]">Detail / Subline</label>
                          <label className="inline-flex items-center gap-1.5 text-[11px] text-[#CBD5E1] cursor-pointer">
                            <input type="checkbox" checked={isDetailOn} onChange={toggleDetail} />
                            <span>Tampil (D)</span>
                          </label>
                        </div>
                        <input
                          value={stagedFields.subline ?? ""}
                          onChange={(e) => updateField("subline", e.target.value)}
                          onBlur={() => void persistDraftIfDirty()}
                          className="sc-input"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[11px] text-[#9CA3AF]">Topik</label>
                            <label className="inline-flex items-center gap-1.5 text-[11px] text-[#CBD5E1] cursor-pointer">
                              <input type="checkbox" checked={isKickerOn} onChange={toggleKicker} />
                              <span>(T)</span>
                            </label>
                          </div>
                          <input
                            value={stagedFields.kicker ?? ""}
                            onChange={(e) => updateField("kicker", e.target.value)}
                            onBlur={() => void persistDraftIfDirty()}
                            className="sc-input"
                          />
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[11px] text-[#9CA3AF]">Lokasi</label>
                            <label className="inline-flex items-center gap-1.5 text-[11px] text-[#CBD5E1] cursor-pointer">
                              <input type="checkbox" checked={isLocationOn} onChange={toggleLocation} />
                              <span>(L)</span>
                            </label>
                          </div>
                          <input
                            value={stagedFields.location ?? ""}
                            onChange={(e) => updateField("location", e.target.value)}
                            onBlur={() => void persistDraftIfDirty()}
                            className="sc-input"
                          />
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </section>

              {/* COL 3: Simple vMix 1-4 Overlay Master Channel Strip */}
              <aside className="sc-panel flex flex-col min-h-0 overflow-hidden">
                <div className="sc-panel-head">
                  <span className="font-semibold text-[12px] text-white">Master (1–4)</span>
                  <button
                    type="button"
                    onClick={() => void applyMaster()}
                    className={`h-6 px-2.5 rounded text-[11px] font-bold ${
                      hasMasterDiff ? "bg-[#D97706] text-white" : "bg-[#2563EB] text-white"
                    }`}
                  >
                    Apply (M)
                  </button>
                </div>

                <div className="flex-1 p-2 flex flex-col gap-1.5">
                  {masterLayerItems.map((layer) => {
                    const diff = layer.pvw !== layer.pgm;
                    return (
                      <button
                        key={layer.id}
                        type="button"
                        onClick={() => toggleStagedMasterKey(layer.id)}
                        className={`h-9 px-2.5 rounded border flex items-center justify-between text-[12px] font-semibold ${
                          diff
                            ? "bg-[#2B200E] border-[#D97706] text-white"
                            : layer.pgm
                              ? "bg-[#13281C] border-[#16A34A] text-white"
                              : "bg-[#121418] border-[#2A2F3A] text-[#CBD5E1] hover:bg-[#1E232C]"
                        }`}
                      >
                        <span>
                          <span className="sc-mono text-[#9CA3AF] mr-2">{layer.key}</span>
                          {layer.label}
                        </span>
                        <span className={`sc-mono text-[10px] font-bold ${layer.pgm ? "text-[#EF4444]" : layer.pvw ? "text-[#22C55E]" : "text-[#6B7280]"}`}>
                          {layer.pgm ? "ON" : layer.pvw ? "PVW" : "OFF"}
                        </span>
                      </button>
                    );
                  })}

                  <div className="mt-auto pt-1.5 border-t border-[#262B35] grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => void activateAllBranding()}
                      className="h-8 rounded bg-[#232730] hover:bg-[#2D3340] text-[#D1D5DB] font-semibold text-[11.5px]"
                    >
                      5 · All
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleMasterMute()}
                      className={`h-8 rounded font-semibold text-[11.5px] ${
                        masterMuted
                          ? "bg-[#DC2626] text-white"
                          : "bg-[#232730] hover:bg-[#2D3340] text-[#D1D5DB]"
                      }`}
                    >
                      0 · {masterMuted ? "Unmute" : "Mute"}
                    </button>
                  </div>
                </div>
              </aside>
            </div>
          )}
        </main>
      )}

      {tab === "rundown" && <div className="flex-1 min-h-0 overflow-y-auto">{renderRundownTab()}</div>}
      {tab === "settings" && <div className="flex-1 min-h-0 overflow-y-auto">{renderSettingsTab()}</div>}

      {helpOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setHelpOpen(false)}
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-[#191C22] border border-[#323846] rounded overflow-hidden"
          >
            <div className="px-4 py-2.5 border-b border-[#292E38] flex items-center justify-between">
              <span className="font-bold text-[13px] text-white">Pintasan Keyboard</span>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                className="w-6 h-6 rounded hover:bg-[#232730] text-[#9CA3AF] hover:text-white inline-flex items-center justify-center"
              >
                <X size={14} />
              </button>
            </div>
            <div className="p-3 flex flex-col gap-1.5 text-[12px]">
              {[
                ["Space / Enter", "TAKE / UPDATE"],
                ["U", "Update Live"],
                ["Esc / C", "CLEAR Lower Third"],
                ["H", "Headline Saja"],
                ["T / L / D", "Toggle Topik / Lokasi / Detail"],
                ["K / PgUp / PgDn", "SOT & Navigasi SOT"],
                ["P / O", "Anchor / Reporter"],
                ["E", "Perbesar Tombol Kontrol"],
                ["1–4 + M", "Stage & Apply Master"],
                ["5 / 0", "All Branding / Mute Master"]
              ].map(([k, desc]) => (
                <div key={k} className="flex items-center justify-between px-2 py-1 rounded bg-[#121418]">
                  <span className="sc-mono font-bold text-white text-[11px]">{k}</span>
                  <span className="text-[#9CA3AF] text-[11.5px]">{desc}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
