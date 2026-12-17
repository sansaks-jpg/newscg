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
  hasVisibleMasterLayers,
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

function areFieldsEqual(
  a: Record<string, string> | null | undefined,
  b: Record<string, string> | null | undefined
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if ((a[key] ?? "").trim() !== (b[key] ?? "").trim()) return false;
  }
  return true;
}

function hasMasterLayerDiff(a: MasterOverlayState, b: MasterOverlayState): boolean {
  return (
    a.showLogo !== b.showLogo ||
    a.showProgramLogo !== b.showProgramLogo ||
    a.showLiveBadge !== b.showLiveBadge ||
    a.showTicker !== b.showTicker ||
    a.showWeather !== b.showWeather
  );
}

function isCreditsGraphic(
  graphic: GraphicItem | null | undefined,
  fields?: Record<string, string> | null
): boolean {
  return Boolean(
    graphic?.templateType === "CREDITS" ||
      fields?.creditList?.trim() ||
      graphic?.draftFields?.creditList?.trim()
  );
}

function prepareFieldsForLive(
  graphic: GraphicItem,
  fields: Record<string, string> | null
): Record<string, string> | undefined {
  if (!fields) return undefined;
  if (isCreditsGraphic(graphic, fields)) {
    const currentYear = new Date().getFullYear();
    return {
      ...fields,
      creditList: fields.creditList || graphic.draftFields?.creditList || "",
      closingText:
        fields.closingText?.trim() ||
        graphic.draftFields?.closingText?.trim() ||
        `PRODUKSI ${currentYear}`,
      totalDuration:
        fields.totalDuration?.trim() ||
        graphic.draftFields?.totalDuration?.trim() ||
        "30"
    };
  }
  return fields;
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
  const isUserStagingMasterRef = useRef(false);
  const [masterMuted, setMasterMuted] = useState(false);
  const savedMasterBeforeMuteRef = useRef<Partial<MasterOverlayState> | null>(null);

  const commandLockRef = useRef(false);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sotReturnRef = useRef<{
    storyId: string;
    cueId: string;
    fields: Record<string, string>;
  } | null>(null);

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
    if (!isUserStagingMasterRef.current) {
      setStagedMaster(master);
    }
  }, [master]);

  useEffect(() => {
    isUserStagingMasterRef.current = false;
    setStagedMaster(master);
  }, [rundown.id]);

  useEffect(
    () => () => {
      if (flashTimerRef.current !== null) {
        clearTimeout(flashTimerRef.current);
        flashTimerRef.current = null;
      }
    },
    []
  );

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
    if (flashTimerRef.current !== null) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => {
      flashTimerRef.current = null;
      setFlashedKey((prev) => (prev === key ? null : prev));
    }, 180);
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
    if (!stagedFields.kicker?.trim()) {
      onToast("Topik / Kicker belum diisi");
      return;
    }
    flashKey("T");
    setPresetMode("cue");
    isDirtyRef.current = true;
    setStagedFields((prev) => {
      setFieldHistory((h) => [...h.slice(-19), prev]);
      const currentlyOn = prev.showKicker !== "false" && Boolean(prev.kicker?.trim());
      return { ...prev, showKicker: currentlyOn ? "false" : "true" };
    });
  }, [stagedFields.kicker, flashKey, onToast]);

  const toggleLocation = useCallback(() => {
    if (!stagedFields.location?.trim()) {
      onToast("Data lokasi belum diisi");
      return;
    }
    flashKey("L");
    setPresetMode("cue");
    isDirtyRef.current = true;
    setStagedFields((prev) => {
      setFieldHistory((h) => [...h.slice(-19), prev]);
      const currentlyOn =
        prev.showLocation !== "false" && Boolean(prev.location?.trim());
      return { ...prev, showLocation: currentlyOn ? "false" : "true" };
    });
  }, [stagedFields.location, flashKey, onToast]);

  const toggleDetail = useCallback(() => {
    if (presetMode === "cue" && activeCue?.templateType === "SOT") {
      const headline =
        (sotReturnRef.current?.storyId === activeStory?.id
          ? activeStory?.graphics.find((g) => g.id === sotReturnRef.current?.cueId)
          : null) ||
        activeStory?.graphics.find((g) => g.templateType === "HEADLINE");
      if (!headline?.draftFields.subline?.trim()) {
        onToast("Detail headline belum diisi");
        return;
      }
      flashKey("D");
      sotReturnRef.current = null;
      const base = normalizeHeadlineTopicFields(
        headline.templateType,
        headline.draftFields
      );
      setSelectedGraphicId(headline.id);
      setPresetMode("cue");
      setStagedFields({
        ...base,
        showDetail: "true",
        layoutStyle: "sub"
      });
      setFieldHistory([]);
      isDirtyRef.current = true;
      onToast("Preview: Detail headline dipilih (Spasi untuk update)");
      return;
    }
    if (!stagedFields.subline?.trim()) {
      onToast("Detail / Subline belum diisi");
      return;
    }
    flashKey("D");
    setPresetMode("cue");
    isDirtyRef.current = true;
    setStagedFields((prev) => {
      setFieldHistory((h) => [...h.slice(-19), prev]);
      const isSub =
        prev.showDetail !== "false" &&
        prev.layoutStyle !== "single" &&
        Boolean(prev.subline?.trim());
      return {
        ...prev,
        layoutStyle: isSub ? "single" : "sub",
        showDetail: isSub ? "false" : "true"
      };
    });
  }, [presetMode, activeCue, activeStory, stagedFields.subline, flashKey, onToast]);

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
      if (direction === undefined && presetMode === "cue" && currentIdx >= 0) {
        const previous =
          sotReturnRef.current?.storyId === activeStory?.id
            ? activeStory?.graphics.find((g) => g.id === sotReturnRef.current?.cueId)
            : null;
        const targetHeadline =
          previous ||
          activeStory?.graphics.find((g) => g.templateType === "HEADLINE");
        if (!targetHeadline) {
          onToast("Headline berita ini belum tersedia.");
          return;
        }
        const targetSavedFields = normalizeHeadlineTopicFields(
          targetHeadline.templateType,
          targetHeadline.draftFields
        );
        const restoredFields =
          previous && sotReturnRef.current
            ? sotReturnRef.current.fields
            : targetSavedFields;
        sotReturnRef.current = null;
        setSelectedGraphicId(targetHeadline.id);
        setPresetMode("cue");
        setStagedFields(restoredFields);
        setFieldHistory([]);
        isDirtyRef.current = !areFieldsEqual(
          normalizeHeadlineTopicFields(targetHeadline.templateType, restoredFields),
          targetSavedFields
        );
        return;
      }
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
      const targetSot = sotCues[nextIdx]!;
      if (currentIdx < 0 && activeCue && activeStory) {
        sotReturnRef.current = {
          storyId: activeStory.id,
          cueId: activeCue.id,
          fields: { ...stagedFields }
        };
      }
      const baseSot = normalizeHeadlineTopicFields(
        targetSot.templateType,
        targetSot.draftFields
      );
      const onAirInStory = Boolean(
        live.onAirGraphicId &&
          activeStory?.graphics.some((g) => g.id === live.onAirGraphicId)
      );
      const sotReturn = sotReturnRef.current;
      const sourceFields =
        sotReturn && sotReturn.storyId === activeStory?.id
          ? sotReturn.fields
          : stagedFields;
      const inheritedLocation =
        (onAirInStory ? live.onAirSnapshot?.location : "") ||
        sourceFields.location ||
        baseSot.location ||
        "";
      const inheritedShowLocation = inheritedLocation.trim()
        ? onAirInStory && live.onAirSnapshot?.showLocation !== undefined
          ? live.onAirSnapshot.showLocation
          : sourceFields.showLocation !== "false"
            ? "true"
            : "false"
        : "false";
      const nextSotFields = {
        ...baseSot,
        location: inheritedLocation,
        showLocation: inheritedShowLocation
      };
      setSelectedGraphicId(targetSot.id);
      setPresetMode("cue");
      setStagedFields(nextSotFields);
      setFieldHistory([]);
      isDirtyRef.current = !areFieldsEqual(
        normalizeHeadlineTopicFields(targetSot.templateType, nextSotFields),
        baseSot
      );
    },
    [
      sotCues,
      selectedGraphicId,
      presetMode,
      activeStory,
      activeCue,
      stagedFields,
      live.onAirGraphicId,
      live.onAirSnapshot,
      flashKey,
      onToast
    ]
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

  const isOnAir = Boolean(live.onAirGraphicId);
  const isSameCueOnAir = Boolean(
    previewGraphic &&
      live.onAirGraphicId === previewGraphic.id &&
      areFieldsEqual(effectivePreviewFields, live.onAirSnapshot)
  );
  const hasCueDiffOnAir = Boolean(
    previewGraphic && live.onAirGraphicId === previewGraphic.id && !isSameCueOnAir
  );
  const hasMasterDiff = hasMasterLayerDiff(stagedMaster, master);

  const persistDraftIfDirty = useCallback(
    async (options?: { skipRefresh?: boolean }) => {
      if (presetMode !== "cue" || !activeCue) return;
      const normalized = normalizeHeadlineTopicFields(
        activeCue.templateType,
        stagedFields
      );
      const saved = normalizeHeadlineTopicFields(
        activeCue.templateType,
        activeCue.draftFields
      );
      if (areFieldsEqual(normalized, saved)) {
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
      if (isCreditsGraphic(activeCue, normalized) && !normalized.creditList?.trim()) {
        return;
      }
      await mutate(`/api/graphics/${encodeURIComponent(activeCue.id)}`, "PATCH", {
        draftFields: normalized
      });
      isDirtyRef.current = false;
      if (!options?.skipRefresh) {
        void onRefresh();
      }
    },
    [presetMode, activeCue, stagedFields, onRefresh]
  );

  const handleTake = useCallback(async () => {
    if (commandLockRef.current) return;
    if (isSameCueOnAir) return;
    flashKey("TAKE");
    commandLockRef.current = true;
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
        void onRefresh().catch(() => {});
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
        void onRefresh().catch(() => {});
        return;
      }
      if (!activeCue) {
        onToast("Pilih cue CG terlebih dahulu.");
        return;
      }
      await persistDraftIfDirty({ skipRefresh: true }).catch(() => {});
      const isSameOnAir = live.onAirGraphicId === activeCue.id;
      const endpoint = isSameOnAir ? "/api/live/update" : "/api/live/take";
      const payload = {
        graphicId: activeCue.id,
        syncComposition: true,
        fields: prepareFieldsForLive(activeCue, effectivePreviewFields)
      };
      const res = await mutate<{ state: LiveState; error?: string }>(
        endpoint,
        "POST",
        payload,
        true
      );
      if (res.error) onToast(res.error);
      if (res.state) onLiveChange(res.state);
      void onRefresh().catch(() => {});
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal mengirim TAKE");
    } finally {
      commandLockRef.current = false;
    }
  }, [
    isSameCueOnAir,
    presetMode,
    anchorDefaults.name,
    reporterDefaults.name,
    activeCue,
    live.onAirGraphicId,
    rundown.id,
    effectivePreviewFields,
    persistDraftIfDirty,
    onLiveChange,
    onRefresh,
    onToast,
    flashKey
  ]);

  const handleUpdateLive = useCallback(async () => {
    if (commandLockRef.current) return;
    flashKey("UPDATE");
    commandLockRef.current = true;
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
        void onRefresh().catch(() => {});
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
        void onRefresh().catch(() => {});
        return;
      }
      if (!activeCue) return;
      await persistDraftIfDirty({ skipRefresh: true }).catch(() => {});
      const res = await mutate<{ state: LiveState; error?: string }>(
        "/api/live/update",
        "POST",
        {
          graphicId: activeCue.id,
          syncComposition: true,
          fields: prepareFieldsForLive(activeCue, effectivePreviewFields)
        },
        true
      );
      if (res.error) onToast(res.error);
      if (res.state) onLiveChange(res.state);
      void onRefresh().catch(() => {});
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal UPDATE");
    } finally {
      commandLockRef.current = false;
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
    onRefresh,
    onToast,
    flashKey
  ]);

  const handleClear = useCallback(async () => {
    if (commandLockRef.current) return;
    flashKey("CLEAR");
    commandLockRef.current = true;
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
    } finally {
      commandLockRef.current = false;
    }
  }, [onLiveChange, onToast, flashKey]);

  const handleClearAll = useCallback(
    async (immediate: boolean) => {
      if (commandLockRef.current) return;
      flashKey(immediate ? "BLACKOUT" : "ALL_OUT");
      commandLockRef.current = true;
      isUserStagingMasterRef.current = false;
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
      } finally {
        commandLockRef.current = false;
      }
    },
    [onLiveChange, onRefresh, onToast, flashKey]
  );

  const toggleStagedMasterKey = useCallback(
    (control: "logo" | "live" | "ticker" | "weather") => {
      flashKey(`M_${control}`);
      setStagedMaster((prev) => {
        let next: MasterOverlayState;
        if (control === "logo") {
          const nextVal = !(prev.showLogo || prev.showProgramLogo);
          next = {
            ...prev,
            showLogo: nextVal,
            showProgramLogo: nextVal
          };
        } else if (control === "live") {
          next = { ...prev, showLiveBadge: !prev.showLiveBadge };
        } else if (control === "ticker") {
          next = { ...prev, showTicker: !prev.showTicker };
        } else {
          next = { ...prev, showWeather: !prev.showWeather };
        }
        const nextHasDiff = hasMasterLayerDiff(next, master);
        isUserStagingMasterRef.current = nextHasDiff;
        return nextHasDiff ? next : master;
      });
    },
    [flashKey, master]
  );

  const applyMaster = useCallback(async () => {
    if (commandLockRef.current || !hasMasterDiff) return;
    flashKey("M");
    commandLockRef.current = true;
    isUserStagingMasterRef.current = false;
    try {
      await onUpdateMaster({
        showLogo: stagedMaster.showLogo,
        showProgramLogo: stagedMaster.showProgramLogo,
        showLiveBadge: stagedMaster.showLiveBadge,
        showTicker: stagedMaster.showTicker,
        showWeather: stagedMaster.showWeather
      });
      setMasterMuted(false);
    } finally {
      commandLockRef.current = false;
    }
  }, [hasMasterDiff, stagedMaster, onUpdateMaster, flashKey]);

  const activateAllBranding = useCallback(async () => {
    if (commandLockRef.current) return;
    flashKey("M_5");
    commandLockRef.current = true;
    isUserStagingMasterRef.current = false;
    try {
      await onUpdateMaster({
        showLogo: true,
        showProgramLogo: true,
        showTicker: true,
        showWeather: true
      });
      setMasterMuted(false);
    } finally {
      commandLockRef.current = false;
    }
  }, [onUpdateMaster, flashKey]);

  const toggleMasterMute = useCallback(async () => {
    if (commandLockRef.current) return;
    flashKey("M_0");
    commandLockRef.current = true;
    isUserStagingMasterRef.current = false;
    try {
      if (hasVisibleMasterLayers(master)) {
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
          savedMasterBeforeMuteRef.current || {
            showLogo: true,
            showProgramLogo: true,
            showTicker: true,
            showWeather: true
          }
        );
        setMasterMuted(false);
      }
    } finally {
      commandLockRef.current = false;
    }
  }, [master, onUpdateMaster, flashKey]);

  const applyTickerQuick = useCallback(
    async (text: string) => {
      const cleaned = text.trim();
      try {
        if (usesGlobalTickerTemplate(master.broadcastTemplate)) {
          await onUpdateMaster({
            tickerText: cleaned,
            showTicker: true,
            tickerRevision: (master.tickerRevision ?? 0) + 1
          });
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
      master.tickerRevision,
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
      if (e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (isTextInputElement(target)) return;
      if (
        (target instanceof Element && target.closest('[role="dialog"]')) ||
        document.querySelector('[role="dialog"]')
      ) {
        return;
      }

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

  const isKickerOn =
    effectivePreviewFields?.showKicker !== "false" &&
    Boolean(effectivePreviewFields?.kicker?.trim());
  const isLocationOn =
    effectivePreviewFields?.showLocation !== "false" &&
    Boolean(effectivePreviewFields?.location?.trim());
  const isDetailOn =
    effectivePreviewFields?.showDetail !== "false" &&
    effectivePreviewFields?.layoutStyle !== "single" &&
    Boolean(effectivePreviewFields?.subline?.trim());
  const isSotSelected = presetMode === "cue" && activeCue?.templateType === "SOT";

  const masterLayerItems: MasterLayerItem[] = [
    {
      key: "1",
      id: "logo",
      label: master.broadcastTemplate === "liputan7" ? "Logo Program" : "Logo",
      pvw: Boolean(stagedMaster.showLogo || stagedMaster.showProgramLogo),
      pgm: Boolean(master.showLogo || master.showProgramLogo)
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
