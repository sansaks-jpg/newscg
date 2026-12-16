import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { GraphicItem, RundownItem, TemplateType } from "@newscg/shared";
import { normalizeHeadlineTopicFields } from "@newscg/shared";

interface StoryInspectorProps {
  story: RundownItem | null;
  storyNumber: number;
  onAirGraphicId: string | null;
  busy: boolean;
  onCreatePrimaryGraphic: (storyId: string) => Promise<void>;
  onSavePrimary: (
    storyId: string,
    graphic: GraphicItem,
    nextTitle: string,
    nextTemplateType: TemplateType,
    nextFields: Record<string, string>
  ) => Promise<void>;
  onAddHighlightHeadline: (storyId: string) => Promise<void>;
  onUpdateGraphicFields: (graphic: GraphicItem, fields: Record<string, string>) => Promise<void>;
  onDeleteGraphic: (graphicId: string) => Promise<void>;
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
  if (graphic.draftFields?.headlinePresentation === "bulletin") return "highlight";
  return "headline";
}

export function StoryInspector({
  story,
  storyNumber,
  onAirGraphicId,
  busy,
  onCreatePrimaryGraphic,
  onSavePrimary,
  onAddHighlightHeadline,
  onUpdateGraphicFields,
  onDeleteGraphic,
  onAddSot,
  onUpdateSot,
  onDeleteSot,
  onDeleteStory,
  onSendToPreview
}: StoryInspectorProps) {
  const highlightList = (story?.graphics || []).filter(
    (g) => g.draftFields?.headlinePresentation === "bulletin"
  );
  const primary =
    highlightList[0] ||
    story?.graphics.find((g) => g.templateType !== "SOT") ||
    story?.graphics[0];
  const sotList = (story?.graphics || []).filter((g) => g.templateType === "SOT");

  const [mode, setMode] = useState<InspectorMode>(() => detectMode(primary));
  const [fields, setFields] = useState<Record<string, string>>({});
  const [highlightDrafts, setHighlightDrafts] = useState<Record<string, string>>({});
  const [sotDrafts, setSotDrafts] = useState<
    Record<string, { name: string; role: string }>
  >({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setMode(detectMode(primary));
    setFields(
      primary
        ? normalizeHeadlineTopicFields(primary.templateType, primary.draftFields)
        : {}
    );
    const nextHl: Record<string, string> = {};
    for (const h of highlightList) {
      nextHl[h.id] = h.draftFields.headline || "";
    }
    setHighlightDrafts(nextHl);
    const nextSot: Record<string, { name: string; role: string }> = {};
    for (const s of sotList) {
      nextSot[s.id] = {
        name: s.draftFields.name || "",
        role: s.draftFields.role || ""
      };
    }
    setSotDrafts(nextSot);
  }, [story?.id, primary?.id, story?.graphics.length]);

  if (!story) {
    return (
      <aside className="w-full lg:w-[360px] shrink-0 border-t lg:border-t-0 lg:border-l border-[#252b37] bg-[#151922] flex items-center justify-center p-6 text-[12px] text-[#606a7a]">
        Pilih berita untuk menyunting detail CG dan narasumber.
      </aside>
    );
  }

  if (!primary) {
    return (
      <aside className="w-full lg:w-[360px] shrink-0 border-t lg:border-t-0 lg:border-l border-[#252b37] bg-[#151922] flex flex-col">
        <div className="px-3.5 h-11 border-b border-[#252b37] flex items-center justify-between gap-2 shrink-0">
          <span className="font-bold text-[13px] text-white">
            Berita #{storyNumber}
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onDeleteStory(story.id)}
            title="Hapus berita ini"
            className="w-7 h-7 rounded hover:bg-[#2c1417] text-[#8b95a5] hover:text-[#f87171] inline-flex items-center justify-center"
          >
            <Trash2 size={14} />
          </button>
        </div>
        <div className="p-6 flex flex-col items-center text-center gap-3">
          <div className="text-[13px] font-semibold text-white">{story.title}</div>
          <p className="text-[12px] text-[#8b95a5] m-0">
            Berita ini belum memiliki cue grafis CG.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onCreatePrimaryGraphic(story.id)}
            className="h-8 px-3.5 rounded bg-[#2563eb] hover:bg-[#1d4ed8] text-white text-[12px] font-semibold inline-flex items-center gap-1.5"
          >
            <Plus size={13} />
            <span>Tambah Grafis Utama</span>
          </button>
        </div>
      </aside>
    );
  }

  const isPrimaryOnAir = onAirGraphicId === primary.id;

  const persistPrimary = async (
    nextMode: InspectorMode = mode,
    nextFields: Record<string, string> = fields
  ) => {
    let targetTemplate: TemplateType = "HEADLINE";
    const patched = { ...nextFields };

    if (nextMode === "credits") {
      targetTemplate = "CREDITS";
      if (!patched.creditList?.trim()) {
        patched.creditList = "Produser | Tim Produksi";
      }
      if (!patched.closingText?.trim()) {
        patched.closingText = `PRODUKSI ${new Date().getFullYear()}`;
      }
    } else if (nextMode === "breaking") {
      targetTemplate = "BREAKING";
      if (!patched.headline?.trim()) return;
      patched.kicker = patched.kicker || "BREAKING NEWS";
      patched.showKicker = "true";
    } else if (nextMode === "highlight") {
      targetTemplate = "HEADLINE";
      if (!patched.headline?.trim()) return;
      patched.headlinePresentation = "bulletin";
      patched.kicker = patched.kicker || "HIGHLIGHT";
      patched.showKicker = "true";
    } else {
      targetTemplate = "HEADLINE";
      if (!patched.headline?.trim()) return;
      patched.headlinePresentation = "standard";
    }

    setSaving(true);
    try {
      const nextTitle =
        nextMode === "credits"
          ? patched.closingText?.trim() || story.title
          : patched.headline?.trim() || story.title;
      await onSavePrimary(story.id, primary, nextTitle, targetTemplate, patched);
    } finally {
      setSaving(false);
    }
  };

  const handleModeChange = (nextMode: InspectorMode) => {
    if (isPrimaryOnAir && nextMode !== mode) return;
    const nextFields = { ...fields };
    if (nextMode === "credits" && !nextFields.creditList?.trim()) {
      nextFields.creditList = "Produser | Tim Produksi";
      nextFields.closingText =
        nextFields.closingText || `PRODUKSI ${new Date().getFullYear()}`;
    } else if (nextMode !== "credits" && !nextFields.headline?.trim()) {
      nextFields.headline = story.title || "BERITA UTAMA";
    }
    setMode(nextMode);
    setFields(nextFields);
    void persistPrimary(nextMode, nextFields);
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
        {mode === "highlight" ? (
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-semibold text-[#fbbf24]">
                Daftar Headline Highlight ({Math.max(1, highlightList.length)})
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onAddHighlightHeadline(story.id)}
                className="text-[11.5px] font-semibold text-[#60a5fa] hover:text-[#93c5fd] inline-flex items-center gap-1"
              >
                <Plus size={12} />
                <span>Tambah Highlight</span>
              </button>
            </div>

            {(highlightList.length > 0 ? highlightList : [primary]).map((hl, hIdx) => {
              const hlVal =
                highlightDrafts[hl.id] ?? hl.draftFields.headline ?? "";
              const hlOnAir = onAirGraphicId === hl.id;
              return (
                <div
                  key={hl.id}
                  className="p-2.5 rounded bg-[#0e1117] border border-[#252b37] flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="sc-mono text-[10.5px] font-bold text-[#fbbf24]">
                      HIGHLIGHT #{hIdx + 1}
                    </span>
                    {highlightList.length > 1 && (
                      <button
                        type="button"
                        disabled={busy || hlOnAir}
                        onClick={() => void onDeleteGraphic(hl.id)}
                        title="Hapus headline highlight ini"
                        className="text-[#606a7a] hover:text-[#f87171] transition-colors"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                  <input
                    value={hlVal}
                    onChange={(e) =>
                      setHighlightDrafts((prev) => ({
                        ...prev,
                        [hl.id]: e.target.value
                      }))
                    }
                    onBlur={() => {
                      if (!hlVal.trim()) return;
                      void onUpdateGraphicFields(hl, {
                        ...hl.draftFields,
                        headline: hlVal,
                        headlinePresentation: "bulletin",
                        kicker: hl.draftFields.kicker || "HIGHLIGHT",
                        showKicker: "true"
                      });
                    }}
                    placeholder={`Headline highlight #${hIdx + 1}...`}
                    className="sc-input text-[12px] font-semibold"
                  />
                </div>
              );
            })}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#8b95a5] mb-1">
                  Label Topik
                </label>
                <input
                  value={fields.kicker ?? "HIGHLIGHT"}
                  onChange={(e) =>
                    setFields((f) => ({ ...f, kicker: e.target.value }))
                  }
                  onBlur={() => void persistPrimary()}
                  className="sc-input"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#8b95a5] mb-1">
                  Lokasi
                </label>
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
            </div>
          </div>
        ) : mode === "credits" ? (
          <>
            <div>
              <label className="block text-[11px] text-[#8b95a5] mb-1">
                Daftar Kredit (Peran | Nama per baris)
              </label>
              <textarea
                rows={4}
                value={fields.creditList ?? ""}
                onChange={(e) =>
                  setFields((f) => ({ ...f, creditList: e.target.value }))
                }
                onBlur={() => void persistPrimary()}
                placeholder={"Produser | Budi Santoso\nKameramen | Andi Wijaya"}
                className="sc-input font-mono text-[12px]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#8b95a5] mb-1">
                  Slide Penutup
                </label>
                <input
                  value={fields.closingText ?? ""}
                  onChange={(e) =>
                    setFields((f) => ({ ...f, closingText: e.target.value }))
                  }
                  onBlur={() => void persistPrimary()}
                  placeholder="PRODUKSI 2026"
                  className="sc-input"
                />
              </div>

              <div>
                <label className="block text-[11px] text-[#8b95a5] mb-1">
                  Durasi Total (detik)
                </label>
                <input
                  value={fields.totalDuration ?? ""}
                  onChange={(e) =>
                    setFields((f) => ({ ...f, totalDuration: e.target.value }))
                  }
                  onBlur={() => void persistPrimary()}
                  placeholder="30"
                  className="sc-input"
                />
              </div>
            </div>
          </>
        ) : (
          <>
            <div>
              <label className="block text-[11px] text-[#8b95a5] mb-1">
                Headline
              </label>
              <input
                value={fields.headline ?? ""}
                onChange={(e) =>
                  setFields((f) => ({ ...f, headline: e.target.value }))
                }
                onBlur={() => void persistPrimary()}
                placeholder="Judul utama berita..."
                className="sc-input font-semibold"
              />
            </div>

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
                <label className="block text-[11px] text-[#8b95a5] mb-1">
                  Lokasi
                </label>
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
                      onBlur={() => {
                        if (!draft.name.trim()) return;
                        void onUpdateSot(sot, {
                          ...sot.draftFields,
                          name: draft.name,
                          role: draft.role
                        });
                      }}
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
                      onBlur={() => {
                        if (!draft.name.trim()) return;
                        void onUpdateSot(sot, {
                          ...sot.draftFields,
                          name: draft.name,
                          role: draft.role
                        });
                      }}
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
