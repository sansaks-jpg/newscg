import { useEffect } from "react";
import { X } from "lucide-react";

export const STUDIO_HOTKEYS: ReadonlyArray<{ key: string; desc: string; group: string }> = [
  { key: "Space / Enter", desc: "TAKE / UPDATE ke Program", group: "Transisi" },
  { key: "U", desc: "Update teks Live tanpa animasi ulang", group: "Transisi" },
  { key: "Esc / C", desc: "CLEAR Lower Third dari Program", group: "Transisi" },
  { key: "↑ / ↓", desc: "Pilih berita sebelumnya / berikutnya", group: "Navigasi" },
  { key: "→ / ←", desc: "TAKE/OUT cue atau pindah headline Highlight", group: "Navigasi" },
  { key: "H", desc: "Mode Headline Saja", group: "Preview CG" },
  { key: "T / L / D", desc: "Toggle Topik / Lokasi / Detail", group: "Preview CG" },
  { key: "K", desc: "Stage SOT Narasumber", group: "Preview CG" },
  { key: "PgUp / PgDn", desc: "Pilih SOT sebelumnya / berikutnya", group: "Preview CG" },
  { key: "P / O", desc: "Stage News Anchor / Reporter Lapangan", group: "Preview CG" },
  { key: "R / Ctrl+Z", desc: "Reset cue / Batalkan edit Preview", group: "Preview CG" },
  { key: "1 – 4", desc: "Stage Logo / Live / Ticker / Cuaca", group: "Master" },
  { key: "M", desc: "Apply perubahan Master ke Program", group: "Master" },
  { key: "5", desc: "All Live Branding (Logo + Ticker + Cuaca)", group: "Master" },
  { key: "0", desc: "Mute / Restore semua layer Master", group: "Master" },
  { key: "E", desc: "Toggle Mode Pad Besar", group: "Antarmuka" }
];

interface HotkeysModalProps {
  onClose: () => void;
}

export function HotkeysModal({ onClose }: HotkeysModalProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pintasan Keyboard"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[#151922] border border-[#2d3544] rounded-md overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-[#252b37] flex items-center justify-between">
          <span className="font-bold text-[13px] text-white">Pintasan Keyboard Operator</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="w-6 h-6 rounded hover:bg-[#232938] text-[#8b95a5] hover:text-white inline-flex items-center justify-center"
          >
            <X size={14} />
          </button>
        </div>

        <div className="p-3 max-h-[70vh] overflow-y-auto flex flex-col gap-1">
          {STUDIO_HOTKEYS.map((item) => (
            <div
              key={item.key}
              className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#0e1117] border border-[#1e2430]"
            >
              <span className="sc-mono font-bold text-white text-[11px]">{item.key}</span>
              <span className="text-[#94a3b8] text-[11.5px]">{item.desc}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
