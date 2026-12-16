import { useEffect } from "react";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

interface StudioToastProps {
  message: string;
  onClose: () => void;
}

function detectTone(message: string): "error" | "success" | "info" {
  const lower = message.toLowerCase();
  if (
    lower.includes("gagal") ||
    lower.includes("error") ||
    lower.includes("tidak") ||
    lower.includes("terputus") ||
    lower.includes("wajib") ||
    lower.includes("belum") ||
    lower.includes("isi nama")
  ) {
    return "error";
  }
  if (
    lower.includes("berhasil") ||
    lower.includes("tersimpan") ||
    lower.includes("disimpan") ||
    lower.includes("disalin") ||
    lower.includes("diterapkan") ||
    lower.includes("ditambahkan") ||
    lower.includes("diduplikasi") ||
    lower.includes("dihapus")
  ) {
    return "success";
  }
  return "info";
}

export function StudioToast({ message, onClose }: StudioToastProps) {
  useEffect(() => {
    if (!message) return;
    const id = setTimeout(onClose, 4200);
    return () => clearTimeout(id);
  }, [message, onClose]);

  if (!message) return null;

  const tone = detectTone(message);
  const styles =
    tone === "error"
      ? {
          border: "border-[#991b1b]",
          accent: "bg-[#dc2626]",
          icon: <AlertTriangle size={15} className="text-[#f87171] shrink-0" />
        }
      : tone === "success"
        ? {
            border: "border-[#166534]",
            accent: "bg-[#16a34a]",
            icon: <CheckCircle2 size={15} className="text-[#4ade80] shrink-0" />
          }
        : {
            border: "border-[#2b4980]",
            accent: "bg-[#2563eb]",
            icon: <Info size={15} className="text-[#60a5fa] shrink-0" />
          };

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-4 right-4 z-[60] max-w-md bg-[#151922] border ${styles.border} rounded-md shadow-2xl overflow-hidden flex items-stretch`}
    >
      <div className={`w-1 shrink-0 ${styles.accent}`} />
      <div className="px-3 py-2.5 flex items-center gap-2.5">
        {styles.icon}
        <span className="text-[12.5px] font-medium text-[#e6eaf0] leading-snug">
          {message}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup notifikasi"
          className="ml-1 w-6 h-6 rounded hover:bg-[#232938] text-[#8b95a5] hover:text-white inline-flex items-center justify-center shrink-0 transition-colors"
        >
          <X size={13} />
        </button>
      </div>
    </div>
  );
}
