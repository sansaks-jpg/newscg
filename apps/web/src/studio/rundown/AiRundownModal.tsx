import { useState } from "react";
import { Check, Copy, Sparkles, X } from "lucide-react";

function getApiBaseUrl(): string {
  if (typeof window === "undefined") return "http://localhost:3001";
  if (window.location.port === "5173") {
    return `${window.location.protocol}//${window.location.hostname}:3001`;
  }
  return window.location.origin;
}

export function buildAiRundownPrompt(apiBaseUrl: string, rundownId?: string): string {
  const cleanBase = (apiBaseUrl || "http://localhost:3001").replace(/\/+$/, "");
  const editNote = rundownId
    ? `\nJika ingin menambah atau menyunting berita pada rundown aktif saat ini, gunakan ID rundown: ${rundownId} (GET/PATCH ${cleanBase}/api/rundowns/${rundownId} atau POST ${cleanBase}/api/rundowns/${rundownId}/items).`
    : "";

  return `Kamu adalah Asisten Produser Siaran Berita & Operator CG untuk NewsCG.
Tugas kamu adalah membaca berkas/naskah rundown siaran yang saya berikan (Excel, PDF, Word, foto rundown, atau teks chat), membedah struktur beritanya, lalu membuat atau memperbarui rundown di server NewsCG melalui REST API.

--- PANDUAN KONEKSI & DOKUMENTASI API ---
1. Base URL Server NewsCG: ${cleanBase}
2. Inspeksi dokumentasi API resmi NewsCG terlebih dahulu:
   - GET ${cleanBase}/api/agent
   - GET ${cleanBase}/api/agent/guide.md
   - GET ${cleanBase}/api/agent/rundown-guide.md
   - GET ${cleanBase}/api/agent/cg-guide.md${editNote}

--- ATURAN PENTING ---
- Buat rundown baru lewat POST ${cleanBase}/api/rundowns dengan header "Content-Type: application/json; charset=utf-8".
- Untuk berita HIGHLIGHT dengan beberapa headline dalam satu berita, buat beberapa grafis HEADLINE di dalam satu item dengan "headlinePresentation": "bulletin", "kicker": "HIGHLIGHT", "showKicker": "true".
- Setelah selesai membuat/menyunting, lakukan readback GET ${cleanBase}/api/rundowns/<ID> untuk verifikasi.
- Jangan menayangkan (TAKE) ke Program tanpa instruksi langsung.

--- MATERI RUNDOWN DARI SAYA ---
[TEMPELKAN / LAMPIRKAN RUNDOWN DI BAWAH INI]`;
}

async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fallback
    }
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

interface AiRundownModalProps {
  rundownId: string;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function AiRundownModal({ rundownId, onClose, onToast }: AiRundownModalProps) {
  const [copied, setCopied] = useState(false);
  const baseUrl = getApiBaseUrl();
  const prompt = buildAiRundownPrompt(baseUrl, rundownId);

  const handleCopy = async () => {
    const ok = await copyText(prompt);
    if (ok) {
      setCopied(true);
      onToast("Prompt AI Agent berhasil disalin ke clipboard.");
      setTimeout(() => setCopied(false), 2000);
    } else {
      onToast("Gagal menyalin otomatis. Silakan blok teks dan salin manual.");
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Buat atau Edit Rundown dengan AI"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-[#151922] border border-[#2d3544] rounded-md overflow-hidden flex flex-col max-h-[85vh]"
      >
        <div className="px-4 py-3 border-b border-[#252b37] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles size={15} className="text-[#60a5fa]" />
            <span className="font-bold text-[13.5px] text-white">
              Tambah / Edit Rundown dengan AI Agent
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="w-6 h-6 rounded hover:bg-[#232938] text-[#8b95a5] hover:text-white inline-flex items-center justify-center"
          >
            <X size={14} />
          </button>
        </div>

        <div className="p-4 flex-1 overflow-y-auto flex flex-col gap-3">
          <p className="text-[12px] text-[#94a3b8] m-0">
            Salin prompt di bawah ini lalu tempelkan ke AI Agent (Claude, ChatGPT, Antigravity,
            Codex, dll.) bersama file rundown (Excel/PDF/Word/foto/teks). AI akan langsung
            mengisi atau menyunting rundown <span className="sc-mono text-white">#{rundownId}</span>{" "}
            melalui REST API NewsCG.
          </p>

          <div className="p-2.5 rounded bg-[#0e1117] border border-[#252b37] flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
            <span className="text-[#8b95a5]">
              API Discovery:{" "}
              <code className="sc-mono text-[#93c5fd]">{baseUrl}/api/agent</code>
            </span>
            <span className="sc-mono text-[#606a7a]">ID Sesi: {rundownId}</span>
          </div>

          <textarea
            readOnly
            rows={13}
            value={prompt}
            onFocus={(e) => e.currentTarget.select()}
            className="sc-input sc-mono text-[11.5px] leading-relaxed resize-none"
          />
        </div>

        <div className="px-4 py-3 border-t border-[#252b37] bg-[#11151d] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3 rounded bg-[#1b202b] hover:bg-[#252c3b] border border-[#2d3544] text-[#cbd5e1] text-[12px] font-semibold"
          >
            Tutup
          </button>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="h-8 px-4 rounded bg-[#2563eb] hover:bg-[#1d4ed8] text-white text-[12px] font-semibold inline-flex items-center gap-1.5"
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
            <span>{copied ? "Prompt Disalin" : "Salin Prompt AI"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
