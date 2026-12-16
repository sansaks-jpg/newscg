import { HelpCircle, Maximize2, Minimize2, Undo2 } from "lucide-react";

interface SwitcherColumnProps {
  hasPreview: boolean;
  isOnAir: boolean;
  isSameCueOnAir: boolean;
  hasCueDiffOnAir: boolean;
  flashedKey: string | null;
  canUndo: boolean;
  kontrolMode: "edit" | "live";
  blackoutProgress: number;
  onTake: () => void;
  onUpdate: () => void;
  onClear: () => void;
  onAllOut: () => void;
  onStartBlackout: () => void;
  onCancelBlackout: () => void;
  onUndo: () => void;
  onToggleMode: () => void;
  onOpenHelp: () => void;
}

export function SwitcherColumn({
  hasPreview,
  isOnAir,
  isSameCueOnAir,
  hasCueDiffOnAir,
  flashedKey,
  canUndo,
  kontrolMode,
  blackoutProgress,
  onTake,
  onUpdate,
  onClear,
  onAllOut,
  onStartBlackout,
  onCancelBlackout,
  onUndo,
  onToggleMode,
  onOpenHelp
}: SwitcherColumnProps) {
  return (
    <section
      aria-label="Kontrol Transisi"
      className="sc-panel p-2 flex flex-col justify-between gap-2"
    >
      <div className="grid grid-cols-3 lg:grid-cols-1 gap-1.5">
        <button
          type="button"
          disabled={!hasPreview || isSameCueOnAir}
          onClick={onTake}
          className={`h-12 lg:h-14 rounded font-bold text-[13.5px] flex flex-col items-center justify-center leading-tight transition-colors ${
            isSameCueOnAir
              ? "bg-[#122a1c] border border-[#16a34a]/50 text-[#86efac]"
              : "bg-[#16a34a] hover:bg-[#15803d] text-white"
          } ${flashedKey === "TAKE" ? "sc-flashed" : ""}`}
        >
          <span>{isSameCueOnAir ? "SUDAH LIVE" : "TAKE"}</span>
          <span className="sc-mono text-[10px] font-normal opacity-80">
            {isSameCueOnAir ? "Sama dgn PGM" : "Space"}
          </span>
        </button>

        <button
          type="button"
          disabled={!isOnAir || isSameCueOnAir}
          onClick={onUpdate}
          className={`h-12 lg:h-9 rounded border font-bold text-[12px] flex items-center justify-center gap-1.5 transition-colors ${
            hasCueDiffOnAir
              ? "bg-[#d97706] border-[#f59e0b] text-white"
              : "bg-[#1b202b] border-[#2d3544] text-[#f59e0b] hover:bg-[#232a38]"
          } ${flashedKey === "UPDATE" ? "sc-flashed" : ""}`}
        >
          <span>UPDATE</span>
          <span className="sc-mono text-[10px] opacity-75">U</span>
        </button>

        <button
          type="button"
          disabled={!isOnAir}
          onClick={onClear}
          className={`h-12 lg:h-9 rounded border border-[#dc2626]/60 bg-[#1b202b] hover:bg-[#dc2626]/15 text-[#f87171] font-bold text-[12px] flex items-center justify-center gap-1.5 transition-colors ${
            flashedKey === "CLEAR" ? "sc-flashed" : ""
          }`}
        >
          <span>CLEAR</span>
          <span className="sc-mono text-[10px] opacity-75">Esc</span>
        </button>
      </div>

      <div className="border-t border-[#252b37] pt-2 grid grid-cols-2 lg:grid-cols-1 gap-1.5">
        <button
          type="button"
          onClick={onAllOut}
          className="h-7 rounded bg-[#1b202b] hover:bg-[#252c3b] border border-[#2a3140] text-[#cbd5e1] font-semibold text-[11px] transition-colors"
        >
          ALL OUT
        </button>

        <button
          type="button"
          onMouseDown={onStartBlackout}
          onMouseUp={onCancelBlackout}
          onMouseLeave={onCancelBlackout}
          onTouchStart={onStartBlackout}
          onTouchEnd={onCancelBlackout}
          className="relative overflow-hidden h-7 rounded bg-[#231215] hover:bg-[#31161b] border border-[#991b1b] text-[#fca5a5] font-semibold text-[10.5px] transition-colors"
        >
          {blackoutProgress > 0 && (
            <span
              aria-hidden="true"
              className="absolute inset-y-0 left-0 bg-[#dc2626]/60 pointer-events-none"
              style={{ width: `${blackoutProgress}%` }}
            />
          )}
          <span className="relative z-10">BLACKOUT (1s)</span>
        </button>
      </div>

      <div className="flex items-center justify-between gap-1 pt-1.5 border-t border-[#252b37]">
        <button
          type="button"
          disabled={!canUndo}
          onClick={onUndo}
          title="Batalkan edit Preview (Ctrl+Z)"
          className="h-7 flex-1 rounded hover:bg-[#1e2430] text-[#8b95a5] hover:text-white inline-flex items-center justify-center gap-1 text-[11px] transition-colors"
        >
          <Undo2 size={12} />
          <span>Batal</span>
        </button>

        <button
          type="button"
          onClick={onToggleMode}
          title="Mode Pad Besar (E)"
          className={`h-7 px-2 rounded inline-flex items-center justify-center transition-colors ${
            kontrolMode === "live"
              ? "bg-[#2563eb] text-white"
              : "hover:bg-[#1e2430] text-[#8b95a5] hover:text-white"
          }`}
        >
          {kontrolMode === "live" ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
        </button>

        <button
          type="button"
          onClick={onOpenHelp}
          title="Pintasan Keyboard (?)"
          className="h-7 px-2 rounded hover:bg-[#1e2430] text-[#8b95a5] hover:text-white inline-flex items-center justify-center transition-colors"
        >
          <HelpCircle size={13} />
        </button>
      </div>
    </section>
  );
}
