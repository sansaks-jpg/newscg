import { RotateCcw } from "lucide-react";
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
  onToggleDetail,
  onToggleKicker,
  onToggleLocation
}: PreviewEditorProps) {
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
        <div className="grid grid-cols-4 bg-[#0b0e14] border border-[#252b37] rounded p-0.5 gap-0.5">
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

        {presetMode !== "cue" ? (
          <div className="p-3.5 rounded bg-[#0e1117] border border-[#252b37]">
            <div className="text-[11px] uppercase tracking-wider text-[#606a7a] font-semibold mb-1">
              {presetMode === "anchor" ? "Preset News Anchor (P)" : "Preset Reporter Lapangan (O)"}
            </div>
            <div className="text-[14px] font-bold text-white">
              {presetMode === "anchor"
                ? anchorDefaults.name || "(Nama Anchor belum diatur)"
                : reporterDefaults.name || "(Nama Reporter belum diatur)"}
            </div>
            <div className="text-[12px] text-[#8b95a5] mt-0.5">
              {presetMode === "anchor"
                ? anchorDefaults.role
                : `${reporterDefaults.role}${reporterDefaults.location ? ` · ${reporterDefaults.location}` : ""}`}
            </div>
            <div className="text-[11px] text-[#606a7a] mt-2">
              Tekan <span className="sc-mono text-[#cbd5e1]">Space</span> untuk TAKE langsung ke Program, atau ubah nama default di tab Pengaturan.
            </div>
          </div>
        ) : !activeCue ? (
          <div className="text-[12px] text-[#606a7a] p-6 text-center">
            Pilih berita di daftar kiri untuk mulai menyunting Preview.
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {(activeCue.templateType === "SOT" || activeCue.templateType === "REPORTER") && (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-[#8b95a5] mb-1">Nama Narasumber</label>
                  <input
                    value={stagedFields.name ?? ""}
                    onChange={(e) => onUpdateField("name", e.target.value)}
                    onBlur={onBlurPersist}
                    placeholder="Nama lengkap..."
                    className="sc-input font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#8b95a5] mb-1">Jabatan / Keterangan</label>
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
