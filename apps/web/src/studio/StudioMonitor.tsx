import { useEffect, useRef, useState } from "react";
import type { MasterOverlayState, TemplateType } from "@newscg/shared";
import { BroadcastGraphic } from "../BroadcastGraphic";
import type { CanvasBackdrop } from "../uiPreferences";

export interface StudioMonitorProps {
  kind: "preview" | "program";
  type: TemplateType | null;
  fields: Record<string, string> | null;
  master: MasterOverlayState;
  canvasBackdrop: CanvasBackdrop;
  isExiting?: boolean;
  exitAll?: boolean;
  blackout?: boolean;
  contentKey?: string | number;
  statusText: string;
  isLiveActive?: boolean;
}

export function StudioMonitor({
  kind,
  type,
  fields,
  master,
  canvasBackdrop,
  isExiting = false,
  exitAll = false,
  blackout = false,
  contentKey,
  statusText,
  isLiveActive = false
}: StudioMonitorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.3);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setScale(w / 1920);
    };
    update();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  const isPreview = kind === "preview";
  const borderColor = isPreview
    ? "border-[#16a34a]"
    : isLiveActive
      ? "border-[#dc2626]"
      : "border-[#2a3140]";
  const headerBg = isPreview
    ? "bg-[#14532d] text-[#dcfce7]"
    : isLiveActive
      ? "bg-[#991b1b] text-white"
      : "bg-[#1b202b] text-[#cbd5e1]";

  return (
    <section
      aria-label={isPreview ? "Monitor Preview" : "Monitor Program"}
      className={`flex flex-col rounded overflow-hidden border-2 bg-[#090b10] ${borderColor}`}
    >
      <div className={`h-6 px-2.5 flex items-center justify-between gap-2 shrink-0 ${headerBg}`}>
        <span className="font-bold text-[11px] tracking-wider uppercase">
          {isPreview ? "PREVIEW" : "PROGRAM"}
        </span>
        <span className="sc-mono text-[10.5px] font-semibold">{statusText}</span>
      </div>

      <div ref={containerRef} className="relative w-full aspect-video bg-[#090b10] overflow-hidden">
        <div
          data-broadcast-motion
          style={{
            width: 1920,
            height: 1080,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
            pointerEvents: "none",
            position: "relative"
          }}
        >
          <div className={canvasBackdrop === "studio" ? "sc-canvas-studio" : "sc-canvas-grid"} />
          <div className="sc-safe-title" />
          {!blackout && (
            <BroadcastGraphic
              type={type}
              fields={fields}
              master={master}
              isExiting={isExiting}
              exitAll={exitAll}
              contentKey={contentKey}
              isLive={!isPreview}
            />
          )}
        </div>
      </div>
    </section>
  );
}
