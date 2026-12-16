import { useEffect, useRef, useState } from "react";
import type {
  GraphicItem,
  LiveState,
  MasterOverlayState,
  Rundown,
  TemplateType
} from "@newscg/shared";
import { usesGlobalTickerTemplate } from "@newscg/shared";
import { api, mutate } from "../../api";
import { StoryTable } from "./StoryTable";
import { StoryInspector } from "./StoryInspector";
import { RundownTickerBar } from "./RundownTickerBar";
import { AiRundownModal } from "./AiRundownModal";

interface RundownViewProps {
  rundown: Rundown;
  live: LiveState;
  master: MasterOverlayState;
  initialStoryId?: string | null;
  onStoryChange?: (storyId: string | null) => void;
  onUpdateMaster: (patch: Partial<MasterOverlayState>) => Promise<void>;
  onRefresh: () => Promise<void>;
  onSendToPreview: (storyId: string) => void;
  onToast: (msg: string) => void;
}

export function RundownView({
  rundown,
  live,
  master,
  initialStoryId,
  onStoryChange,
  onUpdateMaster,
  onRefresh,
  onSendToPreview,
  onToast
}: RundownViewProps) {
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(() => {
    if (initialStoryId && rundown.items.some((i) => i.id === initialStoryId)) {
      return initialStoryId;
    }
    return rundown.items[0]?.id ?? null;
  });
  const [searchQuery, setSearchQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (
      selectedStoryId &&
      rundown.items.some((item) => item.id === selectedStoryId)
    ) {
      return;
    }
    setSelectedStoryId(rundown.items[0]?.id ?? null);
  }, [rundown.items, selectedStoryId]);

  const handleSelectStory = (id: string) => {
    setSelectedStoryId(id);
    onStoryChange?.(id);
  };

  const selectedIndex = rundown.items.findIndex((i) => i.id === selectedStoryId);
  const selectedStory = selectedIndex >= 0 ? rundown.items[selectedIndex]! : null;

  const handleAddStory = async () => {
    setBusy(true);
    try {
      const nextNum = rundown.items.length + 1;
      const created = await mutate<{ id: string }>(
        `/api/rundowns/${encodeURIComponent(rundown.id)}/items`,
        "POST",
        {
          slug: `BR-${String(nextNum).padStart(2, "0")}`,
          title: `Berita Baru #${nextNum}`,
          format: "PKG",
          cgRequired: true,
          estimatedDurationSeconds: 90,
          sortOrder: rundown.items.length,
          graphics: [
            {
              templateType: "HEADLINE",
              sortOrder: 0,
              draftFields: {
                headline: `BERITA BARU #${nextNum}`,
                subline: "",
                kicker: "UTAMA",
                showKicker: "true",
                location: "JAKARTA",
                showLocation: "true",
                layoutStyle: "single",
                showDetail: "false"
              }
            }
          ]
        }
      );
      await onRefresh();
      handleSelectStory(created.id);
      onToast("Berita baru ditambahkan.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal menambah berita.");
    } finally {
      setBusy(false);
    }
  };

  const handleDuplicateSelected = async () => {
    if (!selectedStory) return;
    setBusy(true);
    try {
      const created = await mutate<{ id: string }>(
        `/api/rundowns/${encodeURIComponent(rundown.id)}/items`,
        "POST",
        {
          slug: `${selectedStory.slug || "BR"}-COPY`,
          title: `${selectedStory.title} (Salinan)`,
          format: selectedStory.format || "PKG",
          cgRequired: selectedStory.cgRequired,
          estimatedDurationSeconds: selectedStory.estimatedDurationSeconds,
          sortOrder: rundown.items.length,
          graphics: selectedStory.graphics.map((g, idx) => ({
            templateType: g.templateType,
            sortOrder: idx,
            draftFields: { ...g.draftFields }
          }))
        }
      );
      await onRefresh();
      handleSelectStory(created.id);
      onToast("Berita diduplikasi.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal menduplikasi berita.");
    } finally {
      setBusy(false);
    }
  };

  const handleMoveStory = async (storyId: string, direction: -1 | 1) => {
    const idx = rundown.items.findIndex((i) => i.id === storyId);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= rundown.items.length) return;
    const ids = rundown.items.map((i) => i.id);
    const [moved] = ids.splice(idx, 1);
    ids.splice(targetIdx, 0, moved!);
    setBusy(true);
    try {
      await mutate(`/api/rundowns/${encodeURIComponent(rundown.id)}/reorder`, "POST", {
        itemIds: ids
      });
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal mengubah urutan berita.");
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePrimaryGraphic = async (storyId: string) => {
    setBusy(true);
    try {
      const story = rundown.items.find((i) => i.id === storyId);
      await mutate(`/api/items/${encodeURIComponent(storyId)}/graphics`, "POST", {
        templateType: "HEADLINE",
        sortOrder: 0,
        draftFields: {
          headline: story?.title?.toUpperCase() || "BERITA UTAMA",
          subline: "",
          kicker: "UTAMA",
          showKicker: "true",
          location: "JAKARTA",
          showLocation: "true",
          layoutStyle: "single",
          showDetail: "false"
        }
      });
      await onRefresh();
      onToast("Grafis utama ditambahkan.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal menambah grafis.");
    } finally {
      setBusy(false);
    }
  };

  const handleSavePrimary = async (
    storyId: string,
    graphic: GraphicItem,
    nextTitle: string,
    nextTemplateType: TemplateType,
    nextFields: Record<string, string>
  ) => {
    try {
      await mutate(`/api/items/${encodeURIComponent(storyId)}`, "PATCH", {
        title: nextTitle
      });
      await mutate(`/api/graphics/${encodeURIComponent(graphic.id)}`, "PATCH", {
        ...(nextTemplateType !== graphic.templateType
          ? { templateType: nextTemplateType }
          : {}),
        draftFields: nextFields
      });
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal menyimpan berita.");
    }
  };

  const handleAddHighlightHeadline = async (storyId: string) => {
    setBusy(true);
    try {
      const story = rundown.items.find((i) => i.id === storyId);
      const count = (story?.graphics || []).filter(
        (g) => g.draftFields?.headlinePresentation === "bulletin"
      ).length;
      await mutate(`/api/items/${encodeURIComponent(storyId)}/graphics`, "POST", {
        templateType: "HEADLINE",
        sortOrder: story ? story.graphics.length : count,
        draftFields: {
          headline: `HIGHLIGHT #${count + 1}`,
          subline: "",
          kicker: "HIGHLIGHT",
          showKicker: "true",
          headlinePresentation: "bulletin",
          location: "JAKARTA",
          showLocation: "false",
          layoutStyle: "single",
          showDetail: "false"
        }
      });
      await onRefresh();
      onToast("Headline highlight ditambahkan.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal menambah highlight.");
    } finally {
      setBusy(false);
    }
  };

  const handleExportJson = async () => {
    try {
      const data = await api<unknown>(
        `/api/rundowns/${encodeURIComponent(rundown.id)}/export`
      );
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json"
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${rundown.id}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onToast("Rundown berhasil diekspor ke JSON.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal mengekspor rundown.");
    }
  };

  const handleImportJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await mutate("/api/rundowns/import", "POST", parsed);
      await onRefresh();
      onToast("Rundown JSON berhasil diimpor.");
    } catch (err) {
      onToast(
        err instanceof Error
          ? err.message
          : "File JSON tidak valid atau gagal diimpor."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAddSot = async (storyId: string) => {
    setBusy(true);
    try {
      const story = rundown.items.find((i) => i.id === storyId);
      const sortOrder = story ? story.graphics.length : 1;
      await mutate(`/api/items/${encodeURIComponent(storyId)}/graphics`, "POST", {
        templateType: "SOT",
        sortOrder,
        draftFields: {
          name: "NAMA NARASUMBER",
          role: "Jabatan Narasumber",
          headline: story?.title || "",
          location: "JAKARTA",
          showLocation: "false"
        }
      });
      await onRefresh();
      onToast("Narasumber (SOT) ditambahkan.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal menambah SOT.");
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateSot = async (
    graphic: GraphicItem,
    fields: Record<string, string>
  ) => {
    try {
      await mutate(`/api/graphics/${encodeURIComponent(graphic.id)}`, "PATCH", {
        draftFields: fields
      });
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal menyimpan SOT.");
    }
  };

  const handleDeleteSot = async (graphicId: string) => {
    setBusy(true);
    try {
      await mutate(`/api/graphics/${encodeURIComponent(graphicId)}`, "DELETE");
      await onRefresh();
      onToast("SOT dihapus.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal menghapus SOT.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteStory = async (storyId: string) => {
    setBusy(true);
    try {
      await mutate(`/api/items/${encodeURIComponent(storyId)}`, "DELETE");
      await onRefresh();
      onToast("Berita dihapus.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal menghapus berita.");
    } finally {
      setBusy(false);
    }
  };

  const saveTickerData = async (
    text: string,
    speedMode: "auto" | "manual",
    speed: number,
    applyLive: boolean
  ) => {
    const cleaned = text.trim();
    try {
      if (usesGlobalTickerTemplate(master.broadcastTemplate)) {
        await onUpdateMaster({
          tickerText: cleaned,
          tickerSpeed: speed,
          ...(applyLive
            ? {
                showTicker: true,
                tickerRevision: (master.tickerRevision ?? 0) + 1
              }
            : {})
        });
        onToast(
          applyLive
            ? "Ticker global tayang di Program."
            : "Ticker global disimpan."
        );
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
          speedMode,
          ...(speedMode === "manual" ? { speed } : {}),
          sources: rundown.ticker?.sources || []
        }
      });
      if (applyLive) {
        await mutate(
          "/api/live/ticker",
          "POST",
          { rundownId: rundown.id, immediate: true },
          true
        );
        if (!master.showTicker) {
          await onUpdateMaster({ showTicker: true });
        }
      }
      await onRefresh();
      onToast(
        applyLive
          ? "Ticker rundown diterapkan ke Program."
          : "Ticker rundown disimpan."
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal menyimpan ticker.");
    }
  };

  return (
    <main className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden bg-[#0e1117]">
      <input
        ref={importInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => void handleImportJsonFile(e)}
      />

      <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
        <StoryTable
          items={rundown.items}
          selectedStoryId={selectedStoryId}
          onAirGraphicId={live.onAirGraphicId}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onSelectStory={handleSelectStory}
          onAddStory={() => void handleAddStory()}
          onDuplicateSelected={() => void handleDuplicateSelected()}
          onOpenAiModal={() => setAiModalOpen(true)}
          onImportJson={() => importInputRef.current?.click()}
          onExportJson={() => void handleExportJson()}
          onMoveStory={(id, dir) => void handleMoveStory(id, dir)}
          busy={busy}
        />

        <RundownTickerBar
          rundown={rundown}
          master={master}
          onSaveTicker={(text, mode, speed) =>
            saveTickerData(text, mode, speed, false)
          }
          onApplyTickerLive={(text, mode, speed) =>
            saveTickerData(text, mode, speed, true)
          }
        />
      </div>

      <StoryInspector
        story={selectedStory}
        storyNumber={selectedIndex + 1}
        onAirGraphicId={live.onAirGraphicId}
        busy={busy}
        onCreatePrimaryGraphic={handleCreatePrimaryGraphic}
        onSavePrimary={handleSavePrimary}
        onAddHighlightHeadline={handleAddHighlightHeadline}
        onUpdateGraphicFields={handleUpdateSot}
        onDeleteGraphic={handleDeleteSot}
        onAddSot={handleAddSot}
        onUpdateSot={handleUpdateSot}
        onDeleteSot={handleDeleteSot}
        onDeleteStory={handleDeleteStory}
        onSendToPreview={onSendToPreview}
      />

      {aiModalOpen && (
        <AiRundownModal
          rundownId={rundown.id}
          onClose={() => setAiModalOpen(false)}
          onToast={onToast}
        />
      )}
    </main>
  );
}
