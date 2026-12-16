import { useEffect, useState } from "react";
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

  // Refresh ON AIR elapsed counter every second while live
  useEffect(() => {
    if (!live.onAirGraphicId) return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [live.onAirGraphicId]);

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
    <main className="flex-1 min-h-0 flex flex-col gap-2.5 p-2.5 overflow-y-auto lg:overflow-hidden">
      {/* UPPER DECK: Dual 16:9 Broadcast Monitors + Center Switcher */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_160px_minmax(0,1fr)] gap-2.5 items-stretch shrink-0">
        <div className="min-w-0 flex flex-col justify-center">
          <div className="w-full max-w-[520px] xl:max-w-[580px] mx-auto">
            <StudioMonitor
              kind="preview"
              type={k.previewGraphic?.templateType || null}
              fields={k.effectivePreviewFields}
              master={k.stagedMaster}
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
          <div className="w-full max-w-[520px] xl:max-w-[580px] mx-auto">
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

      {/* LOWER DECK: 3-Column Broadcast Console or Enlarged Pad Deck */}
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
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[270px_1fr_280px] gap-2.5 lg:overflow-hidden">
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
      )}
    </main>
  );
}
