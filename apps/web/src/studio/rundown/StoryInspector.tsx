import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { GraphicItem, RundownItem, TemplateType } from "@newscg/shared";
import { normalizeHeadlineTopicFields } from "@newscg/shared";

interface StoryInspectorProps {
  story: RundownItem | null;
  storyNumber: number;
  onAirGraphicId: string | null;
  busy: boolean;
  onSavePrimary: (
    storyId: string,
    graphic: GraphicItem,
    nextTitle: string,
    nextTemplateType: TemplateType,
    nextFields: Record<string, string>
  ) => Promise<void>;
  onAddSot: (storyId: string) => Promise<void>;
  onUpdateSot: (graphic: GraphicItem, fields: Record<string, string>) => Promise<void>;
  onDeleteSot: (graphicId: string) => Promise<void>;
  onDeleteStory: (storyId: string) => Promise<void>;
  onSendToPreview: (storyId: string) => void;
}

type InspectorMode = "headline" | "highlight" | "breaking" | "credits";

function detectMode(graphic: GraphicItem | undefined): InspectorMode {
  if (!graphic) return "headline";
  if (graphic.templateType === "CREDITS") return "credits";
  if (graphic.templateType === "BREAKING") return "breaking";
  if (graphic.draftFields?.contentMode === "highlight") return "highlight";
  return "headline";
}

export function StoryInspector({
  story,
  storyNumber,
  onAirGraphicId,
  busy,
  onSavePrimary,
  onAddSot,
  onUpdateSot,
  onDeleteSot,
  onDeleteStory,
  onSendToPreview
}: StoryInspectorProps) {
  const primary =
    story?.graphics.find((g) => g.templateType !== "SOT") || story?.graphics[0];
  const sotList = (story?.graphics || []).filter((g) => g.templateType === "SOT");

  const [mode, setMode] = useState<InspectorMode>(() => detectMode(primary));
  const [fields, setFields] = useState<Record<string, string>>({});
  const [sotDrafts, setSotDrafts] = useState<Record<string, { name: string; role: string }>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setMode(detectMode(primary));
    setFields(
      primary
        ? normalizeHeadlineTopicFields(primary.templateType, primary.draftFields)
        : {}
    );
    const nextSot: Record<string, { name: string; role: string }> = {};
    for (const s of sotList) {
      nextSot[s.id] = {
        name: s.draftFields.name || "",
        role: s.draftFields.role || ""
      };
    }
    setSotDrafts(nextSot);
  }, [story?.id, primary?.id, story?.graphics.length]);

  if (!story || !primary) {
    return (
      <aside className="w-full lg:w-[360px] shrink-0 border-t lg:border-t-0 lg:border-l border-[#252b37] bg-[#151922] flex items-center justify-center p-6 text-[12px] text-[#606a7a]">
        Pilih berita untuk menyunting detail CG dan narasumber.
      </aside>
    );
  }

  const isPrimaryOnAir = onAirGraphicId === primary.id;

  const persistPrimary = async (
    nextMode: InspectorMode = mode,
    nextFields: Record<string, string> = fields
  ) => {
    setSaving(true);
    try {
      let targetTemplate: TemplateType = "HEADLINE";
      const patched = { ...nextFields };
      if (nextMode === "credits") {
        targetTemplate = "CREDITS";
      } else if (nextMode === "breaking") {
        targetTemplate = "BREAKING";
        patched.kicker = patched.kicker || "BREAKING NEWS";
        patched.showKicker = "true";
      } else if (nextMode === "highlight") {
        targetTemplate = "HEADLINE";
        patched.contentMode = "highlight";
        patched.kicker = patched.kicker || "HIGHLIGHT";
        patched.showKicker = "true";
      } else {
        targetTemplate = "HEADLINE";
        patched.contentMode = "headline";
      }
      const nextTitle = patched.headline?.trim() || story.title;
      await onSavePrimary(story.id, primary, nextTitle, targetTemplate, patched);
    } finally {
      setSaving(false);
    }
  };

  const handleModeChange = (nextMode: InspectorMode) => {
    if (isPrimaryOnAir && nextMode !== mode) return;
    setMode(nextMode);
    void persistPrimary(nextMode, fields);
  };

  const modeButtons: ReadonlyArray<{ id: InspectorMode; label: string }> = [
    { id: "headline", label: "Headline" },
    { id: "highlight", label: "Highlight" },
    { id: "breaking", label: "Breaking" },
    { id: "credits", label: "Credits" }
  ];

  return (
    <aside className="w-full lg:w-[360px] shrink-0 border-t lg:border-t-0 lg:border-l border-[#252b37] bg-[#151922] flex flex-col min-h-0 overflow-hidden">
      {/* Header */}
      <div className="px-3.5 h-11 border-b border-[#252b37] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <span className="font-bold text-[13px] text-white">
            Berita #{storyNumber}
          </span>
          {saving && (
            <span className="text-[10.5px] text-[#60a5fa]">Menyimpan...</span>
          )}
        </div>
        <button
          type="button"
          disabled={busy || story.graphics.some((g) => g.id === onAirGraphicId)}
          onClick={() => void onDeleteStory(story.id)}
          title="Hapus berita ini"
          className="w-7 h-7 rounded hover:bg-[#2c1417] text-[#8b95a5] hover:text-[#f87171] inline-flex items-center justify-center transition-colors"
        >
          <Trash2 size={14} />
        </button>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto p-3.5 flex flex-col gap-3">
        {/* Mode Segmented Bar */}
        <div className="grid grid-cols-4 bg-[#0b0e14] border border-[#252b37] rounded p-0.5 gap-0.5">
          {modeButtons.map((btn) => (
            <button
              key={btn.id}
              type="button"
              disabled={isPrimaryOnAir && btn.id !== mode}
              onClick={() => handleModeChange(btn.id)}
              className={`h-7 rounded text-[11.5px] font-semibold transition-colors ${
                mode === btn.id
                  ? "bg-[#2563eb] text-white"
                  : "text-[#8b95a5] hover:text-white hover:bg-[#19202d]"
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>

        {/* Core Fields */}
        <div>
          <label className="block text-[11px] text-[#8b95a5] mb-1">
            {mode === "credits" ? "Judul / Slide Penutup" : "Headline"}
          </label>
          <input
            value={fields.headline ?? ""}
            onChange={(e) => setFields((f) => ({ ...f, headline: e.target.value }))}
            onBlur={() => void persistPrimary()}
            placeholder={mode === "credits" ? "PRODUKSI 2026" : "Judul utama berita..."}
            className="sc-input font-semibold"
          />
        </div>

        {mode !== "credits" && (
          <>
            <div>
              <label className="block text-[11px] text-[#8b95a5] mb-1">
                Detail / Subline
              </label>
              <input
                value={fields.subline ?? ""}
                onChange={(e) =>
                  setFields((f) => ({ ...f, subline: e.target.value }))
                }
                onBlur={() => void persistPrimary()}
                placeholder="Keterangan tambahan..."
                className="sc-input"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#8b95a5] mb-1">Lokasi</label>
                <input
                  value={fields.location ?? ""}
                  onChange={(e) =>
                    setFields((f) => ({ ...f, location: e.target.value }))
                  }
                  onBlur={() => void persistPrimary()}
                  placeholder="JAKARTA"
                  className="sc-input"
                />
              </div>

              <div>
                <label className="block text-[11px] text-[#8b95a5] mb-1">
                  Topik / Kicker
                </label>
                <input
                  value={fields.kicker ?? ""}
                  onChange={(e) =>
                    setFields((f) => ({ ...f, kicker: e.target.value }))
                  }
                  onBlur={() => void persistPrimary()}
                  placeholder="UTAMA"
                  className="sc-input"
                />
              </div>
            </div>
          </>
        )}

        {/* SOT List */}
        <div className="pt-2 border-t border-[#252b37] flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[11.5px] font-semibold text-[#cbd5e1]">
              Narasumber (SOT)
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onAddSot(story.id)}
              className="text-[11.5px] font-semibold text-[#60a5fa] hover:text-[#93c5fd] inline-flex items-center gap-1"
            >
              <Plus size={12} />
              <span>Tambah SOT</span>
            </button>
          </div>

          {sotList.length === 0 ? (
            <div className="p-3 rounded bg-[#0e1117] border border-[#252b37] text-[11.5px] text-[#606a7a] text-center">
              Belum ada narasumber untuk berita ini.
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {sotList.map((sot, idx) => {
                const draft = sotDrafts[sot.id] || {
                  name: sot.draftFields.name || "",
                  role: sot.draftFields.role || ""
                };
                const sotOnAir = onAirGraphicId === sot.id;
                return (
                  <div
                    key={sot.id}
                    className="p-2.5 rounded bg-[#0e1117] border border-[#252b37] flex flex-col gap-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="sc-mono text-[10.5px] font-bold text-[#8b95a5]">
                        SOT {idx + 1}
                      </span>
                      <button
                        type="button"
                        disabled={busy || sotOnAir}
                        onClick={() => void onDeleteSot(sot.id)}
                        title="Hapus SOT"
                        className="text-[#606a7a] hover:text-[#f87171] transition-colors"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                    <input
                      value={draft.name}
                      onChange={(e) =>
                        setSotDrafts((prev) => ({
                          ...prev,
                          [sot.id]: { ...draft, name: e.target.value }
                        }))
                      }
                      onBlur={() =>
                        void onUpdateSot(sot, {
                          ...sot.draftFields,
                          name: draft.name,
                          role: draft.role
                        })
                      }
                      placeholder="Nama narasumber..."
                      className="sc-input text-[12px] font-semibold"
                    />
                    <input
                      value={draft.role}
                      onChange={(e) =>
                        setSotDrafts((prev) => ({
                          ...prev,
                          [sot.id]: { ...draft, role: e.target.value }
                        }))
                      }
                      onBlur={() =>
                        void onUpdateSot(sot, {
                          ...sot.draftFields,
                          name: draft.name,
                          role: draft.role
                        })
                      }
                      placeholder="Jabatan / Keterangan..."
                      className="sc-input text-[12px]"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Footer Primary Action */}
      <div className="p-3 border-t border-[#252b37] bg-[#11151d] shrink-0">
        <button
          type="button"
          onClick={() => onSendToPreview(story.id)}
          className="w-full h-9 rounded bg-[#2563eb] hover:bg-[#1d4ed8] text-white font-bold text-[12.5px] transition-colors"
        >
          Kirim ke Preview
        </button>
      </div>
    </aside>
  );
}
