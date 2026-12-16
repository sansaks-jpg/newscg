import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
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
      : "border-white/15";
  const headerBg = isPreview
    ? "bg-[#113621] text-[#DCFCE7]"
    : isLiveActive
      ? "bg-[#991B1B] text-white"
      : "bg-[#171B24] text-[#94A3B8]";

  return (
    <section
      aria-label={isPreview ? "Monitor Preview" : "Monitor Program"}
      className={`flex flex-col rounded overflow-hidden border-2 bg-[#080A0E] ${borderColor}`}
    >
      <div className={`h-7 px-2.5 flex items-center justify-between gap-2 shrink-0 ${headerBg}`}>
        <span className="font-bold text-[11px] tracking-[0.12em] uppercase">
          {isPreview ? "PREVIEW" : "PROGRAM"}
        </span>
        <span className="sc-mono text-[11px] font-semibold">{statusText}</span>
      </div>

      <div ref={containerRef} className="relative w-full aspect-video bg-[#080A0E] overflow-hidden">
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

  // Selected story & cue
  const [selectedStoryId, setSelectedStoryId] = useState<string>(() => rundown.items[0]?.id || "");
  const [selectedGraphicId, setSelectedGraphicId] = useState<string>(
    () => rundown.items[0]?.graphics[0]?.id || ""
  );
  const [presetMode, setPresetMode] = useState<"cue" | "anchor" | "reporter">("cue");

  // Staged preview fields + undo history
  const [stagedFields, setStagedFields] = useState<Record<string, string>>({});
  const [fieldHistory, setFieldHistory] = useState<Record<string, string>[]>([]);

  // Staged master overlay (for 1-4 + M workflow)
  const [stagedMaster, setStagedMaster] = useState<MasterOverlayState>(master);
  const [masterMuted, setMasterMuted] = useState(false);
  const savedMasterBeforeMuteRef = useRef<Partial<MasterOverlayState> | null>(null);

  // Blackout 1s hold
  const [blackoutProgress, setBlackoutProgress] = useState(0);
  const holdStartRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  // Live playback stream for PROGRAM monitor (isolated to this rundown session)
  const programPlayback = useOverlayPlayback({ role: "monitor", sessionId: rundown.id });

  // Sync clock + ON AIR elapsed tick
  useEffect(() => {
    const id = setInterval(() => setClock(formatWibClock()), 1000);
    return () => clearInterval(id);
  }, []);

  // Sync stagedMaster when server master changes
  useEffect(() => {
    setStagedMaster(master);
  }, [master]);

  // Keep selected story/graphic valid when rundown changes
  useEffect(() => {
    const story = rundown.items.find((i) => i.id === selectedStoryId) || rundown.items[0];
    if (!story) {
      setSelectedStoryId("");
      setSelectedGraphicId("");
      setStagedFields({});
      return;
    }
    if (story.id !== selectedStoryId) {
      setSelectedStoryId(story.id);
    }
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

  // Initialize staged fields on first mount when activeCue exists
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
    setTimeout(() => setFlashedKey((prev) => (prev === key ? null : prev)), 200);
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

  // CG Quick Toggle helpers (for Editor, Hotkeys, and Enlarged CG Pads!)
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

  // Live broadcast commands (automatically scoped to rundown.id via X-NewsCG-Session!)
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
      onToast(err instanceof Error ? err.message : "Gagal mengirim perintah TAKE");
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
      onToast(err instanceof Error ? err.message : "Gagal memperbarui CG ON AIR");
    }
  }, [presetMode, activeCue, rundown.id, effectivePreviewFields, persistDraftIfDirty, onLiveChange, onToast, flashKey]);

  const handleClear = useCallback(async () => {
    flashKey("CLEAR");
    try {
      const res = await mutate<{ state: LiveState; error?: string }>("/api/live/clear", "POST", {}, true);
      if (res.error) onToast(res.error);
      if (res.state) onLiveChange(res.state);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal CLEAR lower third");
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
      onToast(err instanceof Error ? err.message : "Gagal membersihkan seluruh layer");
    }
  }, [onLiveChange, onRefresh, onToast, flashKey]);

  // Master staging controls (1-4, 5, 0, M)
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
    const patch: Partial<MasterOverlayState> = {
      showLogo: stagedMaster.showLogo,
      showProgramLogo: stagedMaster.showProgramLogo,
      showLiveBadge: stagedMaster.showLiveBadge,
      showTicker: stagedMaster.showTicker,
      showWeather: stagedMaster.showWeather
    };
    await onUpdateMaster(patch);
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
      const restore = savedMasterBeforeMuteRef.current || { showLogo: true, showTicker: true };
      await onUpdateMaster(restore);
      setMasterMuted(false);
    }
  }, [masterMuted, master, onUpdateMaster, flashKey]);

  // Blackout 1s hold handlers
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

  // Keyboard shortcuts (paused automatically when typing inside inputs)
  useEffect(() => {
    if (tab !== "kontrol") return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (isInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        handleUndoPreview();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const k = e.key.toLowerCase();
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        void handleTake();
      } else if (k === "u") {
        e.preventDefault();
        void handleUpdateLive();
      } else if (e.key === "Escape" || k === "c") {
        e.preventDefault();
        void handleClear();
      } else if (k === "h") {
        e.preventDefault();
        stageCleanHeadline();
      } else if (k === "t") {
        e.preventDefault();
        toggleKicker();
      } else if (k === "l") {
        e.preventDefault();
        toggleLocation();
      } else if (k === "d") {
        e.preventDefault();
        toggleDetail();
      } else if (k === "k") {
        e.preventDefault();
        stageSot();
      } else if (e.key === "PageDown") {
        e.preventDefault();
        stageSot(1);
      } else if (e.key === "PageUp") {
        e.preventDefault();
        stageSot(-1);
      } else if (k === "p") {
        e.preventDefault();
        flashKey("P");
        setPresetMode((m) => (m === "anchor" ? "cue" : "anchor"));
      } else if (k === "o") {
        e.preventDefault();
        flashKey("O");
        setPresetMode((m) => (m === "reporter" ? "cue" : "reporter"));
      } else if (k === "r") {
        e.preventDefault();
        handleResetPreview();
      } else if (k === "e") {
        e.preventDefault();
        setKontrolMode((m) => (m === "live" ? "edit" : "live"));
      } else if (k === "m") {
        e.preventDefault();
        void applyMaster();
      } else if (k === "1") {
        e.preventDefault();
        toggleStagedMasterKey("logo");
      } else if (k === "2") {
        e.preventDefault();
        toggleStagedMasterKey("live");
      } else if (k === "3") {
        e.preventDefault();
        toggleStagedMasterKey("ticker");
      } else if (k === "4") {
        e.preventDefault();
        toggleStagedMasterKey("weather");
      } else if (k === "5") {
        e.preventDefault();
        void activateAllBranding();
      } else if (k === "0") {
        e.preventDefault();
        void toggleMasterMute();
      } else if (e.key === "?") {
        e.preventDefault();
        setHelpOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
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
  const outputUrl = `${window.location.origin}/output?session=${encodeURIComponent(rundown.id)}`;

  const masterLayerItems = [
    { key: "1", id: "logo" as const, label: master.broadcastTemplate === "liputan7" ? "Logo Program" : "Logo", pvw: master.broadcastTemplate === "liputan7" ? stagedMaster.showProgramLogo : stagedMaster.showLogo, pgm: master.broadcastTemplate === "liputan7" ? master.showProgramLogo : master.showLogo },
    { key: "2", id: "live" as const, label: "Badge LIVE", pvw: stagedMaster.showLiveBadge, pgm: master.showLiveBadge },
    { key: "3", id: "ticker" as const, label: "Ticker", pvw: stagedMaster.showTicker, pgm: master.showTicker },
    { key: "4", id: "weather" as const, label: "Cuaca", pvw: stagedMaster.showWeather, pgm: master.showWeather }
  ];

  return (
    <div className="sc-root">
      {/* Top Broadcast Console Bar */}
      <header className={`sc-header ${isOnAir ? "is-on-air" : ""}`}>
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBackToSessions}
            className="h-8 px-2 rounded hover:bg-white/[0.07] text-[#94A3B8] hover:text-white inline-flex items-center gap-1 font-semibold text-[12.5px] shrink-0 transition-colors"
            title="Kembali ke Daftar Sesi Rundown"
          >
            <ChevronLeft size={15} />
            <span>Sesi</span>
          </button>
          <span className="text-white/20 hidden sm:inline">/</span>
          <div className="hidden sm:flex items-baseline gap-2 min-w-0">
            <span className="font-bold text-[13px] text-white truncate max-w-[180px] lg:max-w-[260px]">
              {rundown.programName}
            </span>
            <span className="text-[11.5px] text-[#64748B] truncate hidden xl:inline max-w-[200px]">
              {rundown.title}
            </span>
          </div>
        </div>

        <nav aria-label="Navigasi konsol" className="flex items-center gap-1 h-full shrink-0">
          {(
            [
              { id: "kontrol", label: "Kontrol" },
              { id: "rundown", label: "Rundown" },
              { id: "settings", label: "Pengaturan" }
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`h-full px-3.5 text-[12.5px] font-semibold border-b-2 transition-colors ${
                  active
                    ? "border-white text-white bg-white/[0.04]"
                    : "border-transparent text-[#8B95A5] hover:text-white"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`sc-mono h-7 px-2.5 rounded text-[11px] font-bold tracking-wider inline-flex items-center ${
              isOnAir
                ? "bg-[#DC2626] text-white"
                : "bg-white/[0.05] text-[#94A3B8] border border-white/10"
            }`}
          >
            {isOnAir ? "ON AIR" : "STANDBY"}
          </span>

          <button
            type="button"
            onClick={async () => {
              await onCopyOutputUrl(rundown.id);
              setCopiedUrl(true);
              setTimeout(() => setCopiedUrl(false), 1800);
            }}
            title={`Salin URL Output sesi ini: ${outputUrl}`}
            className="h-7 px-2.5 rounded bg-[#161A23] hover:bg-[#1E2430] border border-white/10 text-[11.5px] font-medium text-[#CBD5E1] hover:text-white inline-flex items-center gap-1.5 transition-colors"
          >
            <Tv size={12} className={live.overlayClientsCount > 0 ? "text-[#22C55E]" : "text-[#64748B]"} />
            <span className="sc-mono hidden sm:inline">
              {copiedUrl ? "Disalin!" : `Output (${live.overlayClientsCount})`}
            </span>
          </button>

          <span className="sc-mono text-[12.5px] font-bold text-[#E2E8F0] hidden lg:inline">
            {clock} <span className="text-[10px] text-[#64748B]">WIB</span>
          </span>
        </div>
      </header>

      {/* TAB 1: KONTROL */}
      {tab === "kontrol" && (
        <main className="flex-1 min-h-0 flex flex-col gap-2.5 p-2.5 sm:p-3 overflow-y-auto lg:overflow-hidden">
          {/* UPPER DECK: Dual 16:9 Monitors + Center Transition Switcher */}
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_172px_minmax(0,1fr)] gap-2.5 items-stretch shrink-0">
            <div className="min-w-0 flex flex-col justify-center">
              <div className="w-full max-w-[600px] mx-auto">
                <StudioMonitor
                  kind="preview"
                  type={previewGraphic?.templateType || null}
                  fields={effectivePreviewFields}
                  master={stagedMaster}
                  canvasBackdrop={canvasBackdrop}
                  statusText={isSameCueOnAir ? "Sama dgn Program" : "Siap Tayang"}
                />
              </div>
            </div>

            {/* Center Transition Deck */}
            <section
              aria-label="Kontrol tayangan utama"
              className="sc-panel p-2.5 flex flex-col justify-between gap-2"
            >
              <div className="grid grid-cols-3 lg:grid-cols-1 gap-1.5">
                <button
                  type="button"
                  disabled={!previewGraphic || isSameCueOnAir}
                  onClick={() => void handleTake()}
                  className={`h-12 lg:h-14 rounded font-bold text-[13.5px] flex flex-col items-center justify-center leading-tight transition-colors ${
                    isSameCueOnAir
                      ? "bg-[#12261A] border border-[#16A34A]/50 text-[#86EFAC]"
                      : "bg-[#16A34A] hover:bg-[#15803D] text-white"
                  } ${flashedKey === "TAKE" ? "sc-flashed" : ""}`}
                >
                  <span>{isSameCueOnAir ? "SUDAH LIVE" : "TAKE"}</span>
                  <span className="sc-mono text-[10px] font-medium opacity-85">
                    {isSameCueOnAir ? "Sama dgn PGM" : "Space"}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!isOnAir || isSameCueOnAir}
                  onClick={() => void handleUpdateLive()}
                  className={`h-12 lg:h-10 rounded border font-bold text-[12px] flex items-center justify-center gap-2 transition-colors ${
                    hasCueDiffOnAir
                      ? "bg-[#D97706] border-[#F59E0B] text-white hover:bg-[#B45309]"
                      : "bg-[#161A23] border-white/10 text-[#F59E0B] hover:bg-[#1F2532]"
                  } ${flashedKey === "UPDATE" ? "sc-flashed" : ""}`}
                >
                  <span>UPDATE</span>
                  <span className="sc-mono text-[10px] opacity-75">U</span>
                </button>

                <button
                  type="button"
                  disabled={!isOnAir}
                  onClick={() => void handleClear()}
                  className={`h-12 lg:h-10 rounded border border-[#DC2626]/60 bg-[#161A23] hover:bg-[#DC2626]/15 text-[#F87171] font-bold text-[12px] flex items-center justify-center gap-2 transition-colors ${
                    flashedKey === "CLEAR" ? "sc-flashed" : ""
                  }`}
                >
                  <span>CLEAR</span>
                  <span className="sc-mono text-[10px] opacity-75">Esc</span>
                </button>
              </div>

              <div className="border-t border-white/[0.07] pt-2 grid grid-cols-2 lg:grid-cols-1 gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleClearAll(false)}
                  className="h-8 rounded bg-[#181C25] hover:bg-[#222836] border border-white/10 text-[#CBD5E1] font-semibold text-[11px] transition-colors"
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
                  className="relative overflow-hidden h-8 rounded bg-[#211215] hover:bg-[#31161A] border border-[#991B1B] text-[#FCA5A5] font-semibold text-[11px] transition-colors"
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

              {/* Utility Bar: Batal + Perbesar Kontrol (CG/Master) + Help */}
              <div className="flex items-center justify-between gap-1 pt-1 border-t border-white/[0.07]">
                <button
                  type="button"
                  disabled={fieldHistory.length === 0}
                  onClick={handleUndoPreview}
                  title="Batalkan edit Preview (Ctrl+Z)"
                  className="h-7 flex-1 rounded hover:bg-white/[0.07] text-[#94A3B8] hover:text-white inline-flex items-center justify-center gap-1 text-[11px] disabled:opacity-35"
                >
                  <Undo2 size={12} />
                  <span>Batal</span>
                </button>

                <button
                  type="button"
                  onClick={() => setKontrolMode((m) => (m === "live" ? "edit" : "live"))}
                  title="Perbesar Tombol Kontrol CG / Master (E)"
                  aria-label="Perbesar tombol kontrol"
                  className={`h-7 px-2 rounded inline-flex items-center justify-center transition-colors ${
                    kontrolMode === "live"
                      ? "bg-[#E5E7EB] text-[#0A0C10]"
                      : "hover:bg-white/[0.07] text-[#94A3B8] hover:text-white"
                  }`}
                >
                  {kontrolMode === "live" ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                </button>

                <button
                  type="button"
                  onClick={() => setHelpOpen(true)}
                  title="Pintasan Keyboard (?)"
                  className="h-7 px-2 rounded hover:bg-white/[0.07] text-[#94A3B8] hover:text-white inline-flex items-center justify-center"
                >
                  <HelpCircle size={13} />
                </button>
              </div>
            </section>

            <div className="min-w-0 flex flex-col justify-center">
              <div className="w-full max-w-[600px] mx-auto">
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
                  statusText={
                    isOnAir
                      ? `ON AIR · ${formatElapsed(live.lastActionAt)}`
                      : "STANDBY"
                  }
                />
              </div>
            </div>
          </div>

          {/* LOWER DECK */}
          {kontrolMode === "live" ? (
            /* ENLARGED LIVE PAD DECK (Default: Kontrol CG — Headline, Topik, Lokasi, Detail, SOT, Anchor, Reporter — with Switch to Master!) */
            <div className="flex-1 min-h-[250px] grid grid-cols-1 lg:grid-cols-[310px_1fr] gap-2.5 lg:overflow-hidden">
              {/* Story Queue */}
              <aside className="sc-panel flex flex-col min-h-0 overflow-hidden">
                <div className="sc-panel-head">
                  <span className="font-semibold text-[12px] text-white">
                    Daftar Berita ({rundown.items.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setKontrolMode("edit")}
                    className="text-[11px] font-semibold text-[#94A3B8] hover:text-white"
                  >
                    Buka Editor
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto p-1.5 flex flex-col gap-0.5">
                  {rundown.items.map((story, idx) => {
                    const isCurrent = story.id === activeStory?.id;
                    const storyOnAir = story.graphics.some((g) => g.id === live.onAirGraphicId);
                    return (
                      <React.Fragment key={story.id}>
                        <button
                          type="button"
                          onClick={() => selectStory(story.id)}
                          className={`w-full px-2.5 py-2 rounded text-left flex items-center gap-2 transition-colors ${
                            isCurrent
                              ? "bg-[#1C222E] text-white border border-white/20"
                              : "bg-transparent text-[#CBD5E1] hover:bg-white/[0.04] border border-transparent"
                          }`}
                        >
                          <span className="sc-mono text-[11px] font-bold text-[#64748B] w-5 shrink-0">
                            {idx + 1}
                          </span>
                          <span className="flex-1 text-[12px] font-semibold truncate">{story.title}</span>
                          {storyOnAir && (
                            <span className="sc-mono text-[9.5px] font-bold text-[#EF4444]">LIVE</span>
                          )}
                        </button>
                        {isCurrent &&
                          story.graphics
                            .filter((g) => g.templateType === "SOT")
                            .map((sot, sIdx) => (
                              <button
                                key={sot.id}
                                type="button"
                                onClick={() => selectCue(sot)}
                                className={`ml-6 mr-1 px-2.5 py-1.5 rounded text-left text-[11.5px] flex items-center justify-between gap-2 ${
                                  selectedGraphicId === sot.id && presetMode === "cue"
                                    ? "bg-[#1C222E] text-white"
                                    : "text-[#8B95A5] hover:bg-white/[0.04] hover:text-white"
                                }`}
                              >
                                <span className="truncate">
                                  SOT {sIdx + 1} · {sot.draftFields.name || sot.draftFields.headline || "Narasumber"}
                                </span>
                                <span className="sc-mono text-[10px] text-[#64748B]">
                                  {sIdx === 0 ? "K" : "PgDn"}
                                </span>
                              </button>
                            ))}
                      </React.Fragment>
                    );
                  })}
                </div>
              </aside>

              {/* Big Tactile Pad Deck with CG / Master Switch */}
              <section className="sc-panel p-3 flex flex-col gap-3 min-h-0 overflow-y-auto">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-[13px] text-white">Mode Fokus Live</span>
                    <div className="inline-flex bg-[#0A0C10] border border-white/10 rounded p-0.5">
                      <button
                        type="button"
                        onClick={() => onChangeEnlargedPadMode("cg")}
                        className={`h-7 px-3 rounded text-[11.5px] font-semibold transition-colors ${
                          enlargedPadMode === "cg"
                            ? "bg-[#E5E7EB] text-[#0A0C10]"
                            : "text-[#8B95A5] hover:text-white"
                        }`}
                      >
                        Kontrol CG (Headline, Topik, SOT)
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeEnlargedPadMode("master")}
                        className={`h-7 px-3 rounded text-[11.5px] font-semibold transition-colors ${
                          enlargedPadMode === "master"
                            ? "bg-[#E5E7EB] text-[#0A0C10]"
                            : "text-[#8B95A5] hover:text-white"
                        }`}
                      >
                        Overlay Master (1–5, 0)
                      </button>
                    </div>
                  </div>

                  {enlargedPadMode === "master" ? (
                    <button
                      type="button"
                      onClick={() => void applyMaster()}
                      className={`h-8 px-4 rounded font-bold text-[12px] transition-colors ${
                        hasMasterDiff
                          ? "bg-[#D97706] hover:bg-[#B45309] text-white"
                          : "bg-[#E5E7EB] hover:bg-white text-[#0A0C10]"
                      }`}
                    >
                      Apply Master (M)
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleResetPreview}
                      className="h-8 px-3 rounded bg-[#181C25] hover:bg-[#222836] border border-white/10 text-[#CBD5E1] text-[11.5px] font-semibold inline-flex items-center gap-1.5"
                    >
                      <RotateCcw size={12} />
                      <span>Reset Cue (R)</span>
                    </button>
                  )}
                </div>

                {enlargedPadMode === "cg" ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 flex-1">
                    {/* Headline Saja */}
                    <button
                      type="button"
                      onClick={stageCleanHeadline}
                      className={`sc-pad ${presetMode === "cue" && !isSotSelected && !isKickerOn && !isLocationOn && !isDetailOn ? "is-active" : ""} ${flashedKey === "H" ? "sc-flashed" : ""}`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="sc-mono text-[22px] font-bold text-white">H</span>
                        <span className="sc-mono text-[10px] font-bold text-[#94A3B8]">BERSIH</span>
                      </div>
                      <div>
                        <div className="font-bold text-[13.5px] text-white">Headline Saja</div>
                        <div className="text-[11px] text-[#8B95A5] truncate">
                          {effectivePreviewFields?.headline || "Tanpa topik/lokasi/detail"}
                        </div>
                      </div>
                    </button>

                    {/* Topik / Kicker */}
                    <button
                      type="button"
                      onClick={toggleKicker}
                      className={`sc-pad ${isKickerOn ? "is-active" : ""} ${flashedKey === "T" ? "sc-flashed" : ""}`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="sc-mono text-[22px] font-bold text-white">T</span>
                        <span className={`sc-mono text-[10.5px] font-bold ${isKickerOn ? "text-[#22C55E]" : "text-[#64748B]"}`}>
                          {isKickerOn ? "ON" : "OFF"}
                        </span>
                      </div>
                      <div>
                        <div className="font-bold text-[13.5px] text-white">Topik / Kicker</div>
                        <div className="text-[11px] text-[#8B95A5] truncate">
                          {effectivePreviewFields?.kicker || "Kosong"}
                        </div>
                      </div>
                    </button>

                    {/* Lokasi */}
                    <button
                      type="button"
                      onClick={toggleLocation}
                      className={`sc-pad ${isLocationOn ? "is-active" : ""} ${flashedKey === "L" ? "sc-flashed" : ""}`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="sc-mono text-[22px] font-bold text-white">L</span>
                        <span className={`sc-mono text-[10.5px] font-bold ${isLocationOn ? "text-[#22C55E]" : "text-[#64748B]"}`}>
                          {isLocationOn ? "ON" : "OFF"}
                        </span>
                      </div>
                      <div>
                        <div className="font-bold text-[13.5px] text-white">Lokasi</div>
                        <div className="text-[11px] text-[#8B95A5] truncate">
                          {effectivePreviewFields?.location || "Kosong"}
                        </div>
                      </div>
                    </button>

                    {/* Detail / Subline */}
                    <button
                      type="button"
                      onClick={toggleDetail}
                      className={`sc-pad ${isDetailOn ? "is-active" : ""} ${flashedKey === "D" ? "sc-flashed" : ""}`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="sc-mono text-[22px] font-bold text-white">D</span>
                        <span className={`sc-mono text-[10.5px] font-bold ${isDetailOn ? "text-[#22C55E]" : "text-[#64748B]"}`}>
                          {isDetailOn ? "ON" : "OFF"}
                        </span>
                      </div>
                      <div>
                        <div className="font-bold text-[13.5px] text-white">Detail / Subline</div>
                        <div className="text-[11px] text-[#8B95A5] truncate">
                          {effectivePreviewFields?.subline || "Kosong"}
                        </div>
                      </div>
                    </button>

                    {/* SOT */}
                    <button
                      type="button"
                      onClick={() => stageSot()}
                      className={`sc-pad ${isSotSelected ? "is-active" : ""} ${flashedKey === "K" ? "sc-flashed" : ""}`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="sc-mono text-[22px] font-bold text-white">K</span>
                        <span className="sc-mono text-[10.5px] font-bold text-[#94A3B8]">
                          {sotCues.length} SOT
                        </span>
                      </div>
                      <div>
                        <div className="font-bold text-[13.5px] text-white">SOT Narasumber</div>
                        <div className="text-[11px] text-[#8B95A5] truncate">
                          {sotCues[0]?.draftFields.name || "Tidak ada SOT di berita ini"}
                        </div>
                      </div>
                    </button>

                    {/* SOT Prev / Next */}
                    <div className="sc-pad !p-2.5 !justify-between">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">Navigasi SOT</span>
                        <span className="sc-mono text-[10px] text-[#64748B]">PgUp/PgDn</span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 flex-1 items-end">
                        <button
                          type="button"
                          disabled={sotCues.length < 2}
                          onClick={() => stageSot(-1)}
                          className="h-10 rounded bg-[#161A23] hover:bg-[#222836] border border-white/10 text-white font-semibold text-[12px] inline-flex items-center justify-center gap-1 disabled:opacity-35"
                        >
                          <ChevronLeft size={14} /> Prev
                        </button>
                        <button
                          type="button"
                          disabled={sotCues.length < 2}
                          onClick={() => stageSot(1)}
                          className="h-10 rounded bg-[#161A23] hover:bg-[#222836] border border-white/10 text-white font-semibold text-[12px] inline-flex items-center justify-center gap-1 disabled:opacity-35"
                        >
                          Next <ChevronRight size={14} />
                        </button>
                      </div>
                    </div>

                    {/* News Anchor */}
                    <button
                      type="button"
                      onClick={() => {
                        flashKey("P");
                        setPresetMode((m) => (m === "anchor" ? "cue" : "anchor"));
                      }}
                      className={`sc-pad ${presetMode === "anchor" ? "is-active" : ""} ${flashedKey === "P" ? "sc-flashed" : ""}`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="sc-mono text-[22px] font-bold text-white">P</span>
                        <span className={`sc-mono text-[10.5px] font-bold ${presetMode === "anchor" ? "text-[#22C55E]" : "text-[#64748B]"}`}>
                          {presetMode === "anchor" ? "STAGED" : "PRESET"}
                        </span>
                      </div>
                      <div>
                        <div className="font-bold text-[13.5px] text-white">News Anchor</div>
                        <div className="text-[11px] text-[#8B95A5] truncate">
                          {anchorDefaults.name || "Atur di Pengaturan"}
                        </div>
                      </div>
                    </button>

                    {/* Field Reporter */}
                    <button
                      type="button"
                      onClick={() => {
                        flashKey("O");
                        setPresetMode((m) => (m === "reporter" ? "cue" : "reporter"));
                      }}
                      className={`sc-pad ${presetMode === "reporter" ? "is-active" : ""} ${flashedKey === "O" ? "sc-flashed" : ""}`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="sc-mono text-[22px] font-bold text-white">O</span>
                        <span className={`sc-mono text-[10.5px] font-bold ${presetMode === "reporter" ? "text-[#22C55E]" : "text-[#64748B]"}`}>
                          {presetMode === "reporter" ? "STAGED" : "PRESET"}
                        </span>
                      </div>
                      <div>
                        <div className="font-bold text-[13.5px] text-white">Reporter Lapangan</div>
                        <div className="text-[11px] text-[#8B95A5] truncate">
                          {reporterDefaults.name || "Atur di Pengaturan"}
                        </div>
                      </div>
                    </button>
                  </div>
                ) : (
                  /* Enlarged Master Overlay Pads */
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 flex-1">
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
                            <span className="sc-mono text-[22px] font-bold text-white">{layer.key}</span>
                            <span className={`sc-mono text-[10px] font-bold ${layer.pvw ? "text-[#22C55E]" : "text-[#64748B]"}`}>
                              {layer.pvw ? "PVW ON" : "PVW OFF"}
                            </span>
                          </div>
                          <div className="font-bold text-[13px] text-white">{layer.label}</div>
                          <div className={`sc-mono text-[10px] font-bold ${layer.pgm ? "text-[#EF4444]" : "text-[#64748B]"}`}>
                            {layer.pgm ? "PGM ON" : "PGM OFF"}
                          </div>
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() => void activateAllBranding()}
                      className={`sc-pad is-accent ${flashedKey === "M_5" ? "sc-flashed" : ""}`}
                    >
                      <span className="sc-mono text-[22px] font-bold text-white">5</span>
                      <div className="font-bold text-[13px] text-white">All Branding</div>
                      <div className="sc-mono text-[10px] font-bold text-[#94A3B8]">LANGSUNG ON</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => void toggleMasterMute()}
                      className={`sc-pad ${masterMuted ? "is-danger" : ""} ${flashedKey === "M_0" ? "sc-flashed" : ""}`}
                    >
                      <span className="sc-mono text-[22px] font-bold text-[#F87171]">0</span>
                      <div className="font-bold text-[13px] text-white">Master Out</div>
                      <div className="sc-mono text-[10px] font-bold text-[#F87171]">
                        {masterMuted ? "MUTED" : "AKTIF"}
                      </div>
                    </button>
                  </div>
                )}
              </section>
            </div>
          ) : (
            /* NORMAL 3-COLUMN CONSOLE DECK */
            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(240px,0.95fr)_minmax(380px,1.5fr)_minmax(270px,0.95fr)] gap-2.5 lg:overflow-hidden">
              {/* COL 1: Daftar Berita */}
              <aside className="sc-panel flex flex-col min-h-[220px] lg:min-h-0 overflow-hidden">
                <div className="sc-panel-head">
                  <span className="font-semibold text-[12px] text-white">
                    Daftar Berita ({rundown.items.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setTab("rundown")}
                    className="text-[11px] font-semibold text-[#94A3B8] hover:text-white"
                  >
                    Kelola Rundown
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-1.5 flex flex-col gap-0.5">
                  {rundown.items.length === 0 ? (
                    <div className="p-4 text-center text-[12px] text-[#64748B]">
                      Belum ada berita. Buka tab <b>Rundown</b> untuk menambah cerita.
                    </div>
                  ) : (
                    rundown.items.map((story, idx) => {
                      const isCurrent = story.id === activeStory?.id;
                      const storyOnAir = story.graphics.some((g) => g.id === live.onAirGraphicId);
                      return (
                        <React.Fragment key={story.id}>
                          <button
                            type="button"
                            onClick={() => selectStory(story.id)}
                            className={`w-full px-2.5 py-2 rounded text-left flex items-center gap-2 transition-colors ${
                              isCurrent
                                ? "bg-[#1C222E] text-white border border-white/20"
                                : "bg-transparent text-[#CBD5E1] hover:bg-white/[0.04] border border-transparent"
                            }`}
                          >
                            <span className="sc-mono text-[11px] font-bold text-[#64748B] w-5 shrink-0">
                              {idx + 1}
                            </span>
                            <span className="flex-1 text-[12px] font-semibold truncate">{story.title}</span>
                            {storyOnAir ? (
                              <span className="sc-mono text-[9.5px] font-bold text-[#EF4444]">LIVE</span>
                            ) : isCurrent ? (
                              <span className="sc-mono text-[9.5px] font-bold text-[#22C55E]">PVW</span>
                            ) : null}
                          </button>

                          {isCurrent &&
                            story.graphics.length > 1 &&
                            story.graphics.map((g, gIdx) => {
                              const active = presetMode === "cue" && selectedGraphicId === g.id;
                              return (
                                <button
                                  key={g.id}
                                  type="button"
                                  onClick={() => selectCue(g)}
                                  className={`ml-6 mr-1 px-2.5 py-1.5 rounded text-left text-[11.5px] flex items-center justify-between gap-2 ${
                                    active
                                      ? "bg-[#1C222E] text-white"
                                      : "text-[#8B95A5] hover:bg-white/[0.04] hover:text-white"
                                  }`}
                                >
                                  <span className="truncate">
                                    {g.templateType} {gIdx + 1} · {g.draftFields.name || g.draftFields.headline || "Tanpa judul"}
                                  </span>
                                  {live.onAirGraphicId === g.id && (
                                    <span className="sc-mono text-[9.5px] font-bold text-[#EF4444]">LIVE</span>
                                  )}
                                </button>
                              );
                            })}
                        </React.Fragment>
                      );
                    })
                  )}
                </div>
              </aside>

              {/* COL 2: Editor Preview */}
              <section className="sc-panel flex flex-col min-h-0 overflow-hidden">
                <div className="sc-panel-head">
                  <span className="font-semibold text-[12px] text-white">Editor Preview</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={stageCleanHeadline}
                      className="text-[11px] font-medium text-[#94A3B8] hover:text-white"
                      title="Headline saja tanpa topik/lokasi/detail (H)"
                    >
                      Headline Saja (H)
                    </button>
                    <span className="text-white/15">·</span>
                    <button
                      type="button"
                      onClick={handleResetPreview}
                      className="text-[11px] font-medium text-[#94A3B8] hover:text-white inline-flex items-center gap-1"
                      title="Kembalikan teks sesuai rundown (R)"
                    >
                      <RotateCcw size={11} />
                      <span>Reset</span>
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3">
                  {/* Quick Mode Selector */}
                  <div className="grid grid-cols-4 gap-1 p-1 rounded bg-[#0A0C10] border border-white/[0.07]">
                    <button
                      type="button"
                      onClick={() => setPresetMode("cue")}
                      className={`h-7 rounded text-[11.5px] font-semibold transition-colors ${
                        presetMode === "cue" && !isSotSelected
                          ? "bg-[#E5E7EB] text-[#0A0C10]"
                          : "text-[#8B95A5] hover:text-white"
                      }`}
                    >
                      Cue Berita
                    </button>
                    <button
                      type="button"
                      onClick={() => stageSot()}
                      className={`h-7 rounded text-[11.5px] font-semibold transition-colors ${
                        isSotSelected
                          ? "bg-[#E5E7EB] text-[#0A0C10]"
                          : "text-[#8B95A5] hover:text-white"
                      }`}
                    >
                      SOT (K)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPresetMode((m) => (m === "anchor" ? "cue" : "anchor"))}
                      className={`h-7 rounded text-[11.5px] font-semibold transition-colors ${
                        presetMode === "anchor"
                          ? "bg-[#E5E7EB] text-[#0A0C10]"
                          : "text-[#8B95A5] hover:text-white"
                      }`}
                    >
                      Anchor (P)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPresetMode((m) => (m === "reporter" ? "cue" : "reporter"))}
                      className={`h-7 rounded text-[11.5px] font-semibold transition-colors ${
                        presetMode === "reporter"
                          ? "bg-[#E5E7EB] text-[#0A0C10]"
                          : "text-[#8B95A5] hover:text-white"
                      }`}
                    >
                      Reporter (O)
                    </button>
                  </div>

                  {presetMode !== "cue" ? (
                    <div className="p-3 rounded bg-[#0D1016] border border-white/[0.08] flex flex-col gap-1.5">
                      <div className="text-[11px] uppercase tracking-wider font-bold text-[#94A3B8]">
                        {presetMode === "anchor" ? "Preset News Anchor" : "Preset Reporter Lapangan"}
                      </div>
                      <div className="text-[14px] font-bold text-white">
                        {presetMode === "anchor" ? anchorDefaults.name || "(Belum diisi)" : reporterDefaults.name || "(Belum diisi)"}
                      </div>
                      <div className="text-[12px] text-[#94A3B8]">
                        {presetMode === "anchor" ? anchorDefaults.role : `${reporterDefaults.role}${reporterDefaults.location ? ` · ${reporterDefaults.location}` : ""}`}
                      </div>
                      <p className="text-[11.5px] text-[#64748B] m-0 mt-1">
                        Tekan <b>Space / TAKE</b> untuk menayangkan preset ini, atau ubah nama default di tab <b>Pengaturan</b>.
                      </p>
                    </div>
                  ) : !activeCue ? (
                    <div className="p-4 text-center text-[12px] text-[#64748B]">
                      Pilih berita di sebelah kiri untuk mengedit Preview CG.
                    </div>
                  ) : activeCue.templateType === "CREDITS" ? (
                    <div className="flex flex-col gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-[#94A3B8] mb-1">
                          Daftar Credit (Jabatan: Nama per baris)
                        </label>
                        <textarea
                          rows={4}
                          value={stagedFields.creditList ?? ""}
                          onChange={(e) => updateField("creditList", e.target.value)}
                          onBlur={() => void persistDraftIfDirty()}
                          className="sc-input sc-mono"
                        />
                      </div>
                      <div className="grid grid-cols-[1fr_100px] gap-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-[#94A3B8] mb-1">Teks Penutup</label>
                          <input
                            value={stagedFields.closingText ?? ""}
                            onChange={(e) => updateField("closingText", e.target.value)}
                            onBlur={() => void persistDraftIfDirty()}
                            className="sc-input"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#94A3B8] mb-1">Durasi (dtk)</label>
                          <input
                            value={stagedFields.totalDuration ?? ""}
                            onChange={(e) => updateField("totalDuration", e.target.value)}
                            onBlur={() => void persistDraftIfDirty()}
                            placeholder="Auto"
                            className="sc-input sc-mono"
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2.5">
                      {activeCue.templateType === "SOT" || activeCue.templateType === "REPORTER" ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-semibold text-[#94A3B8] mb-1">Nama Narasumber / Reporter</label>
                            <input
                              value={stagedFields.name ?? ""}
                              onChange={(e) => updateField("name", e.target.value)}
                              onBlur={() => void persistDraftIfDirty()}
                              className="sc-input"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-[#94A3B8] mb-1">Jabatan / Keterangan</label>
                            <input
                              value={stagedFields.role ?? ""}
                              onChange={(e) => updateField("role", e.target.value)}
                              onBlur={() => void persistDraftIfDirty()}
                              className="sc-input"
                            />
                          </div>
                        </div>
                      ) : null}

                      <div>
                        <label className="block text-[11px] font-semibold text-[#94A3B8] mb-1">Headline</label>
                        <input
                          value={stagedFields.headline ?? ""}
                          onChange={(e) => updateField("headline", e.target.value)}
                          onBlur={() => void persistDraftIfDirty()}
                          className="sc-input font-semibold"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-semibold text-[#94A3B8]">Detail / Subline</label>
                          <button
                            type="button"
                            onClick={toggleDetail}
                            className={`sc-mono text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                              isDetailOn
                                ? "bg-[#12261A] border-[#16A34A] text-[#86EFAC]"
                                : "bg-transparent border-white/10 text-[#64748B]"
                            }`}
                          >
                            D · {isDetailOn ? "ON" : "OFF"}
                          </button>
                        </div>
                        <input
                          value={stagedFields.subline ?? ""}
                          onChange={(e) => updateField("subline", e.target.value)}
                          onBlur={() => void persistDraftIfDirty()}
                          className="sc-input"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[11px] font-semibold text-[#94A3B8]">Topik / Kicker</label>
                            <button
                              type="button"
                              onClick={toggleKicker}
                              className={`sc-mono text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                                isKickerOn
                                  ? "bg-[#12261A] border-[#16A34A] text-[#86EFAC]"
                                  : "bg-transparent border-white/10 text-[#64748B]"
                              }`}
                            >
                              T · {isKickerOn ? "ON" : "OFF"}
                            </button>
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
                            <label className="text-[11px] font-semibold text-[#94A3B8]">Lokasi</label>
                            <button
                              type="button"
                              onClick={toggleLocation}
                              className={`sc-mono text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                                isLocationOn
                                  ? "bg-[#12261A] border-[#16A34A] text-[#86EFAC]"
                                  : "bg-transparent border-white/10 text-[#64748B]"
                              }`}
                            >
                              L · {isLocationOn ? "ON" : "OFF"}
                            </button>
                          </div>
                          <input
                            value={stagedFields.location ?? ""}
                            onChange={(e) => updateField("location", e.target.value)}
                            onBlur={() => void persistDraftIfDirty()}
                            className="sc-input"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </section>

              {/* COL 3: Overlay Master & Session Output */}
              <aside className="sc-panel flex flex-col min-h-0 overflow-hidden">
                <div className="sc-panel-head">
                  <span className="font-semibold text-[12px] text-white">Overlay Master</span>
                  <button
                    type="button"
                    onClick={() => void applyMaster()}
                    className={`h-6 px-2.5 rounded text-[11px] font-bold transition-colors ${
                      hasMasterDiff
                        ? "bg-[#D97706] text-white"
                        : "bg-white/10 hover:bg-white/20 text-white"
                    }`}
                  >
                    Apply (M)
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    {masterLayerItems.map((layer) => {
                      const diff = layer.pvw !== layer.pgm;
                      return (
                        <button
                          key={layer.id}
                          type="button"
                          onClick={() => toggleStagedMasterKey(layer.id)}
                          className={`px-2.5 py-2 rounded border text-left transition-colors ${
                            diff
                              ? "bg-[#241B0C] border-[#D97706]"
                              : layer.pgm
                                ? "bg-[#12241A] border-[#16A34A]"
                                : "bg-[#0C0F15] border-white/10 hover:border-white/25"
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="sc-mono text-[11px] font-bold text-[#94A3B8]">{layer.key}</span>
                            <span className={`sc-mono text-[9.5px] font-bold ${layer.pgm ? "text-[#EF4444]" : layer.pvw ? "text-[#22C55E]" : "text-[#64748B]"}`}>
                              {layer.pgm ? "LIVE" : layer.pvw ? "STAGED" : "OFF"}
                            </span>
                          </div>
                          <div className="text-[12px] font-semibold text-white mt-0.5 truncate">{layer.label}</div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => void activateAllBranding()}
                      className="h-8 rounded bg-[#181C25] hover:bg-[#232936] border border-white/15 text-white font-semibold text-[11.5px]"
                    >
                      5 · All Branding
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleMasterMute()}
                      className={`h-8 rounded border font-semibold text-[11.5px] ${
                        masterMuted
                          ? "bg-[#2C1317] border-[#DC2626] text-[#FCA5A5]"
                          : "bg-[#181C25] hover:bg-[#232936] border-white/15 text-[#CBD5E1]"
                      }`}
                    >
                      0 · {masterMuted ? "Master In" : "Master Out"}
                    </button>
                  </div>

                  {/* Isolated Session Output URL */}
                  <div className="mt-auto pt-2 border-t border-white/[0.07] flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#64748B]">
                        Output Sesi Ini (OBS/vMix)
                      </span>
                      <span className="sc-mono text-[10px] text-[#22C55E]">
                        {live.overlayClientsCount} aktif
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <input
                        readOnly
                        value={outputUrl}
                        className="sc-input sc-mono !text-[10.5px] !py-1 !px-2 text-[#94A3B8]"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          await onCopyOutputUrl(rundown.id);
                          setCopiedUrl(true);
                          setTimeout(() => setCopiedUrl(false), 1800);
                        }}
                        title="Salin URL Output"
                        className="h-7 w-7 rounded bg-[#181C25] hover:bg-[#232936] border border-white/10 text-white inline-flex items-center justify-center shrink-0"
                      >
                        {copiedUrl ? <Check size={12} className="text-[#22C55E]" /> : <Copy size={12} />}
                      </button>
                      <a
                        href={outputUrl}
                        target="_blank"
                        rel="noreferrer"
                        title="Buka Output di tab baru"
                        className="h-7 w-7 rounded bg-[#181C25] hover:bg-[#232936] border border-white/10 text-white inline-flex items-center justify-center shrink-0 no-underline"
                      >
                        <ExternalLink size={12} />
                      </a>
                    </div>
                  </div>
                </div>
              </aside>
            </div>
          )}
        </main>
      )}

      {/* TAB 2: RUNDOWN */}
      {tab === "rundown" && (
        <div className="flex-1 min-h-0 overflow-y-auto">
          {renderRundownTab()}
        </div>
      )}

      {/* TAB 3: PENGATURAN */}
      {tab === "settings" && (
        <div className="flex-1 min-h-0 overflow-y-auto">
          {renderSettingsTab()}
        </div>
      )}

      {/* Keyboard Shortcuts Help Modal */}
      {helpOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setHelpOpen(false)}
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#11141B] border border-white/15 rounded-md overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <span className="font-bold text-[13.5px] text-white">Pintasan Keyboard Konsol</span>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                className="w-7 h-7 rounded hover:bg-white/10 text-[#94A3B8] hover:text-white inline-flex items-center justify-center"
              >
                <X size={15} />
              </button>
            </div>
            <div className="p-4 grid grid-cols-2 gap-2 text-[12px]">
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
                ["5 / 0", "All Branding / Master Out"]
              ].map(([k, desc]) => (
                <div key={k} className="flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-[#0B0D12] border border-white/[0.06]">
                  <span className="sc-mono font-bold text-white text-[11px]">{k}</span>
                  <span className="text-[#8B95A5] text-[11px] truncate">{desc}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
