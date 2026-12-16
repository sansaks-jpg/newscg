import { ArrowDown, ArrowUp, Copy, Download, Plus, Search, Sparkles, Upload } from "lucide-react";
import type { RundownItem } from "@newscg/shared";

interface StoryTableProps {
  items: RundownItem[];
  selectedStoryId: string | null;
  onAirGraphicId: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSelectStory: (storyId: string) => void;
  onAddStory: () => void;
  onDuplicateSelected: () => void;
  onOpenAiModal: () => void;
  onImportJson: () => void;
  onExportJson: () => void;
  onMoveStory: (storyId: string, direction: -1 | 1) => void;
  busy: boolean;
}

function getStoryTypeBadge(item: RundownItem): { label: string; tone: string } {
  const highlights = item.graphics.filter(
    (g) => g.draftFields?.headlinePresentation === "bulletin"
  );
  if (highlights.length > 0) {
    return {
      label: highlights.length > 1 ? `Highlight (${highlights.length})` : "Highlight",
      tone: "text-[#fbbf24]"
    };
  }
  const primary = item.graphics.find((g) => g.templateType !== "SOT") || item.graphics[0];
  if (!primary) return { label: "Kosong", tone: "text-[#606a7a]" };
  if (primary.templateType === "CREDITS") return { label: "Credits", tone: "text-[#c084fc]" };
  if (primary.templateType === "BREAKING") return { label: "Breaking", tone: "text-[#f87171]" };
  return { label: "Headline", tone: "text-[#94a3b8]" };
}

export function StoryTable({
  items,
  selectedStoryId,
  onAirGraphicId,
  searchQuery,
  onSearchChange,
  onSelectStory,
  onAddStory,
  onDuplicateSelected,
  onOpenAiModal,
  onImportJson,
  onExportJson,
  onMoveStory,
  busy
}: StoryTableProps) {
  const q = searchQuery.trim().toLowerCase();
  const filtered = q
    ? items.filter((item) => {
        const primary = item.graphics.find((g) => g.templateType !== "SOT") || item.graphics[0];
        const headline = primary?.draftFields?.headline || "";
        const location = primary?.draftFields?.location || "";
        return (
          item.title.toLowerCase().includes(q) ||
          headline.toLowerCase().includes(q) ||
          location.toLowerCase().includes(q)
        );
      })
    : items;

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="px-3 py-2.5 border-b border-[#252b37] flex flex-wrap items-center justify-between gap-2 shrink-0 bg-[#151922]">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onAddStory}
            className="h-8 px-3 rounded bg-[#16a34a] hover:bg-[#15803d] text-white font-semibold text-[12px] inline-flex items-center gap-1.5 transition-colors"
          >
            <Plus size={14} />
            <span>Tambah Berita</span>
          </button>

          <button
            type="button"
            onClick={onOpenAiModal}
            title="Buat atau edit berita rundown menggunakan AI Agent"
            className="h-8 px-3 rounded bg-[#1d335c] hover:bg-[#2563eb] border border-[#2b4980] text-[#dbeafe] hover:text-white font-semibold text-[12px] inline-flex items-center gap-1.5 transition-colors"
          >
            <Sparkles size={13} />
            <span>Edit dengan AI</span>
          </button>

          <button
            type="button"
            disabled={busy || !selectedStoryId}
            onClick={onDuplicateSelected}
            className="h-8 px-3 rounded bg-[#1b202b] hover:bg-[#252c3b] border border-[#2d3544] text-[#cbd5e1] hover:text-white font-semibold text-[12px] inline-flex items-center gap-1.5 transition-colors"
          >
            <Copy size={13} />
            <span>Duplikat</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={onImportJson}
            title="Impor rundown dari file JSON"
            className="h-8 px-2.5 rounded bg-[#1b202b] hover:bg-[#252c3b] border border-[#2d3544] text-[#cbd5e1] hover:text-white font-semibold text-[12px] inline-flex items-center gap-1.5 transition-colors"
          >
            <Upload size={13} />
            <span className="hidden xl:inline">Impor</span>
          </button>

          <button
            type="button"
            onClick={onExportJson}
            title="Ekspor rundown ini ke file JSON"
            className="h-8 px-2.5 rounded bg-[#1b202b] hover:bg-[#252c3b] border border-[#2d3544] text-[#cbd5e1] hover:text-white font-semibold text-[12px] inline-flex items-center gap-1.5 transition-colors"
          >
            <Download size={13} />
            <span className="hidden xl:inline">Ekspor</span>
          </button>
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            size={13}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#606a7a] pointer-events-none"
          />
          <input
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Cari berita..."
            className="sc-input pl-8 h-8 text-[12px]"
          />
        </div>
      </div>

      {/* Table Header */}
      <div className="grid grid-cols-[54px_82px_minmax(0,1fr)_150px_54px] items-center px-3 h-8 border-b border-[#252b37] bg-[#11151d] text-[10.5px] font-bold uppercase tracking-wider text-[#6b7280] shrink-0">
        <span>#</span>
        <span>Tipe</span>
        <span>Headline</span>
        <span className="hidden md:block">Lokasi</span>
        <span className="text-right">SOT</span>
      </div>

      {/* Table Body */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#1e2430]">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-[12.5px] text-[#606a7a]">
            {items.length === 0
              ? 'Belum ada berita. Klik "Tambah Berita" untuk mulai menyusun rundown.'
              : "Tidak ada berita yang cocok dengan pencarian."}
          </div>
        ) : (
          filtered.map((item) => {
            const realIndex = items.findIndex((i) => i.id === item.id);
            const isSelected = item.id === selectedStoryId;
            const isOnAir = item.graphics.some((g) => g.id === onAirGraphicId);
            const primary =
              item.graphics.find((g) => g.templateType !== "SOT") || item.graphics[0];
            const headline = primary?.draftFields?.headline || item.title;
            const location = primary?.draftFields?.location || "—";
            const sotCount = item.graphics.filter((g) => g.templateType === "SOT").length;
            const badge = getStoryTypeBadge(item);

            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectStory(item.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectStory(item.id);
                  }
                }}
                className={`group grid grid-cols-[54px_82px_minmax(0,1fr)_150px_54px] items-center px-3 py-2.5 cursor-pointer transition-colors ${
                  isSelected
                    ? "bg-[#1a253b] text-white"
                    : "hover:bg-[#171c26] text-[#d1d5db]"
                }`}
              >
                <div className="flex items-center gap-1">
                  {!q && (
                    <div
                      className="flex flex-col opacity-0 group-hover:opacity-100 transition-opacity"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        disabled={busy || realIndex <= 0}
                        onClick={() => onMoveStory(item.id, -1)}
                        title="Geser ke atas"
                        className="p-0.5 text-[#8b95a5] hover:text-white disabled:opacity-20"
                      >
                        <ArrowUp size={10} />
                      </button>
                      <button
                        type="button"
                        disabled={busy || realIndex >= items.length - 1}
                        onClick={() => onMoveStory(item.id, 1)}
                        title="Geser ke bawah"
                        className="p-0.5 text-[#8b95a5] hover:text-white disabled:opacity-20"
                      >
                        <ArrowDown size={10} />
                      </button>
                    </div>
                  )}
                  <span className="sc-mono text-[12px] text-[#8b95a5]">
                    {realIndex + 1}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 min-w-0">
                  {isOnAir ? (
                    <span className="sc-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#dc2626] text-white">
                      LIVE
                    </span>
                  ) : (
                    <span className={`text-[11.5px] font-medium truncate ${badge.tone}`}>
                      {badge.label}
                    </span>
                  )}
                </div>

                <div className="pr-3 min-w-0">
                  <div className="text-[12.5px] font-bold text-white truncate">
                    {headline}
                  </div>
                  {primary?.draftFields?.subline && (
                    <div className="text-[11px] text-[#8b95a5] truncate mt-0.5">
                      {primary.draftFields.subline}
                    </div>
                  )}
                </div>

                <div className="hidden md:block pr-2 text-[11.5px] text-[#94a3b8] truncate">
                  {location}
                </div>

                <div className="text-right sc-mono text-[12px] text-[#cbd5e1]">
                  {sotCount}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
