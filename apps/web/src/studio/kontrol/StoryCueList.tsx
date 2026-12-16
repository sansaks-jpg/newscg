import React from "react";
import type { GraphicItem, RundownItem } from "@newscg/shared";

interface StoryCueListProps {
  items: RundownItem[];
  activeStoryId: string | null;
  selectedGraphicId: string;
  presetMode: "cue" | "anchor" | "reporter";
  onAirGraphicId: string | null;
  onSelectStory: (storyId: string) => void;
  onSelectCue: (graphic: GraphicItem) => void;
  onOpenRundown: () => void;
}

export function StoryCueList({
  items,
  activeStoryId,
  selectedGraphicId,
  presetMode,
  onAirGraphicId,
  onSelectStory,
  onSelectCue,
  onOpenRundown
}: StoryCueListProps) {
  return (
    <aside className="sc-panel flex flex-col min-h-[200px] lg:min-h-0 overflow-hidden">
      <div className="sc-panel-head">
        <span className="font-semibold text-[12px] text-white">
          Daftar Berita ({items.length})
        </span>
        <button
          type="button"
          onClick={onOpenRundown}
          className="text-[11.5px] font-semibold text-[#60a5fa] hover:text-[#93c5fd] transition-colors"
        >
          Kelola Rundown
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-1.5 flex flex-col gap-0.5">
        {items.length === 0 ? (
          <div className="p-4 text-center text-[12px] text-[#606a7a]">
            Belum ada berita di rundown ini.
          </div>
        ) : (
          items.map((story, idx) => {
            const isCurrent = story.id === activeStoryId;
            const storyOnAir = story.graphics.some((g) => g.id === onAirGraphicId);
            const highlightList = story.graphics.filter(
              (g) => g.draftFields?.headlinePresentation === "bulletin"
            );
            const sotList = story.graphics.filter((g) => g.templateType === "SOT");
            return (
              <React.Fragment key={story.id}>
                <button
                  type="button"
                  onClick={() => onSelectStory(story.id)}
                  className={`w-full px-2.5 py-2 rounded text-left flex items-center gap-2 transition-colors ${
                    isCurrent
                      ? "bg-[#1d2a44] text-white border border-[#2c4270]"
                      : "text-[#d1d5db] hover:bg-[#1c222e] border border-transparent"
                  }`}
                >
                  <span className="sc-mono text-[11px] text-[#6b7280] w-4 shrink-0">
                    {idx + 1}
                  </span>
                  <span className="flex-1 text-[12px] font-semibold truncate">
                    {story.title}
                  </span>
                  {highlightList.length > 1 && (
                    <span className="sc-mono text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-[#261d0e] text-[#fbbf24] border border-[#d97706]/40 shrink-0">
                      HL×{highlightList.length}
                    </span>
                  )}
                  {storyOnAir && (
                    <span className="sc-mono text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-[#dc2626]/20 text-[#f87171] border border-[#dc2626]/40 shrink-0">
                      ON AIR
                    </span>
                  )}
                </button>

                {isCurrent &&
                  highlightList.length > 1 &&
                  highlightList.map((hl, hIdx) => {
                    const hlSelected =
                      selectedGraphicId === hl.id && presetMode === "cue";
                    const hlOnAir = onAirGraphicId === hl.id;
                    return (
                      <button
                        key={hl.id}
                        type="button"
                        onClick={() => onSelectCue(hl)}
                        className={`ml-6 px-2.5 py-1.5 rounded text-left text-[11.5px] flex items-center justify-between gap-2 transition-colors ${
                          hlSelected
                            ? "bg-[#261d0e] text-[#fde68a] border border-[#d97706]/60"
                            : "text-[#94a3b8] hover:bg-[#1c222e] hover:text-white border border-transparent"
                        }`}
                      >
                        <span className="truncate">
                          HL {hIdx + 1} · {hl.draftFields.headline || "Headline"}
                        </span>
                        <span className="sc-mono text-[10px] text-[#606a7a] shrink-0">
                          {hlOnAir ? (
                            <span className="text-[#f87171] font-bold">LIVE</span>
                          ) : (
                            "←/→"
                          )}
                        </span>
                      </button>
                    );
                  })}

                {isCurrent &&
                  sotList.map((sot, sIdx) => {
                    const sotSelected =
                      selectedGraphicId === sot.id && presetMode === "cue";
                    const sotOnAir = onAirGraphicId === sot.id;
                    return (
                      <button
                        key={sot.id}
                        type="button"
                        onClick={() => onSelectCue(sot)}
                        className={`ml-6 px-2.5 py-1.5 rounded text-left text-[11.5px] flex items-center justify-between gap-2 transition-colors ${
                          sotSelected
                            ? "bg-[#2563eb]/25 text-white border border-[#3b82f6]/40"
                            : "text-[#94a3b8] hover:bg-[#1c222e] hover:text-white border border-transparent"
                        }`}
                      >
                        <span className="truncate">
                          SOT {sIdx + 1} · {sot.draftFields.name || "Narasumber"}
                        </span>
                        <span className="sc-mono text-[10px] text-[#606a7a] shrink-0">
                          {sotOnAir ? (
                            <span className="text-[#f87171] font-bold">LIVE</span>
                          ) : sIdx === 0 ? (
                            "K"
                          ) : (
                            "PgDn"
                          )}
                        </span>
                      </button>
                    );
                  })}
              </React.Fragment>
            );
          })
        )}
      </div>
    </aside>
  );
}
