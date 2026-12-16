import { useEffect, useState } from "react";
import type { MasterOverlayState, Rundown } from "@newscg/shared";
import { usesGlobalTickerTemplate } from "@newscg/shared";
import type { MasterLayerItem } from "./useKontrolState";

interface MasterOverlayDeckProps {
  rundown: Rundown;
  master: MasterOverlayState;
  layers: MasterLayerItem[];
  hasMasterDiff: boolean;
  masterMuted: boolean;
  flashedKey: string | null;
  onToggleLayer: (id: MasterLayerItem["id"]) => void;
  onApplyMaster: () => void;
  onActivateAllBranding: () => void;
  onToggleMasterMute: () => void;
  onApplyTicker: (text: string) => Promise<void>;
}

export function MasterOverlayDeck({
  rundown,
  master,
  layers,
  hasMasterDiff,
  masterMuted,
  flashedKey,
  onToggleLayer,
  onApplyMaster,
  onActivateAllBranding,
  onToggleMasterMute,
  onApplyTicker
}: MasterOverlayDeckProps) {
  const isGlobalTicker = usesGlobalTickerTemplate(master.broadcastTemplate);
  const currentTickerText = isGlobalTicker
    ? master.tickerText || ""
    : rundown.ticker?.text || "";

  const [tickerDraft, setTickerDraft] = useState(currentTickerText);
  const [applyingTicker, setApplyingTicker] = useState(false);

  useEffect(() => {
    setTickerDraft(currentTickerText);
  }, [currentTickerText, rundown.id]);

  const buildFromRundown = () => {
    const headlines = rundown.items
      .map(
        (item) =>
          item.graphics.find((g) => g.templateType !== "SOT")?.draftFields?.headline ||
          item.title
      )
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    if (headlines.length > 0) {
      setTickerDraft(headlines.join("  •  "));
    }
  };

  return (
    <aside className="sc-panel flex flex-col min-h-0 overflow-hidden">
      <div className="sc-panel-head">
        <span className="font-semibold text-[12px] text-white">Overlay Master</span>
        <button
          type="button"
          onClick={onToggleMasterMute}
          className={`h-6 px-2 rounded text-[11px] font-semibold border transition-colors ${
            masterMuted
              ? "bg-[#dc2626] border-[#ef4444] text-white"
              : "bg-[#1b202b] border-[#2d3544] text-[#94a3b8] hover:text-white"
          } ${flashedKey === "M_0" ? "sc-flashed" : ""}`}
        >
          {masterMuted ? "Unmute (0)" : "Mute (0)"}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-2">
        {/* 2x2 Hardware-style Master Keyer Grid */}
        <div className="grid grid-cols-2 gap-1.5">
          {layers.map((layer) => {
            const diff = layer.pvw !== layer.pgm;
            const statusLabel = layer.pgm ? "LIVE" : layer.pvw ? "SIAP" : "OFF";
            const statusColor = layer.pgm
              ? "text-[#f87171]"
              : layer.pvw
                ? "text-[#f59e0b]"
                : "text-[#606a7a]";

            return (
              <button
                key={layer.id}
                type="button"
                onClick={() => onToggleLayer(layer.id)}
                className={`p-2.5 rounded border text-left flex flex-col justify-between gap-2 min-h-[58px] transition-colors ${
                  diff
                    ? "bg-[#261d0e] border-[#d97706] text-white"
                    : layer.pgm
                      ? "bg-[#11261a] border-[#16a34a] text-white"
                      : "bg-[#0e1117] border-[#252b37] text-[#cbd5e1] hover:bg-[#19202d]"
                } ${flashedKey === `M_${layer.id}` ? "sc-flashed" : ""}`}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="sc-mono text-[11px] font-bold text-[#8b95a5]">
                    {layer.key}
                  </span>
                  <span className={`sc-mono text-[10px] font-bold ${statusColor}`}>
                    {statusLabel}
                  </span>
                </div>
                <span className="text-[12px] font-semibold leading-tight truncate">
                  {layer.label}
                </span>
              </button>
            );
          })}
        </div>

        {/* Apply (M) & All Live (5) */}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onApplyMaster}
            className={`h-8 rounded font-bold text-[12px] transition-colors ${
              hasMasterDiff
                ? "bg-[#d97706] hover:bg-[#b45309] text-white"
                : "bg-[#2563eb] hover:bg-[#1d4ed8] text-white"
            } ${flashedKey === "M" ? "sc-flashed" : ""}`}
          >
            Apply (M)
          </button>

          <button
            type="button"
            onClick={onActivateAllBranding}
            className={`h-8 rounded bg-[#1b202b] hover:bg-[#252c3b] border border-[#2d3544] text-[#e2e8f0] font-semibold text-[12px] transition-colors ${
              flashedKey === "M_5" ? "sc-flashed" : ""
            }`}
          >
            All Live (5)
          </button>
        </div>

        {/* Inline Quick Ticker Strip */}
        <div className="mt-auto pt-2.5 border-t border-[#252b37] flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-[#8b95a5]">
              {isGlobalTicker ? "Ticker Global" : "Teks Ticker"}
            </span>
            <span
              className={`sc-mono text-[10px] font-bold ${
                master.showTicker ? "text-[#22c55e]" : "text-[#606a7a]"
              }`}
            >
              {master.showTicker ? "LIVE" : "STANDBY"}
            </span>
          </div>

          <input
            value={tickerDraft}
            onChange={(e) => setTickerDraft(e.target.value)}
            placeholder="Ketik teks ticker berjalan..."
            className="sc-input text-[12px]"
          />

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={buildFromRundown}
              className="h-7 rounded bg-[#1b202b] hover:bg-[#252c3b] border border-[#2a3140] text-[#cbd5e1] font-semibold text-[11px] transition-colors"
            >
              Salin Rundown
            </button>
            <button
              type="button"
              disabled={applyingTicker || !tickerDraft.trim()}
              onClick={async () => {
                setApplyingTicker(true);
                try {
                  await onApplyTicker(tickerDraft);
                } finally {
                  setApplyingTicker(false);
                }
              }}
              className="h-7 rounded bg-[#1d335c] hover:bg-[#2563eb] border border-[#2b4980] text-[#dbeafe] hover:text-white font-semibold text-[11px] transition-colors"
            >
              {applyingTicker ? "Menerapkan..." : "Tayang Segera"}
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
