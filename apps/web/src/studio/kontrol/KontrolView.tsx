import { useEffect, useRef, useState } from "react";
import type { LiveState, MasterOverlayState, Rundown } from "@newscg/shared";
import { useOverlayPlayback } from "../../useOverlayPlayback";
import type { CanvasBackdrop, EnlargedPadMode } from "../../uiPreferences";
import { StudioMonitor } from "../StudioMonitor";
import { useKontrolState } from "./useKontrolState";
import { SwitcherColumn } from "./SwitcherColumn";
import { StoryCueList } from "./StoryCueList";
import { PreviewEditor } from "./PreviewEditor";
import { MasterOverlayDeck } from "./MasterOverlayDeck";
import { LivePadDeck } from "./LivePadDeck";

const MONITOR_HEIGHT_KEY = "newscg-studio-monitor-height";
const LIST_WIDTH_KEY = "newscg-studio-list-width";
const DEFAULT_MONITOR_HEIGHT = 290;
const DEFAULT_LIST_WIDTH = 270;

function loadClampedNumber(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = Number(localStorage.getItem(key));
    if (Number.isFinite(raw) && raw >= min && raw <= max) return raw;
  } catch {
    // storage unavailable
  }
  return fallback;
}

function formatElapsed(sinceIso: string | null): string {
  if (!sinceIso) return "00:00";
  const sec = Math.max(0, Math.floor((Date.now() - Date.parse(sinceIso)) / 1000));
  const mm = String(Math.floor(sec / 60)).padStart(2, "0");
  const ss = String(sec % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

interface KontrolViewProps {
  rundown: Rundown;
  live: LiveState;
  master: MasterOverlayState;
  canvasBackdrop: CanvasBackdrop;
  enlargedPadMode: EnlargedPadMode;
  onChangeEnlargedPadMode: (mode: EnlargedPadMode) => void;
  initialStoryId?: string | null;
  onStoryChange?: (storyId: string | null) => void;
  onUpdateMaster: (patch: Partial<MasterOverlayState>) => Promise<void>;
  onRefresh: () => Promise<void>;
  onLiveChange: (state: LiveState) => void;
  onOpenRundownTab: () => void;
  onOpenHelp: () => void;
  onToast: (msg: string) => void;
}

export function KontrolView({
  rundown,
  live,
  master,
  canvasBackdrop,
  enlargedPadMode,
  onChangeEnlargedPadMode,
  initialStoryId,
  onStoryChange,
  onUpdateMaster,
  onRefresh,
  onLiveChange,
  onOpenRundownTab,
  onOpenHelp,
  onToast
}: KontrolViewProps) {
  const programPlayback = useOverlayPlayback({ role: "monitor", sessionId: rundown.id });
  const [, setTick] = useState(0);

  const [monitorHeight, setMonitorHeight] = useState(() =>
    loadClampedNumber(MONITOR_HEIGHT_KEY, DEFAULT_MONITOR_HEIGHT, 190, 560)
  );
  const [listWidth, setListWidth] = useState(() =>
    loadClampedNumber(LIST_WIDTH_KEY, DEFAULT_LIST_WIDTH, 180, 480)
  );
  const [draggingAxis, setDraggingAxis] = useState<"y" | "x" | null>(null);
  const containerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(MONITOR_HEIGHT_KEY, String(Math.round(monitorHeight)));
    } catch {
      // ignore
    }
  }, [monitorHeight]);

  useEffect(() => {
    try {
      localStorage.setItem(LIST_WIDTH_KEY, String(Math.round(listWidth)));
    } catch {
      // ignore
    }
  }, [listWidth]);

  // Refresh ON AIR elapsed counter every second while live
  useEffect(() => {
    if (!live.onAirGraphicId) return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [live.onAirGraphicId]);

  const startVerticalResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startY = e.clientY;
    const startHeight = monitorHeight;
    setDraggingAxis("y");

    const onMove = (ev: PointerEvent) => {
      const containerH = containerRef.current?.getBoundingClientRect().height || 800;
      const maxH = Math.max(260, Math.min(560, Math.floor(containerH * 0.65)));
      const next = Math.max(190, Math.min(maxH, startHeight + (ev.clientY - startY)));
      setMonitorHeight(next);
    };
    const onUp = () => {
      setDraggingAxis(null);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startHorizontalResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = listWidth;
    setDraggingAxis("x");

    const onMove = (ev: PointerEvent) => {
      const next = Math.max(180, Math.min(480, startWidth + (ev.clientX - startX)));
      setListWidth(next);
    };
    const onUp = () => {
      setDraggingAxis(null);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // Compute exact 16:9 monitor max-width from user-resized height (subtracting 28px tally header + borders)
  const monitorMaxWidth = Math.max(260, Math.round(((monitorHeight - 28) * 16) / 9));

  const k = useKontrolState({
    rundown,
    live,
    master,
    active: true,
    initialStoryId,
    onStoryChange,
    onUpdateMaster,
    onRefresh,
    onLiveChange,
    onToast,
    onToggleHelp: onOpenHelp
  });

  return (
    <main
      ref={containerRef}
      className={`flex-1 min-h-0 flex flex-col p-2.5 overflow-y-auto lg:overflow-hidden ${
        draggingAxis ? "select-none" : ""
      }`}
    >
      {/* UPPER DECK: Dual 16:9 Broadcast Monitors + Center Switcher */}
      <div
        className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_160px_minmax(0,1fr)] gap-2.5 items-stretch shrink-0"
        style={{ minHeight: 190 }}
      >
        <div className="min-w-0 flex flex-col justify-center">
          <div className="w-full mx-auto" style={{ maxWidth: monitorMaxWidth }}>
            <StudioMonitor
              kind="preview"
              type={k.previewGraphic?.templateType || null}
              fields={k.effectivePreviewFields}
              master={{
                ...k.stagedMaster,
                tickerText:
                  k.stagedMaster.tickerText?.trim() ||
                  master.tickerText?.trim() ||
                  "INFORMASI TERKINI • SIARAN LANGSUNG • DATA TERVERIFIKASI NEWS CG",
                tickerSpeed: k.stagedMaster.tickerSpeed ?? master.tickerSpeed ?? 85
              }}
              canvasBackdrop={canvasBackdrop}
              statusText={k.isSameCueOnAir ? "Sama dengan Program" : "Siap"}
            />
          </div>
        </div>

        <SwitcherColumn
          hasPreview={Boolean(k.previewGraphic)}
          isOnAir={k.isOnAir}
          isSameCueOnAir={k.isSameCueOnAir}
          hasCueDiffOnAir={k.hasCueDiffOnAir}
          flashedKey={k.flashedKey}
          canUndo={k.fieldHistory.length > 0}
          kontrolMode={k.kontrolMode}
          blackoutProgress={k.blackoutProgress}
          onTake={() => void k.handleTake()}
          onUpdate={() => void k.handleUpdateLive()}
          onClear={() => void k.handleClear()}
          onAllOut={() => void k.handleClearAll(false)}
          onStartBlackout={k.startBlackoutHold}
          onCancelBlackout={k.cancelBlackoutHold}
          onUndo={k.handleUndoPreview}
          onToggleMode={() => k.setKontrolMode((m) => (m === "live" ? "edit" : "live"))}
          onOpenHelp={onOpenHelp}
        />

        <div className="min-w-0 flex flex-col justify-center">
          <div className="w-full mx-auto" style={{ maxWidth: monitorMaxWidth }}>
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
              isLiveActive={k.isOnAir}
              statusText={
                k.isOnAir ? `ON AIR · ${formatElapsed(live.lastActionAt)}` : "STANDBY"
              }
            />
          </div>
        </div>
      </div>

      {/* HORIZONTAL DRAG SPLITTER (Monitor Deck <-> Control Deck) */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Ubah ukuran panel monitor dan panel kontrol"
        title="Seret atas/bawah untuk mengubah ukuran monitor (klik ganda untuk reset)"
        onPointerDown={startVerticalResize}
        onDoubleClick={() => setMonitorHeight(DEFAULT_MONITOR_HEIGHT)}
        className={`hidden lg:flex items-center justify-center h-3 shrink-0 cursor-row-resize group my-0.5 ${
          draggingAxis === "y" ? "is-dragging" : ""
        }`}
      >
        <div
          className={`w-16 h-1 rounded-full transition-colors ${
            draggingAxis === "y"
              ? "bg-[#3b82f6]"
              : "bg-[#252b37] group-hover:bg-[#4b5563]"
          }`}
        />
      </div>

      {/* LOWER DECK: 3-Column Broadcast Console (with resizable List column) or Enlarged Pad Deck */}
      {k.kontrolMode === "live" ? (
        <LivePadDeck
          items={rundown.items}
          activeStoryId={k.activeStory?.id ?? null}
          onAirGraphicId={live.onAirGraphicId}
          enlargedPadMode={enlargedPadMode}
          onChangeEnlargedPadMode={onChangeEnlargedPadMode}
          onSelectStory={k.selectStory}
          onExitLiveMode={() => k.setKontrolMode("edit")}
          presetMode={k.presetMode}
          isSotSelected={k.isSotSelected}
          isKickerOn={k.isKickerOn}
          isLocationOn={k.isLocationOn}
          isDetailOn={k.isDetailOn}
          sotCues={k.sotCues}
          flashedKey={k.flashedKey}
          masterLayerItems={k.masterLayerItems}
          hasMasterDiff={k.hasMasterDiff}
          masterMuted={k.masterMuted}
          onStageCleanHeadline={k.stageCleanHeadline}
          onToggleKicker={k.toggleKicker}
          onToggleLocation={k.toggleLocation}
          onToggleDetail={k.toggleDetail}
          onStageSot={k.stageSot}
          onToggleAnchor={() => {
            k.flashKey("P");
            k.setPresetMode((m) => (m === "anchor" ? "cue" : "anchor"));
          }}
          onToggleReporter={() => {
            k.flashKey("O");
            k.setPresetMode((m) => (m === "reporter" ? "cue" : "reporter"));
          }}
          onResetPreview={k.handleResetPreview}
          onToggleMasterLayer={k.toggleStagedMasterKey}
          onApplyMaster={() => void k.applyMaster()}
          onActivateAllBranding={() => void k.activateAllBranding()}
          onToggleMasterMute={() => void k.toggleMasterMute()}
        />
      ) : (
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-2.5 lg:gap-0 lg:overflow-hidden">
          {/* Resizable Left List Column */}
          <div
            className="sc-resizable-list w-full min-h-[200px] lg:min-h-0 flex flex-col"
            style={{ ["--sc-list-w" as string]: `${listWidth}px` }}
          >
            <StoryCueList
              items={rundown.items}
              activeStoryId={k.activeStory?.id ?? null}
              selectedGraphicId={k.selectedGraphicId}
              presetMode={k.presetMode}
              onAirGraphicId={live.onAirGraphicId}
              onSelectStory={k.selectStory}
              onSelectCue={k.selectCue}
              onOpenRundown={onOpenRundownTab}
            />
          </div>

          {/* VERTICAL DRAG SPLITTER (Daftar Berita <-> Editor Preview) */}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Ubah lebar daftar berita"
            title="Seret kiri/kanan untuk mengubah lebar daftar berita (klik ganda untuk reset)"
            onPointerDown={startHorizontalResize}
            onDoubleClick={() => setListWidth(DEFAULT_LIST_WIDTH)}
            className="hidden lg:flex items-center justify-center w-2.5 shrink-0 cursor-col-resize group"
          >
            <div
              className={`h-12 w-1 rounded-full transition-colors ${
                draggingAxis === "x"
                  ? "bg-[#3b82f6]"
                  : "bg-[#252b37] group-hover:bg-[#4b5563]"
              }`}
            />
          </div>

          {/* Editor Preview + Master Overlay */}
          <div className="flex-1 min-w-0 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px] gap-2.5 lg:overflow-hidden">
            <PreviewEditor
              activeCue={k.activeCue}
              presetMode={k.presetMode}
              stagedFields={k.stagedFields}
              anchorDefaults={k.anchorDefaults}
              reporterDefaults={k.reporterDefaults}
              isSotSelected={k.isSotSelected}
              isDetailOn={k.isDetailOn}
              isKickerOn={k.isKickerOn}
              isLocationOn={k.isLocationOn}
              onSelectCueMode={() => {
                k.setPresetMode("cue");
                const primary =
                  k.activeStory?.graphics.find((g) => g.templateType !== "SOT") ||
                  k.activeStory?.graphics[0];
                if (primary) k.selectCue(primary);
              }}
              onStageSot={() => k.stageSot()}
              onToggleAnchor={() => {
                k.flashKey("P");
                k.setPresetMode((m) => (m === "anchor" ? "cue" : "anchor"));
              }}
              onToggleReporter={() => {
                k.flashKey("O");
                k.setPresetMode((m) => (m === "reporter" ? "cue" : "reporter"));
              }}
              onCleanHeadline={k.stageCleanHeadline}
              onReset={k.handleResetPreview}
              onUpdateField={k.updateField}
              onBlurPersist={() => void k.persistDraftIfDirty()}
              onSaveAnchor={k.saveAnchorInline}
              onSaveReporter={k.saveReporterInline}
              onToggleDetail={k.toggleDetail}
              onToggleKicker={k.toggleKicker}
              onToggleLocation={k.toggleLocation}
            />

            <MasterOverlayDeck
              rundown={rundown}
              master={master}
              layers={k.masterLayerItems}
              hasMasterDiff={k.hasMasterDiff}
              masterMuted={k.masterMuted}
              flashedKey={k.flashedKey}
              onToggleLayer={k.toggleStagedMasterKey}
              onApplyMaster={() => void k.applyMaster()}
              onActivateAllBranding={() => void k.activateAllBranding()}
              onToggleMasterMute={() => void k.toggleMasterMute()}
              onApplyTicker={k.applyTickerQuick}
            />
          </div>
        </div>
      )}
    </main>
  );
}
