import { useEffect, useState } from "react";
import type { MasterOverlayState, Rundown } from "@newscg/shared";
import { usesGlobalTickerTemplate } from "@newscg/shared";

interface RundownTickerBarProps {
  rundown: Rundown;
  master: MasterOverlayState;
  onSaveTicker: (text: string, speedMode: "auto" | "manual", speed: number) => Promise<void>;
  onApplyTickerLive: (text: string, speedMode: "auto" | "manual", speed: number) => Promise<void>;
}

export function RundownTickerBar({
  rundown,
  master,
  onSaveTicker,
  onApplyTickerLive
}: RundownTickerBarProps) {
  const isGlobal = usesGlobalTickerTemplate(master.broadcastTemplate);
  const initialText = isGlobal
    ? master.tickerText || ""
    : rundown.ticker?.text || "";
  const initialSpeed = isGlobal
    ? master.tickerSpeed ?? 85
    : rundown.ticker?.speed ?? 80;
  const initialMode = isGlobal
    ? "manual"
    : rundown.ticker?.speedMode || "auto";

  const [text, setText] = useState(initialText);
  const [speedMode, setSpeedMode] = useState<"auto" | "manual">(initialMode);
  const [speed, setSpeed] = useState(initialSpeed);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setText(initialText);
    setSpeed(initialSpeed);
    setSpeedMode(initialMode);
  }, [rundown.id, initialText, initialSpeed, initialMode]);

  const copyFromRundown = () => {
    const joined = rundown.items
      .map(
        (item) =>
          item.graphics.find((g) => g.templateType !== "SOT")?.draftFields?.headline ||
          item.title
      )
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
      .join("  •  ");
    if (joined) setText(joined);
  };

  return (
    <div className="px-3.5 py-2.5 border-t border-[#252b37] bg-[#11151d] flex flex-col gap-2 shrink-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11.5px] font-semibold text-[#cbd5e1]">
          {isGlobal ? "Ticker Global Template" : "Ticker Rundown"}
        </span>

        <div className="flex items-center gap-2">
          {!isGlobal && (
            <button
              type="button"
              onClick={() => setSpeedMode((m) => (m === "auto" ? "manual" : "auto"))}
              className="h-6 px-2 rounded bg-[#1b202b] border border-[#2d3544] text-[11px] text-[#cbd5e1] hover:text-white"
            >
              Kecepatan: {speedMode === "auto" ? "Auto" : `${speed} px/s`}
            </button>
          )}

          {(isGlobal || speedMode === "manual") && (
            <div className="flex items-center gap-1.5">
              <span className="sc-mono text-[11px] text-[#8b95a5]">{speed} px/s</span>
              <input
                type="range"
                min={55}
                max={120}
                step={5}
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
                className="w-20 accent-[#2563eb]"
              />
            </div>
          )}

          <button
            type="button"
            onClick={copyFromRundown}
            className="h-7 px-2.5 rounded bg-[#1b202b] hover:bg-[#252c3b] border border-[#2d3544] text-[#cbd5e1] text-[11.5px] font-semibold"
          >
            Salin dari Berita
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onSaveTicker(text, speedMode, speed);
              } finally {
                setBusy(false);
              }
            }}
            className="h-7 px-2.5 rounded bg-[#1b202b] hover:bg-[#252c3b] border border-[#2d3544] text-white text-[11.5px] font-semibold"
          >
            Simpan
          </button>

          <button
            type="button"
            disabled={busy || !text.trim()}
            onClick={async () => {
              setBusy(true);
              try {
                await onApplyTickerLive(text, speedMode, speed);
              } finally {
                setBusy(false);
              }
            }}
            className="h-7 px-3 rounded bg-[#1d335c] hover:bg-[#2563eb] border border-[#2b4980] text-[#dbeafe] hover:text-white text-[11.5px] font-semibold transition-colors"
          >
            Tayang Segera
          </button>
        </div>
      </div>

      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Masukkan teks ticker berita (pisahkan dengan • )..."
        className="sc-input text-[12px]"
      />
    </div>
  );
}
