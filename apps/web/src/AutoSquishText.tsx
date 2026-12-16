import { useLayoutEffect, useRef, type CSSProperties } from "react";

let sharedContext: CanvasRenderingContext2D | null = null;
function getSharedCanvasContext(): CanvasRenderingContext2D | null {
  if (typeof document === "undefined") return null;
  if (!sharedContext) {
    const canvas = document.createElement("canvas");
    sharedContext = canvas.getContext("2d", { willReadFrequently: false });
  }
  return sharedContext;
}

export function AutoSquishText({ text, className, minScale = 0.72, fillHeight, maxVerticalScale = 1, style }: {
  text: string; className?: string; minScale?: number; fillHeight?: number;
  maxVerticalScale?: number; style?: CSSProperties;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    let disposed = false;
    const adjust = () => {
      const container = containerRef.current;
      const span = textRef.current;
      if (disposed || !container || !span || !container.clientWidth) return;
      // Use layout pixels so preview scaling never changes the text fit.
      span.style.transform = "none";
      span.style.fontSize = "";
      const width = container.clientWidth;
      const natural = span.scrollWidth;
      const floor = Math.max(0.1, Math.min(1, minScale));
      if (natural > width / floor) {
        const baseSize = parseFloat(getComputedStyle(container).fontSize) || 16;
        span.style.fontSize = `${baseSize * width / (natural * floor)}px`;
      }
      if (floor === 1) {
        // Fixed letter spacing survives a font-size change. Re-measure it once instead
        // of correcting the remaining overflow by distorting the glyphs.
        if (span.scrollWidth > width) {
          const fontSize = parseFloat(getComputedStyle(span).fontSize) || 16;
          span.style.fontSize = `${Math.max(0.1, fontSize * width / span.scrollWidth - 0.2)}px`;
        }
        return;
      }
      if (span.scrollWidth * floor > width) {
        const fontSize = parseFloat(getComputedStyle(span).fontSize) || 16;
        span.style.fontSize = `${Math.max(0.1, fontSize * width / (span.scrollWidth * floor) - 0.2)}px`;
      }
      const scaleX = Math.min(1, width / Math.max(1, span.scrollWidth));
      let scaleY = 1;
      let offsetY = 0;
      if (fillHeight && container.clientHeight) {
        const css = getComputedStyle(span);
        const context = getSharedCanvasContext();
        if (context) {
          context.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
          const measuredText = css.textTransform === "uppercase" ? text.toUpperCase() : text;
          const ink = context.measureText(measuredText);
          const inkHeight = ink.actualBoundingBoxAscent + ink.actualBoundingBoxDescent;
          if (inkHeight > 0) {
            scaleY = Math.max(1, Math.min(maxVerticalScale, container.clientHeight * fillHeight / inkHeight));
            // Center the visible capitals, rather than the font's unused descent.
            const fontAscent = ink.fontBoundingBoxAscent;
            const fontDescent = ink.fontBoundingBoxDescent;
            if (Number.isFinite(fontAscent) && Number.isFinite(fontDescent)) {
              offsetY = (ink.actualBoundingBoxAscent - ink.actualBoundingBoxDescent - fontAscent + fontDescent) * scaleY / 2;
            }
          }
        }
      }
      span.style.transform = `translateY(${offsetY}px) scale(${scaleX}, ${scaleY})`;
    };
    adjust();
    document.fonts.ready.then(() => { if (!disposed) adjust(); }).catch(() => {});
    const observer = new ResizeObserver(() => {
      if (!disposed) adjust();
    });
    const container = containerRef.current;
    if (container) observer.observe(container);
    // Re-measure when an ancestor switches typography classes (e.g. headline-row <-> headline-row-single)
    // even if span.style.fontSize was previously pinned to a pixel value.
    let mutationObserver: MutationObserver | null = null;
    if (container && typeof MutationObserver !== "undefined") {
      mutationObserver = new MutationObserver(() => {
        if (!disposed) adjust();
      });
      let ancestor: HTMLElement | null = container.parentElement;
      for (let depth = 0; depth < 2 && ancestor; depth++) {
        mutationObserver.observe(ancestor, { attributes: true, attributeFilter: ["class", "style"] });
        ancestor = ancestor.parentElement;
      }
    }
    return () => {
      disposed = true;
      observer.disconnect();
      mutationObserver?.disconnect();
    };
  }, [text, minScale, fillHeight, maxVerticalScale, className]);
  return (
    <div ref={containerRef} className={className} style={{ width: "100%", minWidth: 0,
      overflow: "hidden", whiteSpace: "nowrap", display: "flex", alignItems: "center", ...style }}>
      <span ref={textRef} style={{ display: "inline-block", flexShrink: 0,
        whiteSpace: "nowrap", transformOrigin: "left center", willChange: "transform" }}>{text}</span>
    </div>
  );
}
