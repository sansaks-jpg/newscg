import { useEffect, useRef, useState } from "react";
import { defaultMasterOverlayState, radarBeritaPalette } from "@newscg/shared";
import type { GraphicItem, MasterOverlayState, OverlayPlaybackState, TemplateType } from "@newscg/shared";
import { BroadcastPreviewBox } from "./BroadcastGraphic";
import { createOverlayPlayback } from "./overlayPlayback";

const demoMaster: MasterOverlayState = {
  ...defaultMasterOverlayState,
  broadcastTemplate: "radar-berita",
  showLogo: true,
  showLiveBadge: true,
  showTicker: true,
  showWeather: false,
  brandText: "RADARBERITA.ID",
  tickerText: "INFORMASI TERKINI • SIARAN LANGSUNG • RADAR BERITA",
  logoText: "RADAR",
  logoSub: "BERITA"
};

interface DemoCopy {
  title: string;
  detail: string;
  location: string;
  kicker: string;
  creditList?: string;
}

const examples: Record<
  "SOT" | "HEADLINE" | "HEADLINE_SINGLE" | "HIGHLIGHT" | "LOCATION" | "REPORTER" | "BREAKING" | "PARAGRAPH" | "CREDITS",
  DemoCopy
> = {
  SOT: { title: "Tanti", detail: "Pengunjung Stasiun Citayam", location: "CITAYAM, JAWA BARAT", kicker: "" },
  HEADLINE: { title: "KEMACETAN STASIUN CITAYAM", detail: "Kepadatan penumpang meningkat menjelang jam sibuk sore", location: "CITAYAM, JAWA BARAT", kicker: "TRANSPORTASI" },
  HEADLINE_SINGLE: { title: "KEMACETAN STASIUN CITAYAM", detail: "", location: "CITAYAM, JAWA BARAT", kicker: "" },
  HIGHLIGHT: { title: "KEMACETAN STASIUN CITAYAM", detail: "", location: "", kicker: "HIGHLIGHT" },
  LOCATION: { title: "", detail: "", location: "STASIUN CITAYAM, DEPOK", kicker: "" },
  REPORTER: { title: "Budi Santoso", detail: "Reporter Lapangan", location: "STASIUN CITAYAM", kicker: "" },
  BREAKING: { title: "EVAKUASI KERETA ANJLOK DI BOGOR SELESAI", detail: "Jalur rel mulai dapat dilalui dua arah", location: "BOGOR, JAWA BARAT", kicker: "BREAKING NEWS" },
  PARAGRAPH: { title: "Kepadatan penumpang KRL di Stasiun Citayam terpantau meningkat sejak pukul 16.30 WIB menjelang jam pulang kerja.", detail: "", location: "CITAYAM, JAWA BARAT", kicker: "" },
  CREDITS: {
    title: "TIM PRODUKSI RADAR BERITA",
    detail: "",
    location: "",
    kicker: "",
    creditList: "PRODUSER: ANDI WIJAYA\nREPORTER: BUDI SANTOSO\nKAMERAMEN: RINA PUTRI"
  }
};

type DemoVariant = keyof typeof examples;

function demoFields(type: DemoVariant, copy: DemoCopy): Record<string, string> {
  const isHighlight = type === "HIGHLIGHT";
  const isParagraph = type === "PARAGRAPH";
  const isLocation = type === "LOCATION";
  const isCredits = type === "CREDITS";
  const isSingle = type === "HEADLINE_SINGLE" || isHighlight || isParagraph;
  const hasDetail = Boolean(copy.detail) && !isSingle && !isLocation && !isCredits;
  return {
    headline: copy.title,
    name: copy.title,
    subline: copy.detail,
    role: copy.detail,
    socialHandle: type === "REPORTER" ? copy.detail : "",
    location: copy.location,
    kicker: copy.kicker,
    creditList: copy.creditList || "",
    contentMode:
      type === "REPORTER"
        ? "presenter"
        : type === "SOT"
          ? "sot"
          : isParagraph
            ? "paragraph"
            : isLocation
              ? "location"
              : "headline",
    headlinePresentation: isHighlight ? "bulletin" : "story",
    layoutStyle: hasDetail ? "sub" : "single",
    showDetail: hasDetail ? "true" : "false",
    showLocation: copy.location ? "true" : "false",
    showKicker: copy.kicker ? "true" : "false"
  };
}

function templateType(type: DemoVariant): TemplateType {
  if (type === "REPORTER") return "REPORTER";
  if (type === "SOT") return "SOT";
  if (type === "BREAKING") return "BREAKING";
  if (type === "LOCATION") return "LOCATION";
  if (type === "CREDITS") return "CREDITS";
  return "HEADLINE";
}

function graphic(type: TemplateType, fields: Record<string, string>, id: string): GraphicItem {
  return { id, itemId: "demo", templateType: type, sortOrder: 0, draftFields: fields, lastPushedFields: null };
}

export default function RadarBeritaPreview() {
  const [variant, setVariant] = useState<DemoVariant>("SOT");
  const [copy, setCopy] = useState<DemoCopy>(examples.SOT);
  const [state, setState] = useState<OverlayPlaybackState>({
    graphic: null,
    fields: null,
    master: demoMaster,
    exiting: false,
    exitAll: false,
    blackout: false,
    synced: false,
    animationKey: 0
  });

  const player = useRef<ReturnType<typeof createOverlayPlayback> | null>(null);
  const sequence = useRef(0);

  useEffect(() => {
    const controller = createOverlayPlayback(setState);
    player.current = controller;
    const fields = demoFields("SOT", examples.SOT);
    controller.receive({
      type: "TAKE",
      graphic: graphic("SOT", fields, "demo-0"),
      fields,
      master: demoMaster
    });

    fetch("/api/live/master")
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (data?.tickerText) {
          controller.receive({
            type: "MASTER_UPDATE",
            master: {
              ...demoMaster,
              ...data,
              broadcastTemplate: "radar-berita",
              showLogo: true,
              showLiveBadge: true,
              showTicker: true
            }
          });
        }
      })
      .catch(() => {});

    return () => {
      controller.dispose();
      player.current = null;
    };
  }, []);

  const busy = state.exiting || state.exitAll;

  const enter = (type: DemoVariant = variant, value: DemoCopy = copy) => {
    const fields = demoFields(type, value);
    player.current?.receive({
      type: "TAKE",
      graphic: graphic(templateType(type), fields, `demo-${++sequence.current}`),
      fields,
      master: { ...state.master, showLogo: true, showTicker: true, showLiveBadge: true }
    });
  };

  const update = (value: DemoCopy) => {
    setCopy(value);
    if (state.graphic) {
      player.current?.receive({
        type: "UPDATE",
        graphicId: state.graphic.id,
        fields: demoFields(variant, value),
        master: state.master
      });
    }
  };

  const toggleWeather = () => {
    player.current?.receive({
      type: "MASTER_UPDATE",
      master: {
        ...state.master,
        showLogo: true,
        showWeather: !state.master.showWeather
      }
    });
  };

  const clear = () => player.current?.receive({ type: "CLEAR", master: state.master });
  const clearAll = () => player.current?.receive({ type: "CLEAR_ALL_ANIMATED" });

  return (
    <main className="template-demo radar-berita-demo">
      <header>
        <div>
          <small>PAKET GRAFIS SIARAN · 1920 × 1080</small>
          <h1>Radar Berita <span>Deep Blue · Deep Red · Dark Navy</span></h1>
          <p>Pratinjau lokal grafis dan animasi Radar Berita dengan susunan dan timing standar NewsCG.</p>
        </div>
        <a href="/">Kembali ke NewsCG</a>
      </header>

      <div style={{ display: "flex", gap: "10px", margin: "14px 0", flexWrap: "wrap" }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "#ccc" }}>
          <i style={{ width: 14, height: 14, borderRadius: 2, background: radarBeritaPalette.deepBlue, display: "inline-block" }} />
          Deep Blue ({radarBeritaPalette.deepBlue})
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "#ccc" }}>
          <i style={{ width: 14, height: 14, borderRadius: 2, background: radarBeritaPalette.deepRed, display: "inline-block" }} />
          Deep Red ({radarBeritaPalette.deepRed})
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "#ccc" }}>
          <i style={{ width: 14, height: 14, borderRadius: 2, background: radarBeritaPalette.darkNavy, border: "1px solid #334155", display: "inline-block" }} />
          Dark Navy ({radarBeritaPalette.darkNavy})
        </span>
      </div>

      <div className="template-demo-stage">
        <BroadcastPreviewBox
          graphic={state.graphic}
          fields={state.fields}
          master={state.master}
          animationKey={state.animationKey}
          isExiting={state.exiting}
          exitAll={state.exitAll}
          blackout={state.blackout}
          isLive={state.graphic?.templateType === "CREDITS"}
        />
      </div>

      <div className="template-demo-controls">
        <label>
          Jenis CG
          <select
            value={variant}
            disabled={busy}
            onChange={(event) => {
              const next = event.target.value as DemoVariant;
              setVariant(next);
              setCopy(examples[next]);
              enter(next, examples[next]);
            }}
          >
            <option value="SOT">SOT (Narasumber + Peran)</option>
            <option value="HEADLINE">Headline + Detail + Lokasi</option>
            <option value="HEADLINE_SINGLE">Headline Tunggal</option>
            <option value="HIGHLIGHT">Highlight (Tab Topik)</option>
            <option value="LOCATION">Lokasi Saja</option>
            <option value="REPORTER">Reporter Lapangan</option>
            <option value="BREAKING">Breaking News</option>
            <option value="PARAGRAPH">Paragraf Berita</option>
            <option value="CREDITS">Credit Title</option>
          </select>
        </label>

        <label>
          Judul / Nama
          <input
            value={copy.title}
            disabled={busy}
            onChange={(event) => update({ ...copy, title: event.target.value })}
          />
        </label>

        <label>
          Topik / Kicker
          <input
            value={copy.kicker}
            disabled={busy}
            onChange={(event) => update({ ...copy, kicker: event.target.value })}
          />
        </label>

        <label>
          Detail / Peran
          <input
            value={copy.detail}
            disabled={busy}
            onChange={(event) => update({ ...copy, detail: event.target.value })}
          />
        </label>

        <label>
          Lokasi
          <input
            value={copy.location}
            disabled={busy}
            onChange={(event) => update({ ...copy, location: event.target.value })}
          />
        </label>

        <div className="template-demo-actions">
          <button type="button" disabled={busy} onClick={() => enter()}>TAKE (IN)</button>
          <button type="button" disabled={busy || !state.graphic} onClick={clear}>OUT</button>
          <button type="button" disabled={busy || state.blackout} onClick={clearAll}>ALL OUT</button>
          <button type="button" disabled={busy} onClick={toggleWeather}>
            {state.master.showWeather ? "Cuaca: ON" : "Cuaca: OFF"}
          </button>
        </div>
      </div>
    </main>
  );
}
