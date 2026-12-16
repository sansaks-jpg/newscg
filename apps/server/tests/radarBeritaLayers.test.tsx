// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { broadcastMotion, defaultMasterOverlayState, radarBeritaPalette } from "@newscg/shared";
import type { GraphicItem, OverlayEvent, WeatherForecast } from "@newscg/shared";
import OverlayWindow from "../../web/src/OverlayWindow";
import RadarBeritaPreview from "../../web/src/RadarBeritaPreview";
import { RadarBeritaGraphic } from "../../web/src/RadarBeritaGraphic";

let root: Root;
let host: HTMLDivElement;
const streams: { onmessage: ((event: MessageEvent) => void) | null; close: () => void }[] = [];
const forecast: WeatherForecast = {
  adm4: "31.71.03.1001", village: "Kemayoran", city: "Jakarta Pusat", timezone: "Asia/Jakarta",
  condition: "rain", description: "Hujan Ringan", temperature: 29, minimum: 25, maximum: 30, source: "BMKG",
  validAt: "2026-10-15T09:00:00Z", expiresAt: "2026-10-15T12:00:00Z", forecastDate: "2026-10-15",
  fetchedAt: "2026-10-15T10:00:00Z", sourceUrl: "https://api.bmkg.go.id/publik/prakiraan-cuaca?adm4=31.71.03.1001", isDaytime: true
};
const fetchMock = vi.fn();
const fields = {
  headline: "KEMACETAN STASIUN CITAYAM",
  subline: "Tanti | Pengunjung",
  location: "CITAYAM, JAWA BARAT",
  kicker: "CITAYAM, JAWA BARAT",
  showLocation: "true",
  showDetail: "true",
  showKicker: "true",
  layoutStyle: "sub"
};
const graphic = { id: "RADAR-1", itemId: "ITEM-1", templateType: "HEADLINE", draftFields: fields, sortOrder: 0, lastPushedFields: null } as GraphicItem;
const master = {
  ...defaultMasterOverlayState,
  broadcastTemplate: "radar-berita" as const,
  showLogo: true,
  showTicker: true,
  showLiveBadge: true,
  brandText: "RADARBERITA.ID",
  tickerText: "INFORMASI TERKINI • SIARAN LANGSUNG • RADAR BERITA",
  logoText: "RADAR",
  logoSub: "BERITA"
};

const element = (selector: string) => host.querySelector<HTMLElement>(selector);
const send = (event: OverlayEvent) => act(async () => {
  for (const stream of streams) stream.onmessage?.(new MessageEvent("message", { data: JSON.stringify(event) }));
});
const advance = (ms: number) => act(async () => { vi.advanceTimersByTime(ms); });

beforeEach(() => {
  vi.useFakeTimers();
  streams.length = 0;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("EventSource", class {
    onmessage = null;
    constructor() { streams.push(this); }
    close() { this.onmessage = null; }
  });
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve() } });
  sessionStorage.clear();
  fetchMock.mockReset().mockImplementation(async (url: string) => {
    const adm4 = new URL(url, "http://localhost").searchParams.get("adm4") || forecast.adm4;
    return { ok: true, json: async () => ({ ...forecast, adm4 }) };
  });
  vi.stubGlobal("fetch", fetchMock);

  const webSrc = resolve(__dirname, "../../web/src");
  const style = document.createElement("style");
  style.textContent = ["broadcast-cnn.css", "broadcast-motion.css", "broadcast-radar-berita.css"]
    .map((file) => readFileSync(resolve(webSrc, file), "utf8")).join("\n");
  document.head.append(style);

  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  if (root) await act(async () => { root.unmount(); });
  host.remove();
  document.head.querySelectorAll("style").forEach((node) => node.remove());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Radar Berita Template ('output' and 'preview')", () => {
  it("renders Radar Berita lower third with official logo, LIVE badge, kicker, headline, subline, and ticker", async () => {
    await act(async () => { root.render(createElement(OverlayWindow)); });
    await send({ type: "SYNC", onAir: true, graphic, fields, master });
    await advance(broadcastMotion.panelInMs);

    const lowerThird = element(".radar-berita-template.cg-lower-third");
    expect(lowerThird).not.toBeNull();
    expect(lowerThird?.getAttribute("data-broadcast-template")).toBe("radar-berita");

    const logoBox = element(".cg-logo-box-left");
    expect(logoBox).not.toBeNull();
    expect(logoBox?.querySelector("img")?.getAttribute("src")).toBe("/branding/radar-berita.png");

    const liveBadge = element(".radar-live-badge");
    expect(liveBadge).not.toBeNull();
    expect(liveBadge?.textContent).toContain("LIVE");
    expect(liveBadge?.querySelector(".live-dot")).not.toBeNull();

    expect(element(".cg-kicker-tab")?.textContent).toContain("CITAYAM, JAWA BARAT");
    expect(element(".cg-headline-plate")?.textContent).toContain("KEMACETAN STASIUN CITAYAM");
    expect(element(".cg-headline-plate > .cg-headline-row > .cg-copy-motion")).not.toBeNull();
    expect(element(".cg-subline-plate")?.textContent).toContain("Tanti | Pengunjung");
    expect(element(".cg-ticker-clock")).not.toBeNull();
    expect(element(".cg-ticker-text")?.textContent).toContain("RADAR BERITA");
  });

  it("returns null when no layers are active (hasAnyLayer guard)", async () => {
    await act(async () => {
      root.render(createElement(RadarBeritaGraphic, {
        type: null,
        fields: null,
        master: { ...master, showLogo: false, showProgramLogo: false, showLiveBadge: false, showTicker: false }
      }));
    });
    expect(element(".radar-berita-template")).toBeNull();
  });

  it("renders HEADLINE single-layout and honors showDetail='false' even when layoutStyle is 'sub'", async () => {
    await act(async () => {
      root.render(createElement(RadarBeritaGraphic, {
        type: "HEADLINE",
        fields: { headline: "BERITA UTAMA TUNGGAL", subline: "Detail disembunyikan", layoutStyle: "sub", showDetail: "false" },
        master
      }));
    });

    expect(element(".cg-headline-plate")?.className).toContain("single-layout");
    expect(element(".cg-headline-plate > .cg-headline-row-single > .cg-copy-motion")).not.toBeNull();
    expect(element(".cg-subline-plate")).toBeNull();
  });

  it("renders HIGHLIGHT mode with kicker tab and single-layout headline", async () => {
    await act(async () => {
      root.render(createElement(RadarBeritaGraphic, {
        type: "HEADLINE",
        fields: { headline: "SOROTAN UTAMA HARI INI", kicker: "HIGHLIGHT", headlinePresentation: "bulletin", showKicker: "true", showDetail: "false", layoutStyle: "single" },
        master
      }));
    });

    expect(element(".cg-content-layer")?.className).toContain("cg-has-topic");
    expect(element(".cg-kicker-tab")?.textContent).toContain("HIGHLIGHT");
    expect(element(".cg-headline-plate")?.className).toContain("single-layout");
    expect(element(".cg-subline-plate")).toBeNull();
  });

  it("renders SOT with role in subline plate, and collapses to single-layout when SOT role/subline is empty", async () => {
    await act(async () => {
      root.render(createElement(RadarBeritaGraphic, {
        type: "SOT",
        fields: { name: "Tanti", role: "Pengunjung Stasiun Citayam", showSot: "true" },
        master
      }));
    });
    expect(element(".cg-headline-plate")?.textContent).toContain("Tanti");
    expect(element(".cg-subline-plate")?.textContent).toContain("Pengunjung Stasiun Citayam");

    await act(async () => {
      root.render(createElement(RadarBeritaGraphic, {
        type: "SOT",
        fields: { name: "Tanti", role: "", subline: "", showSot: "true" },
        master,
        contentKey: 2
      }));
    });
    expect(element(".cg-headline-plate")?.className).toContain("single-layout");
    expect(element(".cg-subline-plate")).toBeNull();
  });

  it("renders LOCATION standalone mode without headline plate and ignores location-only non-LOCATION cue in hasContent", async () => {
    await act(async () => {
      root.render(createElement(RadarBeritaGraphic, {
        type: "LOCATION",
        fields: { location: "STASIUN CITAYAM, DEPOK" },
        master
      }));
    });
    expect(element(".cg-location-tag")?.textContent).toContain("STASIUN CITAYAM, DEPOK");
    expect(element(".cg-location-tag > div > span")).not.toBeNull();
    expect(element(".cg-headline-plate")).toBeNull();

    await act(async () => {
      root.render(createElement(RadarBeritaGraphic, {
        type: "HEADLINE",
        fields: { location: "JAKARTA SELATAN", showLocation: "true" },
        master,
        contentKey: 2
      }));
    });
    expect(element(".cg-location-tag")?.textContent).toContain("JAKARTA SELATAN");
    expect(element(".cg-headline-plate")).toBeNull();
  });

  it("renders REPORTER mode with cg-presenter-row and trimmed socialHandle", async () => {
    await act(async () => {
      root.render(createElement(RadarBeritaGraphic, {
        type: "REPORTER",
        fields: { name: "Budi Santoso", socialHandle: "  @budisantoso_tv  ", location: "STASIUN CITAYAM", showLocation: "true" },
        master
      }));
    });

    expect(element(".radar-berita-template.cg-lower-third")?.className).toContain("reporter");
    expect(element(".cg-headline-plate > .cg-presenter-row > .cg-copy-motion")).not.toBeNull();
    expect(element(".cg-headline-plate")?.textContent).toContain("Budi Santoso");
    expect(element(".cg-subline-plate .cg-social-row")?.textContent).toContain("@budisantoso_tv");
  });

  it("renders BREAKING mode with automatic BREAKING NEWS kicker fallback when kicker is empty", async () => {
    await act(async () => {
      root.render(createElement(RadarBeritaGraphic, {
        type: "BREAKING",
        fields: { headline: "EVAKUASI KERETA ANJLOK SELESAI", subline: "Jalur rel kembali dibuka", kicker: "", showKicker: "true", layoutStyle: "sub" },
        master
      }));
    });

    expect(element(".radar-berita-template.cg-lower-third")?.className).toContain("breaking");
    expect(element(".cg-kicker-tab")?.textContent).toContain("BREAKING NEWS");
    expect(element(".cg-subline-plate")?.textContent).toContain("Jalur Rel Kembali Dibuka");
  });

  it("renders PARAGRAPH mode in single-layout with cg-paragraph-row and no empty subline plate", async () => {
    await act(async () => {
      root.render(createElement(RadarBeritaGraphic, {
        type: "HEADLINE",
        fields: {
          contentMode: "paragraph",
          headline: "Kepadatan penumpang KRL meningkat menjelang jam pulang kerja.",
          subline: "Harus diabaikan pada mode paragraf",
          layoutStyle: "sub"
        },
        master
      }));
    });

    expect(element(".cg-headline-plate")?.className).toContain("single-layout");
    expect(element(".cg-headline-plate > .cg-paragraph-row > .cg-copy-motion")).not.toBeNull();
    expect(element(".cg-subline-plate")).toBeNull();
  });

  it("renders CREDITS mode with credits class, no cg-has-topic, and ignores whitespace-only creditList", async () => {
    await act(async () => {
      root.render(createElement(RadarBeritaGraphic, {
        type: "CREDITS",
        fields: { creditList: "PRODUSER: ANDI WIJAYA\nREPORTER: BUDI SANTOSO", kicker: "IGNORED" },
        master
      }));
    });

    expect(element(".cg-content-layer")?.className).not.toContain("cg-has-topic");
    expect(element(".cg-kicker-tab")).toBeNull();
    expect(element(".cg-headline-plate.single-layout.credits")).not.toBeNull();
    expect(element(".radar-credits")).not.toBeNull();

    await act(async () => {
      root.render(createElement(RadarBeritaGraphic, {
        type: "HEADLINE",
        fields: { headline: "BUKAN KREDIT", creditList: "   " },
        master,
        contentKey: 2
      }));
    });
    expect(element(".radar-credits")).toBeNull();
    expect(element(".cg-headline-plate")?.textContent).toContain("BUKAN KREDIT");
  });

  it("renders ghostPreview elements including cg-ghost-element on .cg-subline-plate", async () => {
    await act(async () => {
      root.render(createElement(RadarBeritaGraphic, {
        type: "HEADLINE",
        fields: { headline: "HEADLINE STANDBY", showLocation: "false", showKicker: "false", showDetail: "false", layoutStyle: "single" },
        master,
        ghostPreview: true,
        ghostFields: { location: "JAKARTA PUSAT", kicker: "NASIONAL", subline: "Detail pratinjau ghost" }
      }));
    });

    expect(element(".cg-location-tag.cg-ghost-element")?.textContent).toContain("JAKARTA PUSAT");
    expect(element(".cg-kicker-tab.cg-ghost-element")?.textContent).toContain("NASIONAL");
    expect(element(".cg-subline-plate.cg-ghost-element")).not.toBeNull();
    expect(element(".cg-subline-row.cg-ghost-element")?.textContent).toContain("Detail Pratinjau Ghost");
  });

  it("applies no-ticker class when ticker is disabled, uses programLogoImage fallback, and omits cg-logo-space when solo LIVE badge is shown", async () => {
    await act(async () => {
      root.render(createElement(RadarBeritaGraphic, {
        type: "HEADLINE",
        fields: { headline: "TANPA TICKER" },
        master: {
          ...master,
          showTicker: false,
          showLogo: true,
          logoType: "image",
          logoImage: "",
          programLogoImage: "/custom/program-logo.png"
        }
      }));
    });

    expect(element(".radar-berita-template.cg-lower-third")?.className).toContain("no-ticker");
    expect(element(".cg-ticker-bar")).toBeNull();
    expect(element(".cg-logo-box-left img")?.getAttribute("src")).toBe("/custom/program-logo.png");
    expect(element(".cg-logo-space")).not.toBeNull();

    await act(async () => {
      root.render(createElement(RadarBeritaGraphic, {
        type: "HEADLINE",
        fields: { headline: "SOLO LIVE" },
        master: { ...master, showLogo: false, showProgramLogo: false, showLiveBadge: true, showTicker: false },
        contentKey: 2
      }));
    });
    await advance(broadcastMotion.logoOutMs + 50);
    expect(element(".radar-live-badge.solo")).not.toBeNull();
    expect(element(".cg-logo-space")).toBeNull();
  });

  it("renders WEATHER morph strip inside logo box when showWeather is enabled", async () => {
    await act(async () => {
      root.render(createElement(RadarBeritaGraphic, {
        type: "HEADLINE",
        fields: { headline: "INFO CUACA HARI INI" },
        master: {
          ...master,
          showWeather: true,
          weatherLocations: [{ adm4: forecast.adm4, label: "JAKARTA PUSAT" }]
        }
      }));
    });
    await act(async () => { await Promise.resolve(); });
    await advance(50);

    expect(element(".cg-logo-box-left")?.className).toContain("radar-weather-active");
    expect(element(".radar-weather-strip")).not.toBeNull();
    expect(element(".cg-weather-city")?.textContent).toContain("JAKARTA PUSAT");
    expect(element(".cg-weather-temperature")?.textContent).toContain("29°C");
  });

  it("updates text content smoothly on UPDATE without recreating DOM nodes", async () => {
    await act(async () => { root.render(createElement(OverlayWindow)); });
    await send({ type: "SYNC", onAir: true, graphic, fields, master });
    await advance(broadcastMotion.panelInMs);

    const headlineNodeBefore = element(".cg-headline-plate");
    const updatedFields = { ...fields, headline: "PENUMPANG MEMADATI PERON 2", subline: "Situasi Terkini" };
    await send({ type: "UPDATE", graphicId: graphic.id, fields: updatedFields, master });

    expect(element(".cg-headline-plate")).toBe(headlineNodeBefore);
    expect(element(".cg-headline-plate")?.textContent).toContain("PENUMPANG MEMADATI PERON 2");
    expect(element(".cg-subline-plate")?.textContent).toContain("Situasi Terkini");
  });

  it("plays smooth exit transition on CLEAR while preserving persistent master logo and ticker", async () => {
    await act(async () => { root.render(createElement(OverlayWindow)); });
    await send({ type: "SYNC", onAir: false, master });
    await advance(broadcastMotion.panelInMs);
    const logoNode = element(".cg-logo-box-left");
    expect(logoNode).not.toBeNull();

    await send({ type: "TAKE", graphic, fields, master });
    await advance(broadcastMotion.panelInMs);
    expect(element(".cg-logo-box-left")).toBe(logoNode);

    await send({ type: "CLEAR", master });
    expect(element(".cg-content-layer")?.className).toContain("cg-exit");
    await advance(broadcastMotion.retainMs + 100);

    expect(element(".cg-headline-plate")).toBeNull();
    expect(element(".cg-subline-plate")).toBeNull();
    expect(element(".cg-logo-box-left")).toBe(logoNode);
    expect(element(".cg-ticker-bar")).not.toBeNull();
  });

  it("handles independent detail toggle OUT with cg-detail-out and expands headline to single-layout", async () => {
    await act(async () => { root.render(createElement(OverlayWindow)); });
    await send({ type: "SYNC", onAir: true, graphic, fields, master });
    await advance(broadcastMotion.panelInMs);

    const singleFields = { ...fields, showDetail: "false", layoutStyle: "single" };
    await send({ type: "SWITCH_DETAIL", graphic: { ...graphic, draftFields: singleFields }, fields: singleFields, master });

    expect(element(".cg-subline-plate")?.className).toContain("cg-detail-out");
    await advance(broadcastMotion.detailOutMs + 50);

    expect(element(".cg-subline-plate")).toBeNull();
    expect(element(".cg-headline-plate")?.className).toContain("single-layout");
  });

  it("renders RadarBeritaPreview with fixed SOT demo copy, all mode options, weather toggle, and preserves master layers on fetch", async () => {
    fetchMock.mockImplementationOnce(async () => ({
      ok: true,
      json: async () => ({
        tickerText: "TICKER LIVE SERVER",
        showLogo: false,
        showTicker: false,
        showLiveBadge: false
      })
    }));

    await act(async () => { root.render(createElement(RadarBeritaPreview)); });
    await act(async () => { await Promise.resolve(); });
    await advance(broadcastMotion.panelInMs);

    expect(host.textContent).toContain("Radar Berita");
    expect(host.textContent).toContain(radarBeritaPalette.deepBlue);
    expect(host.textContent).toContain(radarBeritaPalette.deepRed);
    expect(host.textContent).toContain(radarBeritaPalette.darkNavy);
    expect(element(".radar-berita-template.cg-lower-third")).not.toBeNull();
    expect(element(".cg-headline-plate")?.textContent).toContain("Tanti");
    expect(element(".cg-subline-plate")?.textContent).toContain("Pengunjung Stasiun Citayam");
    expect(element(".cg-logo-box-left")).not.toBeNull();
    expect(element(".radar-live-badge")).not.toBeNull();
    expect(element(".cg-ticker-bar")).not.toBeNull();

    const optionValues = Array.from(host.querySelectorAll("select option")).map((o) => (o as HTMLOptionElement).value);
    expect(optionValues).toEqual(expect.arrayContaining([
      "SOT", "HEADLINE", "HEADLINE_SINGLE", "HIGHLIGHT", "LOCATION", "REPORTER", "BREAKING", "PARAGRAPH", "CREDITS"
    ]));
    expect(host.textContent).toContain("Cuaca: OFF");
  });

  it("renders Radar Berita CREDITS inside .radar-credits animation wrapper and animates out on CLEAR", async () => {
    await act(async () => { root.render(createElement(OverlayWindow)); });
    const creditsGraphic: GraphicItem = {
      ...graphic,
      id: "radar-credits-1",
      templateType: "CREDITS",
      draftFields: { creditList: "REPORTER: DINA KUSUMA\nEDITOR: BAGUS PRATAMA" }
    };
    await send({ type: "SYNC", onAir: true, graphic: creditsGraphic, fields: creditsGraphic.draftFields, master });
    await advance(broadcastMotion.panelInMs);

    const creditsEl = element(".radar-berita-template .cg-headline-plate.single-layout.credits .radar-credits.cg-credit-box");
    expect(creditsEl).not.toBeNull();
    expect(creditsEl?.textContent).toContain("DINA KUSUMA");

    await send({ type: "CLEAR", master });
    expect(element(".cg-content-layer")?.classList.contains("cg-exit")).toBe(true);
    expect(element(".radar-berita-template .cg-exit .radar-credits")).not.toBeNull();
    await advance(broadcastMotion.retainMs + 50);
    expect(element(".radar-credits")).toBeNull();
  });
});
