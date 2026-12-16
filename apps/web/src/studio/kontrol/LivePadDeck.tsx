import { ChevronLeft, ChevronRight } from "lucide-react";
import type { GraphicItem, RundownItem } from "@newscg/shared";
import type { EnlargedPadMode } from "../../uiPreferences";
import type { MasterLayerItem } from "./useKontrolState";

interface LivePadDeckProps {
  items: RundownItem[];
  activeStoryId: string | null;
  onAirGraphicId: string | null;
  enlargedPadMode: EnlargedPadMode;
  onChangeEnlargedPadMode: (mode: EnlargedPadMode) => void;
  onSelectStory: (storyId: string) => void;
  onExitLiveMode: () => void;
  presetMode: "cue" | "anchor" | "reporter";
  isSotSelected: boolean;
  isKickerOn: boolean;
  isLocationOn: boolean;
  isDetailOn: boolean;
  sotCues: GraphicItem[];
  flashedKey: string | null;
  masterLayerItems: MasterLayerItem[];
  hasMasterDiff: boolean;
  masterMuted: boolean;
  onStageCleanHeadline: () => void;
  onToggleKicker: () => void;
  onToggleLocation: () => void;
  onToggleDetail: () => void;
  onStageSot: (dir?: -1 | 1) => void;
  onToggleAnchor: () => void;
  onToggleReporter: () => void;
  onResetPreview: () => void;
  onToggleMasterLayer: (id: MasterLayerItem["id"]) => void;
  onApplyMaster: () => void;
  onActivateAllBranding: () => void;
  onToggleMasterMute: () => void;
}

export function LivePadDeck({
  items,
  activeStoryId,
  onAirGraphicId,
  enlargedPadMode,
  onChangeEnlargedPadMode,
  onSelectStory,
  onExitLiveMode,
  presetMode,
  isSotSelected,
  isKickerOn,
  isLocationOn,
  isDetailOn,
  sotCues,
  flashedKey,
  masterLayerItems,
  hasMasterDiff,
  masterMuted,
  onStageCleanHeadline,
  onToggleKicker,
  onToggleLocation,
  onToggleDetail,
  onStageSot,
  onToggleAnchor,
  onToggleReporter,
  onResetPreview,
  onToggleMasterLayer,
  onApplyMaster,
  onActivateAllBranding,
  onToggleMasterMute
}: LivePadDeckProps) {
  return (
    <div className="flex-1 min-h-[240px] grid grid-cols-1 lg:grid-cols-[270px_1fr] gap-2 lg:overflow-hidden">
      <aside className="sc-panel flex flex-col min-h-0 overflow-hidden">
        <div className="sc-panel-head">
          <span className="font-semibold text-[12px] text-white">
            Daftar Berita ({items.length})
          </span>
          <button
            type="button"
            onClick={onExitLiveMode}
            className="text-[11.5px] font-semibold text-[#60a5fa] hover:text-[#93c5fd]"
          >
            Mode Editor
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-1.5 flex flex-col gap-0.5">
          {items.map((story, idx) => {
            const isCurrent = story.id === activeStoryId;
            const storyOnAir = story.graphics.some((g) => g.id === onAirGraphicId);
            return (
              <button
                key={story.id}
                type="button"
                onClick={() => onSelectStory(story.id)}
                className={`w-full px-2.5 py-2 rounded text-left flex items-center gap-2 ${
                  isCurrent
                    ? "bg-[#1d2a44] text-white border border-[#2c4270]"
                    : "text-[#d1d5db] hover:bg-[#1c222e] border border-transparent"
                }`}
              >
                <span className="sc-mono text-[11px] text-[#6b7280] w-4 shrink-0">
                  {idx + 1}
                </span>
                <span className="flex-1 text-[12px] font-medium truncate">
                  {story.title}
                </span>
                {storyOnAir && (
                  <span className="w-2 h-2 rounded-full bg-[#dc2626] shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      </aside>

      <section className="sc-panel p-3 flex flex-col gap-2.5 min-h-0 overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex bg-[#0b0e14] border border-[#252b37] rounded p-0.5">
            <button
              type="button"
              onClick={() => onChangeEnlargedPadMode("cg")}
              className={`h-7 px-3 rounded text-[12px] font-semibold ${
                enlargedPadMode === "cg"
                  ? "bg-[#2563eb] text-white"
                  : "text-[#8b95a5] hover:text-white"
              }`}
            >
              Kontrol CG
            </button>
            <button
              type="button"
              onClick={() => onChangeEnlargedPadMode("master")}
              className={`h-7 px-3 rounded text-[12px] font-semibold ${
                enlargedPadMode === "master"
                  ? "bg-[#2563eb] text-white"
                  : "text-[#8b95a5] hover:text-white"
              }`}
            >
              Overlay Master
            </button>
          </div>

          {enlargedPadMode === "master" && (
            <button
              type="button"
              onClick={onApplyMaster}
              className={`h-7 px-3.5 rounded font-semibold text-[12px] ${
                hasMasterDiff ? "bg-[#d97706] text-white" : "bg-[#2563eb] text-white"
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
              onClick={onStageCleanHeadline}
              className={`sc-pad ${
                presetMode === "cue" &&
                !isSotSelected &&
                !isKickerOn &&
                !isLocationOn &&
                !isDetailOn
                  ? "is-active"
                  : ""
              } ${flashedKey === "H" ? "sc-flashed" : ""}`}
            >
              <span className="sc-mono text-[20px] font-bold text-white">H</span>
              <span className="font-bold text-[13px] text-white">Headline</span>
            </button>

            <button
              type="button"
              onClick={onToggleKicker}
              className={`sc-pad ${isKickerOn ? "is-active" : ""} ${
                flashedKey === "T" ? "sc-flashed" : ""
              }`}
            >
              <div className="flex items-center justify-between w-full">
                <span className="sc-mono text-[20px] font-bold text-white">T</span>
                <span
                  className={`sc-mono text-[11px] font-bold ${
                    isKickerOn ? "text-[#22c55e]" : "text-[#606a7a]"
                  }`}
                >
                  {isKickerOn ? "ON" : "OFF"}
                </span>
              </div>
              <span className="font-bold text-[13px] text-white">Topik</span>
            </button>

            <button
              type="button"
              onClick={onToggleLocation}
              className={`sc-pad ${isLocationOn ? "is-active" : ""} ${
                flashedKey === "L" ? "sc-flashed" : ""
              }`}
            >
              <div className="flex items-center justify-between w-full">
                <span className="sc-mono text-[20px] font-bold text-white">L</span>
                <span
                  className={`sc-mono text-[11px] font-bold ${
                    isLocationOn ? "text-[#22c55e]" : "text-[#606a7a]"
                  }`}
                >
                  {isLocationOn ? "ON" : "OFF"}
                </span>
              </div>
              <span className="font-bold text-[13px] text-white">Lokasi</span>
            </button>

            <button
              type="button"
              onClick={onToggleDetail}
              className={`sc-pad ${isDetailOn ? "is-active" : ""} ${
                flashedKey === "D" ? "sc-flashed" : ""
              }`}
            >
              <div className="flex items-center justify-between w-full">
                <span className="sc-mono text-[20px] font-bold text-white">D</span>
                <span
                  className={`sc-mono text-[11px] font-bold ${
                    isDetailOn ? "text-[#22c55e]" : "text-[#606a7a]"
                  }`}
                >
                  {isDetailOn ? "ON" : "OFF"}
                </span>
              </div>
              <span className="font-bold text-[13px] text-white">Detail</span>
            </button>

            <div className={`sc-pad ${isSotSelected ? "is-active" : ""}`}>
              <div className="flex items-center justify-between w-full">
                <button
                  type="button"
                  onClick={() => onStageSot()}
                  className="bg-transparent border-0 p-0 text-left flex-1"
                >
                  <span className="sc-mono text-[20px] font-bold text-white">K</span>
                </button>
                {sotCues.length > 1 && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onStageSot(-1)}
                      className="w-6 h-6 rounded bg-[#1b202b] hover:bg-[#2a3140] text-white inline-flex items-center justify-center"
                    >
                      <ChevronLeft size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onStageSot(1)}
                      className="w-6 h-6 rounded bg-[#1b202b] hover:bg-[#2a3140] text-white inline-flex items-center justify-center"
                    >
                      <ChevronRight size={13} />
                    </button>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => onStageSot()}
                className="bg-transparent border-0 p-0 text-left font-bold text-[13px] text-white"
              >
                SOT ({sotCues.length})
              </button>
            </div>

            <button
              type="button"
              onClick={onToggleAnchor}
              className={`sc-pad ${presetMode === "anchor" ? "is-active" : ""} ${
                flashedKey === "P" ? "sc-flashed" : ""
              }`}
            >
              <span className="sc-mono text-[20px] font-bold text-white">P</span>
              <span className="font-bold text-[13px] text-white">Anchor</span>
            </button>

            <button
              type="button"
              onClick={onToggleReporter}
              className={`sc-pad ${presetMode === "reporter" ? "is-active" : ""} ${
                flashedKey === "O" ? "sc-flashed" : ""
              }`}
            >
              <span className="sc-mono text-[20px] font-bold text-white">O</span>
              <span className="font-bold text-[13px] text-white">Reporter</span>
            </button>

            <button
              type="button"
              onClick={onResetPreview}
              className={`sc-pad ${flashedKey === "R" ? "sc-flashed" : ""}`}
            >
              <span className="sc-mono text-[20px] font-bold text-[#8b95a5]">R</span>
              <span className="font-bold text-[13px] text-[#cbd5e1]">Reset Cue</span>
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
                  onClick={() => onToggleMasterLayer(layer.id)}
                  className={`sc-pad ${
                    diff ? "is-diff" : layer.pgm ? "is-active" : ""
                  } ${flashedKey === `M_${layer.id}` ? "sc-flashed" : ""}`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="sc-mono text-[20px] font-bold text-white">
                      {layer.key}
                    </span>
                    <span
                      className={`sc-mono text-[10.5px] font-bold ${
                        layer.pgm
                          ? "text-[#ef4444]"
                          : layer.pvw
                            ? "text-[#f59e0b]"
                            : "text-[#606a7a]"
                      }`}
                    >
                      {layer.pgm ? "LIVE" : layer.pvw ? "SIAP" : "OFF"}
                    </span>
                  </div>
                  <span className="font-bold text-[13px] text-white">
                    {layer.label}
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={onActivateAllBranding}
              className={`sc-pad ${flashedKey === "M_5" ? "sc-flashed" : ""}`}
            >
              <span className="sc-mono text-[20px] font-bold text-[#60a5fa]">5</span>
              <span className="font-bold text-[13px] text-white">All Live</span>
            </button>

            <button
              type="button"
              onClick={onToggleMasterMute}
              className={`sc-pad ${masterMuted ? "is-danger" : ""} ${
                flashedKey === "M_0" ? "sc-flashed" : ""
              }`}
            >
              <span className="sc-mono text-[20px] font-bold text-[#f87171]">0</span>
              <span className="font-bold text-[13px] text-white">
                {masterMuted ? "Unmute" : "Mute"}
              </span>
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
