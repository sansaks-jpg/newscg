import { useEffect, useState } from "react";
import { ChevronLeft, Tv } from "lucide-react";
import type { LiveState, MasterOverlayState, TimezoneMode } from "@newscg/shared";
import type { StudioTab } from "./routing";

function formatBroadcastClock(timezone: TimezoneMode = "WIB", customLabel?: string): string {
  const offsetMap: Record<string, number> = { WIB: 7, WITA: 8, WIT: 9 };
  const targetOffset = offsetMap[timezone] ?? 7;
  const now = new Date();
  const utc = now.getTime() + now.getTimezoneOffset() * 60000;
  const target = new Date(utc + targetOffset * 3600000);
  const time = target.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  });
  const label = timezone === "CUSTOM" ? customLabel?.trim() || "WIB" : timezone;
  return `${time} ${label}`;
}

interface StudioHeaderProps {
  programTitle: string;
  activeTab: StudioTab;
  onSelectTab: (tab: StudioTab) => void;
  onBackToSessions: () => void;
  live: LiveState;
  master: MasterOverlayState;
  onCopyOutputUrl: () => Promise<void>;
}

const TABS: ReadonlyArray<{ id: StudioTab; label: string }> = [
  { id: "kontrol", label: "Kontrol" },
  { id: "rundown", label: "Rundown" },
  { id: "settings", label: "Pengaturan" }
];

export function StudioHeader({
  programTitle,
  activeTab,
  onSelectTab,
  onBackToSessions,
  live,
  master,
  onCopyOutputUrl
}: StudioHeaderProps) {
  const [clock, setClock] = useState(() =>
    formatBroadcastClock(master.timezone, master.customTimezoneLabel)
  );
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    setClock(formatBroadcastClock(master.timezone, master.customTimezoneLabel));
    const id = setInterval(() => {
      setClock(formatBroadcastClock(master.timezone, master.customTimezoneLabel));
    }, 1000);
    return () => clearInterval(id);
  }, [master.timezone, master.customTimezoneLabel]);

  const isOnAir = Boolean(live.onAirGraphicId);

  return (
    <header className={`sc-header ${isOnAir ? "is-on-air" : ""}`}>
      {/* Left: Back to Sessions + Active Program */}
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onBackToSessions}
          title="Kembali ke Daftar Sesi Rundown"
          className="h-8 px-2 -ml-1 rounded hover:bg-[#1e2430] text-[#94a3b8] hover:text-white inline-flex items-center gap-1 font-semibold text-[12.5px] whitespace-nowrap shrink-0 transition-colors"
        >
          <ChevronLeft size={15} />
          <span className="hidden sm:inline">Sesi</span>
        </button>

        <span className="text-[#374151] hidden md:inline shrink-0" aria-hidden="true">
          /
        </span>

        <span
          className="font-bold text-[13px] text-white truncate hidden md:inline max-w-[200px] lg:max-w-[300px]"
          title={programTitle}
        >
          {programTitle}
        </span>
      </div>

      {/* Center: Clean 3-Tab Underline Navigation */}
      <nav aria-label="Navigasi konsol" className="flex items-center gap-1 h-full shrink-0">
        {TABS.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onSelectTab(t.id)}
              className={`h-full px-3 sm:px-4 text-[12.5px] font-semibold border-b-2 transition-colors whitespace-nowrap ${
                active
                  ? "border-[#3b82f6] text-white bg-[#1c2331]/60"
                  : "border-transparent text-[#8b95a5] hover:text-white hover:bg-[#1c2331]/30"
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </nav>

      {/* Right: Broadcast Tally, Output Link, Clock */}
      <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
        <span
          role="status"
          className={`h-7 px-2.5 rounded sc-mono text-[11px] font-bold tracking-wide inline-flex items-center whitespace-nowrap ${
            isOnAir
              ? "bg-[#dc2626] text-white"
              : "bg-[#1e2430] text-[#8b95a5] border border-[#2d3544]"
          }`}
        >
          {isOnAir ? "ON AIR" : "STANDBY"}
        </span>

        <button
          type="button"
          onClick={async () => {
            await onCopyOutputUrl();
            setCopiedUrl(true);
            setTimeout(() => setCopiedUrl(false), 1600);
          }}
          title="Salin URL Output OBS/vMix untuk sesi ini"
          className="h-7 px-2.5 rounded bg-[#1e2430] hover:bg-[#272f3f] border border-[#2d3544] text-[11.5px] text-[#cbd5e1] hover:text-white inline-flex items-center gap-1.5 transition-colors"
        >
          <Tv
            size={13}
            className={live.overlayClientsCount > 0 ? "text-[#22c55e]" : "text-[#8b95a5]"}
          />
          <span className="sc-mono hidden sm:inline">
            {copiedUrl ? "Disalin" : `Output (${live.overlayClientsCount})`}
          </span>
        </button>

        <span className="sc-mono text-[12px] font-semibold text-[#cbd5e1] hidden lg:inline whitespace-nowrap">
          {clock}
        </span>
      </div>
    </header>
  );
}
