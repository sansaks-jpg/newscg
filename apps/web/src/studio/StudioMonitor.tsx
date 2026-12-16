import { useLayoutEffect, useRef, useState } from "react";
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
  const [scale, setScale] = useState(0.2);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      let w = el.clientWidth;
      let h = el.clientHeight;
      if (w <= 0 || h <= 0) {
        const rect = el.getBoundingClientRect();
        w = rect.width;
        h = rect.height;
      }
      if (w > 0 && h > 0) {
        const s = Math.min(w / 1920, h / 1080);
        setScale((prev) => (Math.abs(prev - s) > 0.001 ? s : prev));
      } else if (w > 0) {
        const s = w / 1920;
        setScale((prev) => (Math.abs(prev - s) > 0.001 ? s : prev));
      }
    };
    update();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(update);
      ro.observe(el);
    }
    window.addEventListener("resize", update);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", update);
    };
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
        <div className={canvasBackdrop === "studio" ? "sc-canvas-studio" : "sc-canvas-grid"} />
        <div className="sc-safe-title" />
        <div
          className="overlay-stage-1080"
          data-broadcast-motion
          style={{
            width: 1920,
            height: 1080,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
            position: "absolute",
            left: 0,
            top: 0,
            overflow: "hidden",
            pointerEvents: "none"
          }}
        >
          {!blackout && (
            <BroadcastGraphic
              type={type}
              fields={fields}
              master={{ ...master, outputFps: 30 }}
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
