import { useState } from "react";
import { X } from "lucide-react";
import type { BroadcastTemplateId, Rundown } from "@newscg/shared";
import { api, mutate } from "../../api";

interface CreateRundownModalProps {
  onClose: () => void;
  onCreated: (rundownId: string) => Promise<void>;
}

export function CreateRundownModal({ onClose, onCreated }: CreateRundownModalProps) {
  const [programName, setProgramName] = useState("");
  const [title, setTitle] = useState("");
  const [scheduleDate, setScheduleDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [scheduleTime, setScheduleTime] = useState("18:00");
  const [template, setTemplate] = useState<BroadcastTemplateId>("liputan7");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!programName.trim()) {
      setFormError("Nama program wajib diisi.");
      return;
    }
    setFormError("");
    setSubmitting(true);
    try {
      const created = await mutate<Rundown>("/api/rundowns", "POST", {
        programName: programName.trim(),
        title: title.trim() || "Edisi Siaran",
        broadcastSchedule: scheduleDate
          ? { date: scheduleDate, time: scheduleTime || "18:00", timezone: "WIB" }
          : null,
        items: [
          {
            slug: "HL-01",
            title: "Berita Pembuka",
            format: "PKG",
            cgRequired: true,
            estimatedDurationSeconds: 90,
            sortOrder: 0,
            graphics: [
              {
                templateType: "HEADLINE",
                sortOrder: 0,
                draftFields: {
                  headline: `${programName.trim().toUpperCase()} — SIARAN LANGSUNG`,
                  subline: title.trim() || "Laporan Utama Hari Ini",
                  kicker: "UTAMA",
                  showKicker: "true",
                  location: "JAKARTA",
                  showLocation: "true",
                  layoutStyle: "sub"
                }
              }
            ]
          }
        ]
      });
      await api(`/api/live/master?session=${encodeURIComponent(created.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ broadcastTemplate: template })
      }).catch(() => {});
      await onCreated(created.id);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Gagal membuat rundown baru."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Buat Rundown Baru"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[#151922] border border-[#2d3544] rounded-md overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-[#252b37] flex items-center justify-between">
          <span className="font-bold text-[13.5px] text-white">Buat Rundown Baru</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="w-6 h-6 rounded hover:bg-[#232938] text-[#8b95a5] hover:text-white inline-flex items-center justify-center"
          >
            <X size={14} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 flex flex-col gap-3">
          {formError && (
            <div className="p-2.5 rounded bg-[#2c1417] border border-[#991b1b] text-[#fca5a5] text-[12px]">
              {formError}
            </div>
          )}

          <div>
            <label className="block text-[11.5px] text-[#8b95a5] mb-1">
              Nama Program *
            </label>
            <input
              autoFocus
              value={programName}
              onChange={(e) => setProgramName(e.target.value)}
              placeholder="Contoh: LIPUTAN 7 PETANG"
              className="sc-input"
            />
          </div>

          <div>
            <label className="block text-[11.5px] text-[#8b95a5] mb-1">
              Judul / Edisi
            </label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Edisi Utama"
              className="sc-input"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11.5px] text-[#8b95a5] mb-1">
                Tanggal Tayang
              </label>
              <input
                type="date"
                value={scheduleDate}
                onChange={(e) => setScheduleDate(e.target.value)}
                className="sc-input"
              />
            </div>
            <div>
              <label className="block text-[11.5px] text-[#8b95a5] mb-1">
                Jam Tayang (WIB)
              </label>
              <input
                type="time"
                value={scheduleTime}
                onChange={(e) => setScheduleTime(e.target.value)}
                className="sc-input"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11.5px] text-[#8b95a5] mb-1">
              Paket Template Grafis
            </label>
            <select
              value={template}
              onChange={(e) => setTemplate(e.target.value as BroadcastTemplateId)}
              className="sc-select"
            >
              <option value="liputan7">Liputan 7</option>
              <option value="cnn">CNN</option>
              <option value="bcc">BCC News</option>
              <option value="radar-berita">Radar Berita</option>
            </select>
          </div>

          <div className="pt-2 border-t border-[#252b37] flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 px-3 rounded bg-[#1b202b] hover:bg-[#252c3b] border border-[#2d3544] text-[#cbd5e1] text-[12px] font-semibold"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-8 px-4 rounded bg-[#16a34a] hover:bg-[#15803d] text-white text-[12px] font-semibold"
            >
              {submitting ? "Membuat..." : "Buat & Buka Kontrol"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
