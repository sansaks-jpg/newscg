import { useEffect, useRef, useState } from "react";
import { Save, Upload } from "lucide-react";
import type {
  BroadcastTemplateId,
  MasterOverlayState,
  TimezoneMode
} from "@newscg/shared";
import {
  broadcastLogoUploadSpec,
  masterControlPatch,
  selectBroadcastColorTheme,
  selectBroadcastTemplate,
  usesGlobalTickerTemplate
} from "@newscg/shared";
import { Liputan7Settings } from "../../Liputan7Settings";
import { BroadcastColorThemePicker } from "../../VisualTemplatePicker";

const TEMPLATES: ReadonlyArray<{ id: BroadcastTemplateId; name: string; desc: string }> = [
  { id: "liputan7", name: "Liputan 7", desc: "Burgundy–Ivory modern, ticker per-rundown + cuaca" },
  { id: "cnn", name: "CNN", desc: "Merah–Hitam klasik newsroom, ticker per-rundown" },
  { id: "bcc", name: "BCC News", desc: "Maroon–Krem editorial, ticker global" },
  { id: "radar-berita", name: "Radar Berita", desc: "Biru–Merah dinamis, ticker global" }
];

interface TemplateSettingsPanelProps {
  master: MasterOverlayState;
  onUpdateMaster: (patch: Partial<MasterOverlayState>) => Promise<void>;
  onToast: (msg: string) => void;
}

function clampTickerSpeed(raw: string | number | undefined): number {
  if (typeof raw === "string" && raw.trim() === "") return 85;
  const parsed = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(parsed)) return 85;
  return Math.max(30, Math.min(250, Math.round(parsed)));
}

export function TemplateSettingsPanel({
  master,
  onUpdateMaster,
  onToast
}: TemplateSettingsPanelProps) {
  const [draft, setDraft] = useState<MasterOverlayState>({ ...master });
  const [tickerSpeedInput, setTickerSpeedInput] = useState<string>(() =>
    String(master.tickerSpeed ?? 85)
  );
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraft({ ...master });
    setTickerSpeedInput(String(master.tickerSpeed ?? 85));
  }, [master]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const nextDraft = usesGlobalTickerTemplate(draft.broadcastTemplate)
        ? { ...draft, tickerSpeed: clampTickerSpeed(tickerSpeedInput) }
        : draft;
      if (usesGlobalTickerTemplate(draft.broadcastTemplate)) {
        setTickerSpeedInput(String(nextDraft.tickerSpeed ?? 85));
        setDraft(nextDraft);
      }
      const patch = masterControlPatch(nextDraft);
      await onUpdateMaster(patch);
      onToast("Identitas & template siaran disimpan.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Gagal menyimpan pengaturan.");
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || uploading) return;
    if (file.size > broadcastLogoUploadSpec.maxBytes) {
      onToast(
        `Ukuran logo melebihi batas ${broadcastLogoUploadSpec.maxBytes / (1024 * 1024)} MB.`
      );
      return;
    }
    setUploading(true);
    fetch("/api/uploads/logo", {
      method: "POST",
      headers: { "Content-Type": file.type || "image/png" },
      body: file
    })
      .then(async (res) => {
        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson.error || "Gagal mengunggah logo.");
        }
        return res.json();
      })
      .then((data) => {
        setDraft((prev) => ({ ...prev, logoType: "image", logoImage: data.url }));
        onToast("Logo diunggah. Klik Simpan untuk menerapkan.");
      })
      .catch((err: unknown) => {
        onToast(err instanceof Error ? err.message : "Gagal mengunggah logo.");
      })
      .finally(() => setUploading(false));
  };

  return (
    <div className="sc-panel p-5 flex flex-col gap-5 max-w-2xl">
      <div className="flex items-start justify-between gap-4 border-b border-[#252b37] pb-3.5">
        <div>
          <h2 className="text-[14px] font-bold text-white m-0">Template & Identitas Siaran</h2>
          <p className="text-[12px] text-[#8b95a5] mt-0.5 mb-0">
            Pilih paket grafis, identitas brand, zona waktu, dan logo untuk sesi ini.
          </p>
        </div>
        <button
          type="button"
          disabled={saving || uploading}
          onClick={() => void handleSave()}
          className="h-8 px-3.5 rounded bg-[#2563eb] hover:bg-[#1d4ed8] text-white font-semibold text-[12px] inline-flex items-center gap-1.5 shrink-0 transition-colors"
        >
          <Save size={13} />
          <span>{saving ? "Menyimpan..." : "Simpan"}</span>
        </button>
      </div>

      {/* Template Grid */}
      <div>
        <span className="block text-[11.5px] font-semibold text-[#cbd5e1] mb-2">
          Paket Template Grafis
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {TEMPLATES.map((tpl) => {
            const active = draft.broadcastTemplate === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                disabled={saving}
                onClick={() =>
                  setDraft((cur) => {
                    const next = selectBroadcastTemplate(cur, tpl.id);
                    setTickerSpeedInput(String(next.tickerSpeed ?? 85));
                    return next;
                  })
                }
                className={`p-3 rounded border text-left transition-colors ${
                  active
                    ? "bg-[#1a253b] border-[#3b82f6] text-white"
                    : "bg-[#0e1117] border-[#252b37] text-[#cbd5e1] hover:bg-[#171c26]"
                }`}
              >
                <div className="font-bold text-[12.5px]">{tpl.name}</div>
                <div className="text-[11px] text-[#8b95a5] mt-0.5">{tpl.desc}</div>
              </button>
            );
          })}
        </div>
      </div>

      {draft.broadcastTemplate === "liputan7" && (
        <div className="p-3 rounded bg-[#0e1117] border border-[#252b37]">
          <Liputan7Settings
            master={draft}
            disabled={saving}
            onChange={setDraft}
            onBusyChange={setUploading}
          />
        </div>
      )}

      {(!draft.broadcastTemplate || draft.broadcastTemplate === "cnn") && (
        <div className="p-3 rounded bg-[#0e1117] border border-[#252b37]">
          <BroadcastColorThemePicker
            value={draft.colorTheme}
            disabled={saving}
            onChange={(colorTheme) =>
              setDraft((cur) => selectBroadcastColorTheme(cur, colorTheme))
            }
          />
        </div>
      )}

      {/* Brand & Timezone */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11.5px] text-[#8b95a5] mb-1">
            Nama Brand / Badge Ticker
          </label>
          <input
            value={draft.brandText || ""}
            onChange={(e) => setDraft((d) => ({ ...d, brandText: e.target.value }))}
            placeholder="NEWSROOM"
            className="sc-input"
          />
        </div>

        <div>
          <label className="block text-[11.5px] text-[#8b95a5] mb-1">Zona Waktu</label>
          <div className="flex gap-2">
            <select
              value={draft.timezone}
              onChange={(e) =>
                setDraft((d) => ({ ...d, timezone: e.target.value as TimezoneMode }))
              }
              className="sc-select"
            >
              <option value="WIB">WIB (UTC+7)</option>
              <option value="WITA">WITA (UTC+8)</option>
              <option value="WIT">WIT (UTC+9)</option>
              <option value="CUSTOM">Custom</option>
            </select>
            {draft.timezone === "CUSTOM" && (
              <input
                value={draft.customTimezoneLabel || ""}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, customTimezoneLabel: e.target.value }))
                }
                placeholder="Label"
                className="sc-input w-24"
              />
            )}
          </div>
        </div>
      </div>

      {/* Logo Type & Upload */}
      <div className="border-t border-[#252b37] pt-4 flex flex-col gap-3">
        <span className="text-[11.5px] font-semibold text-[#cbd5e1]">Logo Siaran</span>
        <div className="inline-flex bg-[#0b0e14] border border-[#252b37] rounded p-0.5 self-start">
          <button
            type="button"
            onClick={() => setDraft((d) => ({ ...d, logoType: "text" }))}
            className={`h-7 px-3 rounded text-[12px] font-semibold ${
              draft.logoType !== "image"
                ? "bg-[#2563eb] text-white"
                : "text-[#8b95a5] hover:text-white"
            }`}
          >
            Teks
          </button>
          <button
            type="button"
            onClick={() => setDraft((d) => ({ ...d, logoType: "image" }))}
            className={`h-7 px-3 rounded text-[12px] font-semibold ${
              draft.logoType === "image"
                ? "bg-[#2563eb] text-white"
                : "text-[#8b95a5] hover:text-white"
            }`}
          >
            Gambar Kustom
          </button>
        </div>

        {draft.logoType !== "image" ? (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-[#8b95a5] mb-1">Teks Utama</label>
              <input
                value={draft.logoText || ""}
                onChange={(e) => setDraft((d) => ({ ...d, logoText: e.target.value }))}
                placeholder="CNN"
                className="sc-input"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#8b95a5] mb-1">Sub-Logo</label>
              <input
                value={draft.logoSub || ""}
                onChange={(e) => setDraft((d) => ({ ...d, logoSub: e.target.value }))}
                placeholder="Indonesia"
                className="sc-input"
              />
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3 p-3 rounded bg-[#0e1117] border border-dashed border-[#323a4a]">
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/svg+xml,image/jpeg,image/webp"
              className="hidden"
              onChange={handleLogoUpload}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
              className="h-8 px-3 rounded bg-[#1b202b] hover:bg-[#252c3b] border border-[#2d3544] text-white text-[12px] font-semibold inline-flex items-center gap-1.5"
            >
              <Upload size={13} />
              <span>{uploading ? "Mengunggah..." : "Pilih Gambar Logo"}</span>
            </button>
            <span className="text-[11.5px] text-[#8b95a5]">
              PNG transparan / SVG, maks {broadcastLogoUploadSpec.maxBytes / (1024 * 1024)} MB.
            </span>
          </div>
        )}
      </div>

      {usesGlobalTickerTemplate(draft.broadcastTemplate) && (
        <div className="border-t border-[#252b37] pt-4 flex flex-col gap-3">
          <div>
            <label className="block text-[11.5px] text-[#8b95a5] mb-1">
              Teks Ticker Global ({(draft.broadcastTemplate || "bcc").toUpperCase()})
            </label>
            <textarea
              rows={2}
              value={draft.tickerText || ""}
              onChange={(e) => setDraft((d) => ({ ...d, tickerText: e.target.value }))}
              className="sc-input"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11.5px] text-[#8b95a5]">
                Kecepatan Ticker Global
              </label>
              <span className="sc-mono text-[11px] text-[#cbd5e1]">
                {draft.tickerSpeed ?? 85} px/s
              </span>
            </div>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={30}
                max={250}
                step={5}
                value={draft.tickerSpeed ?? 85}
                onChange={(e) => {
                  const clamped = clampTickerSpeed(e.target.value);
                  setTickerSpeedInput(String(clamped));
                  setDraft((d) => ({ ...d, tickerSpeed: clamped }));
                }}
                className="flex-1 accent-[#2563eb]"
              />
              <input
                type="number"
                min={30}
                max={250}
                step={5}
                value={tickerSpeedInput}
                onChange={(e) => {
                  const raw = e.target.value;
                  setTickerSpeedInput(raw);
                  const parsed = Number(raw);
                  if (raw.trim() !== "" && Number.isFinite(parsed) && parsed >= 30 && parsed <= 250) {
                    setDraft((d) => ({ ...d, tickerSpeed: Math.round(parsed) }));
                  }
                }}
                onBlur={() => {
                  const clamped = clampTickerSpeed(tickerSpeedInput);
                  setTickerSpeedInput(String(clamped));
                  setDraft((d) => ({ ...d, tickerSpeed: clamped }));
                }}
                className="sc-input w-20 text-right sc-mono"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
