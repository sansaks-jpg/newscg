import { Copy, ExternalLink } from "lucide-react";
import type { LiveState, MasterOverlayState, OutputFrameRate } from "@newscg/shared";
import type { CanvasBackdrop, UiMode } from "../../uiPreferences";
import { buildOutputUrl } from "../routing";

interface OutputSettingsPanelProps {
  sessionId: string;
  live: LiveState;
  master: MasterOverlayState;
  canvasBackdrop: CanvasBackdrop;
  uiMode: UiMode;
  onChangeCanvasBackdrop: (backdrop: CanvasBackdrop) => void;
  onChangeUiMode: (mode: UiMode) => void;
  onUpdateMaster: (patch: Partial<MasterOverlayState>) => Promise<void>;
  onCopyOutputUrl: (sessionId: string) => Promise<void>;
}

export function OutputSettingsPanel({
  sessionId,
  live,
  master,
  canvasBackdrop,
  uiMode,
  onChangeCanvasBackdrop,
  onChangeUiMode,
  onUpdateMaster,
  onCopyOutputUrl
}: OutputSettingsPanelProps) {
  const outputUrl = buildOutputUrl(sessionId);

  return (
    <div className="sc-panel p-5 flex flex-col gap-5 max-w-2xl">
      {/* Browser Source URL */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[14px] font-bold text-white m-0">
              Browser Source Output (OBS / vMix / CasparCG)
            </h2>
            <p className="text-[12px] text-[#8b95a5] mt-0.5 mb-0">
              Tempel URL berikut pada Browser Source resolusi 1920×1080 dengan latar transparan.
            </p>
          </div>
          <span
            className={`sc-mono text-[11.5px] font-bold shrink-0 ${
              live.overlayClientsCount > 0 ? "text-[#22c55e]" : "text-[#8b95a5]"
            }`}
          >
            {live.overlayClientsCount} terhubung
          </span>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 mt-1">
          <input
            readOnly
            value={outputUrl}
            onFocus={(e) => e.currentTarget.select()}
            className="sc-input sc-mono text-[12px] text-[#93c5fd] flex-1"
          />
          <button
            type="button"
            onClick={() => void onCopyOutputUrl(sessionId)}
            className="h-8 px-3.5 rounded bg-[#2563eb] hover:bg-[#1d4ed8] text-white font-semibold text-[12px] inline-flex items-center gap-1.5 shrink-0 transition-colors"
          >
            <Copy size={13} />
            <span>Salin URL</span>
          </button>
          <button
            type="button"
            onClick={() => window.open(outputUrl, "_blank")}
            className="h-8 px-3 rounded bg-[#1b202b] hover:bg-[#252c3b] border border-[#2d3544] text-[#cbd5e1] hover:text-white font-semibold text-[12px] inline-flex items-center gap-1.5 shrink-0 transition-colors"
          >
            <span>Buka Output</span>
            <ExternalLink size={12} />
          </button>
        </div>
      </div>

      {/* Output FPS */}
      <div className="border-t border-[#252b37] pt-4 flex items-center justify-between gap-4">
        <div>
          <div className="text-[12.5px] font-semibold text-white">Target Frame Rate Output</div>
          <div className="text-[11.5px] text-[#8b95a5]">
            Samakan dengan Master Frame Rate proyek vMix/OBS Anda.
          </div>
        </div>
        <div className="inline-flex bg-[#0b0e14] border border-[#252b37] rounded p-0.5 shrink-0">
          {([25, 30, 60] as OutputFrameRate[]).map((fps) => (
            <button
              key={fps}
              type="button"
              onClick={() => void onUpdateMaster({ outputFps: fps })}
              className={`h-7 px-3 rounded sc-mono text-[12px] font-semibold ${
                (master.outputFps || 30) === fps
                  ? "bg-[#2563eb] text-white"
                  : "text-[#8b95a5] hover:text-white"
              }`}
            >
              {fps}p
            </button>
          ))}
        </div>
      </div>

      {/* Monitor Backdrop */}
      <div className="border-t border-[#252b37] pt-4 flex items-center justify-between gap-4">
        <div>
          <div className="text-[12.5px] font-semibold text-white">Latar Monitor Preview/Program</div>
          <div className="text-[11.5px] text-[#8b95a5]">
            Hanya untuk operator. Layar /output selalu 100% transparan.
          </div>
        </div>
        <div className="inline-flex bg-[#0b0e14] border border-[#252b37] rounded p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => onChangeCanvasBackdrop("grid")}
            className={`h-7 px-3 rounded text-[12px] font-semibold ${
              canvasBackdrop === "grid"
                ? "bg-[#2563eb] text-white"
                : "text-[#8b95a5] hover:text-white"
            }`}
          >
            Grid Transparan
          </button>
          <button
            type="button"
            onClick={() => onChangeCanvasBackdrop("studio")}
            className={`h-7 px-3 rounded text-[12px] font-semibold ${
              canvasBackdrop === "studio"
                ? "bg-[#2563eb] text-white"
                : "text-[#8b95a5] hover:text-white"
            }`}
          >
            Studio
          </button>
        </div>
      </div>

      {/* UI Mode */}
      <div className="border-t border-[#252b37] pt-4 flex items-center justify-between gap-4">
        <div>
          <div className="text-[12.5px] font-semibold text-white">Mode Antarmuka</div>
          <div className="text-[11.5px] text-[#8b95a5]">
            Beralih ke antarmuka klasik jika diperlukan untuk kompatibilitas lama.
          </div>
        </div>
        <div className="inline-flex bg-[#0b0e14] border border-[#252b37] rounded p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => onChangeUiMode("studio")}
            className={`h-7 px-3 rounded text-[12px] font-semibold ${
              uiMode === "studio"
                ? "bg-[#2563eb] text-white"
                : "text-[#8b95a5] hover:text-white"
            }`}
          >
            Studio (Default)
          </button>
          <button
            type="button"
            onClick={() => onChangeUiMode("classic")}
            className={`h-7 px-3 rounded text-[12px] font-semibold ${
              uiMode === "classic"
                ? "bg-[#2563eb] text-white"
                : "text-[#8b95a5] hover:text-white"
            }`}
          >
            Klasik
          </button>
        </div>
      </div>
    </div>
  );
}
