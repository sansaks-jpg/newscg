import { useEffect, useState } from "react";
import { RotateCcw, Save } from "lucide-react";
import type { GraphicItem, NewsAnchorDefaults, ReporterDefaults } from "@newscg/shared";

interface PreviewEditorProps {
  activeCue: GraphicItem | null;
  presetMode: "cue" | "anchor" | "reporter";
  stagedFields: Record<string, string>;
  anchorDefaults: NewsAnchorDefaults;
  reporterDefaults: ReporterDefaults;
  isSotSelected: boolean;
  isDetailOn: boolean;
  isKickerOn: boolean;
  isLocationOn: boolean;
  onSelectCueMode: () => void;
  onStageSot: () => void;
  onToggleAnchor: () => void;
  onToggleReporter: () => void;
  onCleanHeadline: () => void;
  onReset: () => void;
  onUpdateField: (key: string, value: string) => void;
  onBlurPersist: () => void;
  onSaveAnchor: (next: NewsAnchorDefaults) => Promise<void>;
  onSaveReporter: (next: ReporterDefaults) => Promise<void>;
  onToggleDetail: () => void;
  onToggleKicker: () => void;
  onToggleLocation: () => void;
}

export function PreviewEditor({
  activeCue,
  presetMode,
  stagedFields,
  anchorDefaults,
  reporterDefaults,
  isSotSelected,
  isDetailOn,
  isKickerOn,
  isLocationOn,
  onSelectCueMode,
  onStageSot,
  onToggleAnchor,
  onToggleReporter,
  onCleanHeadline,
  onReset,
  onUpdateField,
  onBlurPersist,
  onSaveAnchor,
  onSaveReporter,
  onToggleDetail,
  onToggleKicker,
  onToggleLocation
}: PreviewEditorProps) {
  const [anchorDraft, setAnchorDraft] = useState<NewsAnchorDefaults>(anchorDefaults);
  const [reporterDraft, setReporterDraft] = useState<ReporterDefaults>(reporterDefaults);
  const [savingTalent, setSavingTalent] = useState(false);

  useEffect(() => {
    setAnchorDraft(anchorDefaults);
  }, [anchorDefaults]);

  useEffect(() => {
    setReporterDraft(reporterDefaults);
  }, [reporterDefaults]);

  const modeTabs = [
    {
      id: "headline",
      label: "Headline",
      active: presetMode === "cue" && !isSotSelected,
      onClick: onSelectCueMode
    },
    {
      id: "anchor",
      label: "Anchor",
      active: presetMode === "anchor",
      onClick: onToggleAnchor
    },
    {
      id: "reporter",
      label: "Reporter",
      active: presetMode === "reporter",
      onClick: onToggleReporter
    },
    {
      id: "sot",
      label: "SOT",
      active: isSotSelected,
      onClick: onStageSot
    }
  ] as const;

  return (
    <section className="sc-panel flex flex-col min-h-0 overflow-hidden">
      <div className="sc-panel-head">
        <span className="font-semibold text-[12px] text-white">Editor Preview</span>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onCleanHeadline}
            title="Mode Headline Saja (H)"
            className="text-[11.5px] text-[#94a3b8] hover:text-white transition-colors"
          >
            Headline Saja
          </button>
          <button
            type="button"
            onClick={onReset}
            title="Reset ke draft tersimpan (R)"
            className="text-[11.5px] text-[#94a3b8] hover:text-white inline-flex items-center gap-1 transition-colors"
          >
            <RotateCcw size={11} />
            <span>Reset</span>
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3">
        {/* Clean segmented mode bar */}
        <div className="grid grid-cols-4 bg-[#0b0e14] border border-[#252b37] rounded p-0.5 gap-0.5 shrink-0">
          {modeTabs.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={m.onClick}
              className={`h-7 rounded text-[12px] font-semibold transition-colors ${
                m.active
                  ? "bg-[#2563eb] text-white"
                  : "text-[#8b95a5] hover:text-white hover:bg-[#19202d]"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {presetMode === "anchor" ? (
          <div className="flex flex-col gap-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#8b95a5] mb-1">
                  Nama News Anchor *
                </label>
                <input
                  value={anchorDraft.name}
                  onChange={(e) =>
                    setAnchorDraft((a) => ({ ...a, name: e.target.value }))
                  }
                  placeholder="Nama pembawa berita..."
                  className="sc-input font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#8b95a5] mb-1">Jabatan</label>
                <input
                  value={anchorDraft.role}
                  onChange={(e) =>
                    setAnchorDraft((a) => ({ ...a, role: e.target.value }))
                  }
                  placeholder="News Anchor"
                  className="sc-input"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-[#606a7a]">
                {anchorDraft.name.trim()
                  ? "Tekan Simpan lalu Space untuk TAKE ke Program."
                  : "Isi nama Anchor terlebih dahulu sebelum TAKE."}
              </span>
              <button
                type="button"
                disabled={savingTalent}
                onClick={async () => {
                  setSavingTalent(true);
                  try {
                    await onSaveAnchor(anchorDraft);
                  } finally {
                    setSavingTalent(false);
                  }
                }}
                className="h-7 px-3 rounded bg-[#2563eb] hover:bg-[#1d4ed8] text-white text-[11.5px] font-semibold inline-flex items-center gap-1.5 shrink-0"
              >
                <Save size={12} />
                <span>{savingTalent ? "Menyimpan..." : "Simpan Anchor"}</span>
              </button>
            </div>
          </div>
        ) : presetMode === "reporter" ? (
          <div className="flex flex-col gap-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#8b95a5] mb-1">
                  Nama Reporter *
                </label>
                <input
                  value={reporterDraft.name}
                  onChange={(e) =>
                    setReporterDraft((r) => ({ ...r, name: e.target.value }))
                  }
                  placeholder="Nama reporter..."
                  className="sc-input font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#8b95a5] mb-1">Jabatan</label>
                <input
                  value={reporterDraft.role}
                  onChange={(e) =>
                    setReporterDraft((r) => ({ ...r, role: e.target.value }))
                  }
                  placeholder="Reporter Lapangan"
                  className="sc-input"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#8b95a5] mb-1">Lokasi</label>
                <input
                  value={reporterDraft.location}
                  onChange={(e) =>
                    setReporterDraft((r) => ({ ...r, location: e.target.value }))
                  }
                  placeholder="Jakarta"
                  className="sc-input"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-[#606a7a]">
                {reporterDraft.name.trim()
                  ? "Tekan Simpan lalu Space untuk TAKE ke Program."
                  : "Isi nama Reporter terlebih dahulu sebelum TAKE."}
              </span>
              <button
                type="button"
                disabled={savingTalent}
                onClick={async () => {
                  setSavingTalent(true);
                  try {
                    await onSaveReporter(reporterDraft);
                  } finally {
                    setSavingTalent(false);
                  }
                }}
                className="h-7 px-3 rounded bg-[#2563eb] hover:bg-[#1d4ed8] text-white text-[11.5px] font-semibold inline-flex items-center gap-1.5 shrink-0"
              >
                <Save size={12} />
                <span>{savingTalent ? "Menyimpan..." : "Simpan Reporter"}</span>
              </button>
            </div>
          </div>
        ) : !activeCue ? (
          <div className="text-[12px] text-[#606a7a] p-6 text-center">
            Pilih berita di daftar kiri untuk mulai menyunting Preview.
          </div>
        ) : activeCue.templateType === "CREDITS" ? (
          <div className="flex flex-col gap-2.5">
            <div>
              <label className="block text-[11px] text-[#8b95a5] mb-1">
                Daftar Kredit (format: Peran | Nama per baris)
              </label>
              <textarea
                rows={4}
                value={stagedFields.creditList ?? ""}
                onChange={(e) => onUpdateField("creditList", e.target.value)}
                onBlur={onBlurPersist}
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
                  value={stagedFields.closingText ?? ""}
                  onChange={(e) => onUpdateField("closingText", e.target.value)}
                  onBlur={onBlurPersist}
                  placeholder="PRODUKSI 2026"
                  className="sc-input"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#8b95a5] mb-1">
                  Total Durasi (detik)
                </label>
                <input
                  value={stagedFields.totalDuration ?? ""}
                  onChange={(e) => onUpdateField("totalDuration", e.target.value)}
                  onBlur={onBlurPersist}
                  placeholder="30"
                  className="sc-input"
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {(activeCue.templateType === "SOT" ||
              activeCue.templateType === "REPORTER") && (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-[#8b95a5] mb-1">
                    Nama Narasumber
                  </label>
                  <input
                    value={stagedFields.name ?? ""}
                    onChange={(e) => onUpdateField("name", e.target.value)}
                    onBlur={onBlurPersist}
                    placeholder="Nama lengkap..."
                    className="sc-input font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#8b95a5] mb-1">
                    Jabatan / Keterangan
                  </label>
                  <input
                    value={stagedFields.role ?? ""}
                    onChange={(e) => onUpdateField("role", e.target.value)}
                    onBlur={onBlurPersist}
                    placeholder="Jabatan..."
                    className="sc-input"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-[11px] text-[#8b95a5] mb-1">Headline</label>
              <input
                value={stagedFields.headline ?? ""}
                onChange={(e) => onUpdateField("headline", e.target.value)}
                onBlur={onBlurPersist}
                placeholder="Judul utama berita..."
                className="sc-input font-semibold"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] text-[#8b95a5]">Detail / Subline</label>
                <button
                  type="button"
                  onClick={onToggleDetail}
                  className={`h-5 px-2 rounded text-[10.5px] font-semibold border transition-colors ${
                    isDetailOn
                      ? "bg-[#12281c] border-[#16a34a]/60 text-[#86efac]"
                      : "bg-[#1b202b] border-[#2d3544] text-[#8b95a5] hover:text-white"
                  }`}
                >
                  {isDetailOn ? "Tampil (D)" : "Sembunyi (D)"}
                </button>
              </div>
              <input
                value={stagedFields.subline ?? ""}
                onChange={(e) => onUpdateField("subline", e.target.value)}
                onBlur={onBlurPersist}
                placeholder="Detail keterangan tambahan..."
                className="sc-input"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] text-[#8b95a5]">Lokasi</label>
                  <button
                    type="button"
                    onClick={onToggleLocation}
                    className={`h-5 px-2 rounded text-[10.5px] font-semibold border transition-colors ${
                      isLocationOn
                        ? "bg-[#12281c] border-[#16a34a]/60 text-[#86efac]"
                        : "bg-[#1b202b] border-[#2d3544] text-[#8b95a5] hover:text-white"
                    }`}
                  >
                    {isLocationOn ? "Tampil (L)" : "Sembunyi (L)"}
                  </button>
                </div>
                <input
                  value={stagedFields.location ?? ""}
                  onChange={(e) => onUpdateField("location", e.target.value)}
                  onBlur={onBlurPersist}
                  placeholder="JAKARTA"
                  className="sc-input"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] text-[#8b95a5]">Topik / Kicker</label>
                  <button
                    type="button"
                    onClick={onToggleKicker}
                    className={`h-5 px-2 rounded text-[10.5px] font-semibold border transition-colors ${
                      isKickerOn
                        ? "bg-[#12281c] border-[#16a34a]/60 text-[#86efac]"
                        : "bg-[#1b202b] border-[#2d3544] text-[#8b95a5] hover:text-white"
                    }`}
                  >
                    {isKickerOn ? "Tampil (T)" : "Sembunyi (T)"}
                  </button>
                </div>
                <input
                  value={stagedFields.kicker ?? ""}
                  onChange={(e) => onUpdateField("kicker", e.target.value)}
                  onBlur={onBlurPersist}
                  placeholder="UTAMA"
                  className="sc-input"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
