import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  GraphicItem,
  LiveState,
  MasterOverlayState,
  NewsAnchorDefaults,
  ReporterDefaults,
  Rundown
} from "@newscg/shared";
import {
  createFieldReporterGraphic,
  createNewsAnchorGraphic,
  defaultNewsAnchorDefaults,
  defaultReporterDefaults,
  fieldReporterGraphicId,
  newsAnchorGraphicId,
  normalizeHeadlineTopicFields,
  usesGlobalTickerTemplate
} from "@newscg/shared";
import { api, mutate } from "../../api";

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

function safeCreateAnchorGraphic(defaults: NewsAnchorDefaults): GraphicItem | null {
  if (!defaults.name?.trim()) return null;
  try {
    return createNewsAnchorGraphic(defaults);
  } catch {
    return null;
  }
}

function safeCreateReporterGraphic(defaults: ReporterDefaults): GraphicItem | null {
  if (!defaults.name?.trim()) return null;
  try {
    return createFieldReporterGraphic(defaults);
  } catch {
    return null;
  }
}

export interface MasterLayerItem {
  key: string;
  id: "logo" | "live" | "ticker" | "weather";
  label: string;
  pvw: boolean;
  pgm: boolean;
}

export interface UseKontrolStateOptions {
  rundown: Rundown;
  live: LiveState;
  master: MasterOverlayState;
  active: boolean;
  initialStoryId?: string | null;
  onStoryChange?: (storyId: string | null) => void;
  onUpdateMaster: (patch: Partial<MasterOverlayState>) => Promise<void>;
  onRefresh: () => Promise<void>;
  onLiveChange: (state: LiveState) => void;
  onToast: (msg: string) => void;
  onToggleHelp: () => void;
}

export function useKontrolState({
  rundown,
  live,
  master,
  active,
  initialStoryId,
  onStoryChange,
  onUpdateMaster,
  onRefresh,
  onLiveChange,
  onToast,
  onToggleHelp
}: UseKontrolStateOptions) {
  const [kontrolMode, setKontrolMode] = useState<"edit" | "live">("edit");
  const [flashedKey, setFlashedKey] = useState<string | null>(null);

  const [globalAnchor, setGlobalAnchor] = useState<NewsAnchorDefaults>(defaultNewsAnchorDefaults);
  const [globalReporter, setGlobalReporter] = useState<ReporterDefaults>(defaultReporterDefaults);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      api<NewsAnchorDefaults>("/api/settings/news-anchor-defaults").catch(
        () => defaultNewsAnchorDefaults
      ),
      api<ReporterDefaults>("/api/settings/reporter-defaults").catch(
        () => defaultReporterDefaults
      )
    ]).then(([a, r]) => {
      if (!mounted) return;
      setGlobalAnchor(a);
      setGlobalReporter(r);
    });
    return () => {
      mounted = false;
    };
  }, [rundown.id]);

  const [selectedStoryId, setSelectedStoryId] = useState<string>(() => {
    if (initialStoryId && rundown.items.some((i) => i.id === initialStoryId)) {
      return initialStoryId;
    }
    return rundown.items[0]?.id || "";
  });
  const [selectedGraphicId, setSelectedGraphicId] = useState<string>(() => {
    const story =
      rundown.items.find((i) => i.id === initialStoryId) || rundown.items[0];
    return story?.graphics[0]?.id || "";
  });
  const [presetMode, setPresetMode] = useState<"cue" | "anchor" | "reporter">("cue");

  const [stagedFields, setStagedFields] = useState<Record<string, string>>({});
  const [fieldHistory, setFieldHistory] = useState<Record<string, string>[]>([]);
  const isDirtyRef = useRef(false);

  const [stagedMaster, setStagedMaster] = useState<MasterOverlayState>(master);
  const [masterMuted, setMasterMuted] = useState(false);
  const savedMasterBeforeMuteRef = useRef<Partial<MasterOverlayState> | null>(null);

  const [blackoutProgress, setBlackoutProgress] = useState(0);
  const holdStartRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  // Sync external story navigation (e.g. from Rundown -> "Kirim ke Preview")
  useEffect(() => {
    if (initialStoryId && rundown.items.some((i) => i.id === initialStoryId)) {
      if (initialStoryId !== selectedStoryId) {
        const story = rundown.items.find((i) => i.id === initialStoryId)!;
        setSelectedStoryId(story.id);
        setPresetMode("cue");
        const primary =
          story.graphics.find((g) => g.templateType !== "SOT") || story.graphics[0];
        if (primary) {
          setSelectedGraphicId(primary.id);
          setStagedFields(
            normalizeHeadlineTopicFields(primary.templateType, primary.draftFields)
          );
          setFieldHistory([]);
          isDirtyRef.current = false;
        }
      }
    }
  }, [initialStoryId, rundown.items]);

  useEffect(() => {
    setStagedMaster(master);
  }, [master]);

  useEffect(() => {
    const story =
      rundown.items.find((i) => i.id === selectedStoryId) || rundown.items[0];
    if (!story) {
      setSelectedStoryId("");
      setSelectedGraphicId("");
      setStagedFields({});
      isDirtyRef.current = false;
      return;
    }
    if (story.id !== selectedStoryId) setSelectedStoryId(story.id);
    const graphic =
      story.graphics.find((g) => g.id === selectedGraphicId) || story.graphics[0];
    if (graphic && graphic.id !== selectedGraphicId) {
      setSelectedGraphicId(graphic.id);
      setPresetMode("cue");
      setStagedFields(
        normalizeHeadlineTopicFields(graphic.templateType, graphic.draftFields)
      );
      setFieldHistory([]);
      isDirtyRef.current = false;
    }
  }, [rundown, selectedStoryId, selectedGraphicId]);

  const activeStory = useMemo(
    () =>
      rundown.items.find((i) => i.id === selectedStoryId) ||
      rundown.items[0] ||
      null,
    [rundown.items, selectedStoryId]
  );

  const activeCue: GraphicItem | null = useMemo(() => {
    if (!activeStory) return null;
    return (
      activeStory.graphics.find((g) => g.id === selectedGraphicId) ||
      activeStory.graphics[0] ||
      null
    );
  }, [activeStory, selectedGraphicId]);

  const activeCueSavedJson = activeCue
    ? JSON.stringify(
        normalizeHeadlineTopicFields(activeCue.templateType, activeCue.draftFields)
      )
    : "";

  // Keep Preview in sync when cue changes or after server refresh (unless user is mid-edit)
  useEffect(() => {
    if (!activeCue || presetMode !== "cue") return;
    if (!isDirtyRef.current || Object.keys(stagedFields).length === 0) {
      setStagedFields(
        normalizeHeadlineTopicFields(activeCue.templateType, activeCue.draftFields)
      );
    }
  }, [activeCue?.id, activeCueSavedJson]);

  const anchorDefaults: NewsAnchorDefaults = useMemo(() => {
    if (rundown.newsAnchor?.name?.trim()) return rundown.newsAnchor;
    if (globalAnchor.name?.trim()) return globalAnchor;
    return rundown.newsAnchor ?? globalAnchor ?? defaultNewsAnchorDefaults;
  }, [rundown.newsAnchor, globalAnchor]);

  const reporterDefaults: ReporterDefaults = useMemo(() => {
    if (rundown.reporter?.name?.trim()) return rundown.reporter;
    if (globalReporter.name?.trim()) return globalReporter;
    return rundown.reporter ?? globalReporter ?? defaultReporterDefaults;
  }, [rundown.reporter, globalReporter]);

  const previewGraphic: GraphicItem | null = useMemo(() => {
    if (presetMode === "anchor") return safeCreateAnchorGraphic(anchorDefaults);
    if (presetMode === "reporter") return safeCreateReporterGraphic(reporterDefaults);
    return activeCue;
  }, [presetMode, anchorDefaults, reporterDefaults, activeCue]);

  const effectivePreviewFields: Record<string, string> | null = useMemo(() => {
    if (presetMode === "anchor") {
      return safeCreateAnchorGraphic(anchorDefaults)?.draftFields ?? null;
    }
    if (presetMode === "reporter") {
      return safeCreateReporterGraphic(reporterDefaults)?.draftFields ?? null;
    }
    if (!activeCue) return null;
    return normalizeHeadlineTopicFields(activeCue.templateType, stagedFields);
  }, [presetMode, anchorDefaults, reporterDefaults, activeCue, stagedFields]);

  const flashKey = useCallback((key: string) => {
    setFlashedKey(key);
    setTimeout(() => setFlashedKey((prev) => (prev === key ? null : prev)), 180);
  }, []);

  const selectStory = useCallback(
    (storyId: string) => {
      const story = rundown.items.find((i) => i.id === storyId);
      if (!story) return;
      setSelectedStoryId(story.id);
      onStoryChange?.(story.id);
      setPresetMode("cue");
      const primary =
        story.graphics.find((g) => g.templateType !== "SOT") || story.graphics[0];
      if (primary) {
        setSelectedGraphicId(primary.id);
        setStagedFields(
          normalizeHeadlineTopicFields(primary.templateType, primary.draftFields)
        );
        setFieldHistory([]);
        isDirtyRef.current = false;
      } else {
        setSelectedGraphicId("");
        setStagedFields({});
        isDirtyRef.current = false;
      }
    },
    [rundown.items, onStoryChange]
  );

  const selectCue = useCallback((graphic: GraphicItem) => {
    setSelectedGraphicId(graphic.id);
    setPresetMode("cue");
    setStagedFields(
      normalizeHeadlineTopicFields(graphic.templateType, graphic.draftFields)
    );
    setFieldHistory([]);
    isDirtyRef.current = false;
  }, []);

  const updateField = useCallback((key: string, value: string) => {
    setPresetMode("cue");
    isDirtyRef.current = true;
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
    setStagedFields(
      normalizeHeadlineTopicFields(activeCue.templateType, activeCue.draftFields)
    );
    setFieldHistory([]);
    isDirtyRef.current = false;
    flashKey("R");
  }, [activeCue, flashKey]);

  const toggleKicker = useCallback(() => {
    flashKey("T");
    setPresetMode("cue");
    isDirtyRef.current = true;
    setStagedFields((prev) => {
      setFieldHistory((h) => [...h.slice(-19), prev]);
      const currentlyOn = prev.showKicker !== "false" && Boolean(prev.kicker?.trim());
      return { ...prev, showKicker: currentlyOn ? "false" : "true" };
    });
  }, [flashKey]);

  const toggleLocation = useCallback(() => {
    flashKey("L");
    setPresetMode("cue");
    isDirtyRef.current = true;
    setStagedFields((prev) => {
      setFieldHistory((h) => [...h.slice(-19), prev]);
      const currentlyOn =
        prev.showLocation !== "false" && Boolean(prev.location?.trim());
      return { ...prev, showLocation: currentlyOn ? "false" : "true" };
    });
  }, [flashKey]);

  const toggleDetail = useCallback(() => {
    flashKey("D");
    setPresetMode("cue");
    isDirtyRef.current = true;
    setStagedFields((prev) => {
      setFieldHistory((h) => [...h.slice(-19), prev]);
      const isSub = prev.layoutStyle !== "single" && Boolean(prev.subline?.trim());
      return {
        ...prev,
        layoutStyle: isSub ? "single" : "sub",
        showDetail: isSub ? "false" : "true"
      };
    });
  }, [flashKey]);

  const stageCleanHeadline = useCallback(() => {
    flashKey("H");
    setPresetMode("cue");
    isDirtyRef.current = true;
    const headlineCue =
      activeStory?.graphics.find((g) => g.templateType === "HEADLINE") || activeCue;
    if (headlineCue && headlineCue.id !== selectedGraphicId) {
      setSelectedGraphicId(headlineCue.id);
      const base = normalizeHeadlineTopicFields(
        headlineCue.templateType,
        headlineCue.draftFields
      );
      setStagedFields({
        ...base,
        showKicker: "false",
        showLocation: "false",
        layoutStyle: "single",
        showDetail: "false"
      });
      return;
    }
    setStagedFields((prev) => {
      setFieldHistory((h) => [...h.slice(-19), prev]);
      return {
        ...prev,
        showKicker: "false",
        showLocation: "false",
        layoutStyle: "single",
        showDetail: "false"
      };
    });
  }, [activeStory, activeCue, selectedGraphicId, flashKey]);

  const sotCues = useMemo(
    () => (activeStory?.graphics || []).filter((g) => g.templateType === "SOT"),
    [activeStory]
  );

  const stageSot = useCallback(
    (direction?: -1 | 1) => {
      if (sotCues.length === 0) {
        onToast("Berita ini belum memiliki cue SOT.");
        return;
      }
      flashKey("K");
      const currentIdx = sotCues.findIndex((g) => g.id === selectedGraphicId);
      let nextIdx = 0;
      if (direction === 1) {
        nextIdx = currentIdx >= 0 ? (currentIdx + 1) % sotCues.length : 0;
      } else if (direction === -1) {
        nextIdx =
          currentIdx >= 0
            ? (currentIdx - 1 + sotCues.length) % sotCues.length
            : sotCues.length - 1;
      } else {
        nextIdx = currentIdx >= 0 ? currentIdx : 0;
      }
      selectCue(sotCues[nextIdx]!);
    },
    [sotCues, selectedGraphicId, selectCue, flashKey, onToast]
  );

  const saveAnchorInline = useCallback(
    async (next: NewsAnchorDefaults) => {
      try {
        await mutate(`/api/rundowns/${encodeURIComponent(rundown.id)}`, "PATCH", {
          newsAnchor: next
        });
        setGlobalAnchor(next);
        await onRefresh();
        onToast("Data News Anchor disimpan.");
      } catch (err) {
        onToast(err instanceof Error ? err.message : "Gagal menyimpan News Anchor.");
      }
    },
    [rundown.id, onRefresh, onToast]
  );

  const saveReporterInline = useCallback(
    async (next: ReporterDefaults) => {
      try {
        await mutate(`/api/rundowns/${encodeURIComponent(rundown.id)}`, "PATCH", {
          reporter: next
        });
        setGlobalReporter(next);
        await onRefresh();
        onToast("Data Reporter Lapangan disimpan.");
      } catch (err) {
        onToast(err instanceof Error ? err.message : "Gagal menyimpan Reporter.");
      }
    },
    [rundown.id, onRefresh, onToast]
  );

  const persistDraftIfDirty = useCallback(async () => {
    if (presetMode !== "cue" || !activeCue) return;
    const normalized = normalizeHeadlineTopicFields(
      activeCue.templateType,
      stagedFields
    );
    const saved = normalizeHeadlineTopicFields(
      activeCue.templateType,
      activeCue.draftFields
    );
    if (JSON.stringify(normalized) === JSON.stringify(saved)) {
      isDirtyRef.current = false;
      return;
    }
    // Guard required fields before sending PATCH
    if (
      (activeCue.templateType === "HEADLINE" || activeCue.templateType === "BREAKING") &&
      !normalized.headline?.trim()
    ) {
      return;
    }
    if (
      (activeCue.templateType === "SOT" || activeCue.templateType === "REPORTER") &&
      !normalized.name?.trim()
    ) {
      return;
    }
    if (activeCue.templateType === "CREDITS" && !normalized.creditList?.trim()) {
      return;
    }
    await mutate(`/api/graphics/${encodeURIComponent(activeCue.id)}`, "PATCH", {
      draftFields: normalized
    });
    isDirtyRef.current = false;
    void onRefresh();
  }, [presetMode, activeCue, stagedFields, onRefresh]);

  const handleTake = useCallback(async () => {
    flashKey("TAKE");
    try {
      if (presetMode === "anchor") {
        if (!anchorDefaults.name?.trim()) {
          onToast("Isi nama News Anchor terlebih dahulu sebelum TAKE.");
          return;
        }
        const res = await mutate<{ state: LiveState; error?: string }>(
          "/api/live/news-anchor",
          "POST",
          {
            action: live.onAirGraphicId === newsAnchorGraphicId ? "update" : "take",
            rundownId: rundown.id
          },
          true
        );
        if (res.error) onToast(res.error);
        if (res.state) onLiveChange(res.state);
        return;
      }
      if (presetMode === "reporter") {
        if (!reporterDefaults.name?.trim()) {
          onToast("Isi nama Reporter Lapangan terlebih dahulu sebelum TAKE.");
          return;
        }
        const res = await mutate<{ state: LiveState; error?: string }>(
          "/api/live/reporter",
          "POST",
          {
            action: live.onAirGraphicId === fieldReporterGraphicId ? "update" : "take",
            rundownId: rundown.id
          },
          true
        );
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
        ? {
            graphicId: activeCue.id,
            syncComposition: true,
            fields: effectivePreviewFields ?? undefined
          }
        : {
            graphicId: activeCue.id,
            fields: effectivePreviewFields ?? undefined
          };
      const res = await mutate<{ state: LiveState; error?: string }>(
        endpoint,
        "POST",
        payload,
        true
      );
      if (res.error) onToast(res.error);
      if (res.state) onLiveChange(res.state);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal mengirim TAKE");
    }
  }, [
    presetMode,
    anchorDefaults.name,
    reporterDefaults.name,
    activeCue,
    live.onAirGraphicId,
    rundown.id,
    effectivePreviewFields,
    persistDraftIfDirty,
    onLiveChange,
    onToast,
    flashKey
  ]);

  const handleUpdateLive = useCallback(async () => {
    flashKey("UPDATE");
    try {
      if (presetMode === "anchor") {
        if (!anchorDefaults.name?.trim()) {
          onToast("Isi nama News Anchor terlebih dahulu.");
          return;
        }
        const res = await mutate<{ state: LiveState; error?: string }>(
          "/api/live/news-anchor",
          "POST",
          { action: "update", rundownId: rundown.id },
          true
        );
        if (res.error) onToast(res.error);
        if (res.state) onLiveChange(res.state);
        return;
      }
      if (presetMode === "reporter") {
        if (!reporterDefaults.name?.trim()) {
          onToast("Isi nama Reporter Lapangan terlebih dahulu.");
          return;
        }
        const res = await mutate<{ state: LiveState; error?: string }>(
          "/api/live/reporter",
          "POST",
          { action: "update", rundownId: rundown.id },
          true
        );
        if (res.error) onToast(res.error);
        if (res.state) onLiveChange(res.state);
        return;
      }
      if (!activeCue) return;
      await persistDraftIfDirty().catch(() => {});
      const res = await mutate<{ state: LiveState; error?: string }>(
        "/api/live/update",
        "POST",
        {
          graphicId: activeCue.id,
          syncComposition: true,
          fields: effectivePreviewFields ?? undefined
        },
        true
      );
      if (res.error) onToast(res.error);
      if (res.state) onLiveChange(res.state);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal UPDATE");
    }
  }, [
    presetMode,
    anchorDefaults.name,
    reporterDefaults.name,
    activeCue,
    rundown.id,
    effectivePreviewFields,
    persistDraftIfDirty,
    onLiveChange,
    onToast,
    flashKey
  ]);

  const handleClear = useCallback(async () => {
    flashKey("CLEAR");
    try {
      const res = await mutate<{ state: LiveState; error?: string }>(
        "/api/live/clear",
        "POST",
        {},
        true
      );
      if (res.error) onToast(res.error);
      if (res.state) onLiveChange(res.state);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal CLEAR");
    }
  }, [onLiveChange, onToast, flashKey]);

  const handleClearAll = useCallback(
    async (immediate: boolean) => {
      flashKey(immediate ? "BLACKOUT" : "ALL_OUT");
      try {
        const res = await mutate<{ state: LiveState; error?: string }>(
          "/api/live/clear-all",
          "POST",
          { immediate },
          true
        );
        if (res.error) onToast(res.error);
        if (res.state) onLiveChange(res.state);
        await onRefresh();
      } catch (err) {
        onToast(err instanceof Error ? err.message : "Gagal CLEAR ALL");
      }
    },
    [onLiveChange, onRefresh, onToast, flashKey]
  );

  const toggleStagedMasterKey = useCallback(
    (control: "logo" | "live" | "ticker" | "weather") => {
      flashKey(`M_${control}`);
      setStagedMaster((prev) => {
        if (control === "logo") {
          if (prev.broadcastTemplate === "liputan7") {
            return {
              ...prev,
              showProgramLogo: !prev.showProgramLogo,
              showLogo: !prev.showProgramLogo
            };
          }
          return { ...prev, showLogo: !prev.showLogo };
        }
        if (control === "live") return { ...prev, showLiveBadge: !prev.showLiveBadge };
        if (control === "ticker") return { ...prev, showTicker: !prev.showTicker };
        return { ...prev, showWeather: !prev.showWeather };
      });
    },
    [flashKey]
  );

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
      await onUpdateMaster(
        savedMasterBeforeMuteRef.current || { showLogo: true, showTicker: true }
      );
      setMasterMuted(false);
    }
  }, [masterMuted, master, onUpdateMaster, flashKey]);

  const applyTickerQuick = useCallback(
    async (text: string) => {
      const cleaned = text.trim();
      try {
        if (usesGlobalTickerTemplate(master.broadcastTemplate)) {
          await onUpdateMaster({ tickerText: cleaned, showTicker: true });
          onToast("Ticker global diterapkan ke Program.");
          return;
        }
        const schedule = rundown.broadcastSchedule || {
          date: new Date().toISOString().slice(0, 10),
          time: "18:00",
          timezone: "WIB" as const
        };
        await mutate(`/api/rundowns/${encodeURIComponent(rundown.id)}`, "PATCH", {
          broadcastSchedule: schedule,
          ticker: {
            text: cleaned,
            forDate: schedule.date,
            speedMode: rundown.ticker?.speedMode || "auto",
            ...(rundown.ticker?.speedMode === "manual"
              ? { speed: rundown.ticker.speed }
              : {}),
            sources: rundown.ticker?.sources || []
          }
        });
        await mutate(
          "/api/live/ticker",
          "POST",
          { rundownId: rundown.id, immediate: true },
          true
        );
        if (!master.showTicker) {
          await onUpdateMaster({ showTicker: true });
        }
        await onRefresh();
        onToast("Ticker rundown diterapkan ke Program.");
      } catch (err) {
        onToast(err instanceof Error ? err.message : "Gagal menerapkan ticker.");
      }
    },
    [
      master.broadcastTemplate,
      master.showTicker,
      rundown,
      onUpdateMaster,
      onRefresh,
      onToast
    ]
  );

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

  useEffect(
    () => () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    },
    []
  );

  const navigateStory = useCallback(
    (direction: -1 | 1) => {
      if (rundown.items.length === 0) return;
      const idx = rundown.items.findIndex((i) => i.id === selectedStoryId);
      const nextIdx =
        idx < 0
          ? 0
          : Math.max(0, Math.min(rundown.items.length - 1, idx + direction));
      const nextStory = rundown.items[nextIdx];
      if (nextStory && nextStory.id !== selectedStoryId) {
        selectStory(nextStory.id);
      }
    },
    [rundown.items, selectedStoryId, selectStory]
  );

  const navigateHighlightOrLive = useCallback(
    (direction: -1 | 1) => {
      const isHighlight =
        presetMode === "cue" &&
        (activeCue?.draftFields?.headlinePresentation === "bulletin" ||
          effectivePreviewFields?.headlinePresentation === "bulletin");

      if (isHighlight && activeStory) {
        const highlightCues = activeStory.graphics.filter(
          (g) => g.draftFields?.headlinePresentation === "bulletin"
        );
        if (highlightCues.length > 0) {
          const idx = highlightCues.findIndex((g) => g.id === activeCue?.id);
          const targetIdx = idx + direction;
          if (targetIdx >= 0 && targetIdx < highlightCues.length) {
            selectCue(highlightCues[targetIdx]!);
          }
          // Never trigger live TAKE/CLEAR when on a Highlight cue
          return;
        }
      }

      if (direction === 1) {
        void handleTake();
      } else {
        void handleClear();
      }
    },
    [
      presetMode,
      activeCue,
      effectivePreviewFields?.headlinePresentation,
      activeStory,
      selectCue,
      handleTake,
      handleClear
    ]
  );

  // Capture-phase keyboard handler: ALWAYS works even when a button has white focus ring!
  useEffect(() => {
    if (!active) return;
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
        if (
          target instanceof HTMLElement &&
          (target.tagName === "BUTTON" ||
            target.getAttribute("role") === "button" ||
            target.tagName === "A")
        ) {
          target.blur();
        }
      };

      if (e.key === " " || e.key === "Enter") {
        consume();
        void handleTake();
      } else if (e.key === "ArrowUp") {
        consume();
        navigateStory(-1);
      } else if (e.key === "ArrowDown") {
        consume();
        navigateStory(1);
      } else if (e.key === "ArrowRight") {
        consume();
        navigateHighlightOrLive(1);
      } else if (e.key === "ArrowLeft") {
        consume();
        navigateHighlightOrLive(-1);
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
        onToggleHelp();
      }
    };

    // Suppress Space/Enter keyup on focused buttons so browser never fires a stray click
    const onKeyUp = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (isTextInputElement(target)) return;
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
    };
  }, [
    active,
    handleTake,
    navigateStory,
    navigateHighlightOrLive,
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
    flashKey,
    onToggleHelp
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

  const isKickerOn =
    effectivePreviewFields?.showKicker !== "false" &&
    Boolean(effectivePreviewFields?.kicker?.trim());
  const isLocationOn =
    effectivePreviewFields?.showLocation !== "false" &&
    Boolean(effectivePreviewFields?.location?.trim());
  const isDetailOn =
    effectivePreviewFields?.layoutStyle !== "single" &&
    Boolean(effectivePreviewFields?.subline?.trim());
  const isSotSelected = presetMode === "cue" && activeCue?.templateType === "SOT";

  const masterLayerItems: MasterLayerItem[] = [
    {
      key: "1",
      id: "logo",
      label: master.broadcastTemplate === "liputan7" ? "Logo Program" : "Logo",
      pvw: Boolean(
        master.broadcastTemplate === "liputan7"
          ? stagedMaster.showProgramLogo
          : stagedMaster.showLogo
      ),
      pgm: Boolean(
        master.broadcastTemplate === "liputan7"
          ? master.showProgramLogo
          : master.showLogo
      )
    },
    {
      key: "2",
      id: "live",
      label: "Live Badge",
      pvw: Boolean(stagedMaster.showLiveBadge),
      pgm: Boolean(master.showLiveBadge)
    },
    {
      key: "3",
      id: "ticker",
      label: "Ticker",
      pvw: Boolean(stagedMaster.showTicker),
      pgm: Boolean(master.showTicker)
    },
    {
      key: "4",
      id: "weather",
      label: "Cuaca",
      pvw: Boolean(stagedMaster.showWeather),
      pgm: Boolean(master.showWeather)
    }
  ];

  return {
    kontrolMode,
    setKontrolMode,
    flashedKey,
    flashKey,
    activeStory,
    activeCue,
    selectedGraphicId,
    presetMode,
    setPresetMode,
    stagedFields,
    fieldHistory,
    stagedMaster,
    masterMuted,
    blackoutProgress,
    anchorDefaults,
    reporterDefaults,
    previewGraphic,
    effectivePreviewFields,
    sotCues,
    isOnAir,
    isSameCueOnAir,
    hasCueDiffOnAir,
    hasMasterDiff,
    isKickerOn,
    isLocationOn,
    isDetailOn,
    isSotSelected,
    masterLayerItems,
    selectStory,
    selectCue,
    updateField,
    persistDraftIfDirty,
    saveAnchorInline,
    saveReporterInline,
    handleUndoPreview,
    handleResetPreview,
    toggleKicker,
    toggleLocation,
    toggleDetail,
    stageCleanHeadline,
    stageSot,
    handleTake,
    handleUpdateLive,
    handleClear,
    handleClearAll,
    toggleStagedMasterKey,
    applyMaster,
    activateAllBranding,
    toggleMasterMute,
    applyTickerQuick,
    startBlackoutHold,
    cancelBlackoutHold
  };
}
