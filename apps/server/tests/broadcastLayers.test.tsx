// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { broadcastMotion, defaultMasterOverlayState, getBroadcastColorTheme, headlineBulletinPreset, liputan7Motion, selectBroadcastColorTheme } from "@newscg/shared";
import type { GraphicItem, MasterOverlayState, OverlayEvent, WeatherForecast } from "@newscg/shared";
import OverlayWindow from "../../web/src/OverlayWindow";
import { ProgramMonitor } from "../../web/src/ProgramMonitor";
import { SimpleProductionEditor } from "../../web/src/SimpleProductionEditor";
import TemplatePreview from "../../web/src/TemplatePreview";

let root: Root;
let host: HTMLDivElement;
const streams: TestEventSource[] = [];
class TestEventSource {
  onmessage: ((event: MessageEvent) => void) | null = null;
  constructor() { streams.push(this); }
  close() { this.onmessage = null; }
}
const forecast: WeatherForecast = {
  adm4: "31.71.03.1001", village: "Kemayoran", city: "Jakarta Pusat", timezone: "Asia/Jakarta",
  condition: "rain", description: "Hujan Ringan", temperature: 29, minimum: 25, maximum: 30, source: "BMKG",
  validAt: "2026-10-15T09:00:00Z", expiresAt: "2026-10-15T12:00:00Z", forecastDate: "2026-10-15",
  fetchedAt: "2026-10-15T10:00:00Z", sourceUrl: "https://api.bmkg.go.id/publik/prakiraan-cuaca?adm4=31.71.03.1001", isDaytime: true
};
const fetchMock = vi.fn();
const master = { ...defaultMasterOverlayState, showLogo: true, showTicker: true, showLiveBadge: true };
const fields = { headline: "HEADLINE PERTAMA", subline: "Keterangan Berita", kicker: "TOPIK",
  location: "JAKARTA", layoutStyle: "sub", showLocation: "true", showKicker: "true", showDetail: "true" };
const graphic = { id: "headline-1", templateType: "HEADLINE", draftFields: fields } as GraphicItem;
const element = (selector: string) => host.querySelector(selector) as HTMLElement | null;
const send = async (event: OverlayEvent) => act(async () => {
  for (const stream of streams) stream.onmessage?.(new MessageEvent("message", { data: JSON.stringify(event) }));
});
const advance = (ms: number) => act(async () => { vi.advanceTimersByTime(ms); });

beforeEach(() => {
  vi.useFakeTimers();
  streams.length = 0;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("EventSource", TestEventSource);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve() } });
  fetchMock.mockReset().mockImplementation(async (url: string) => {
    const adm4 = new URL(url, "http://localhost").searchParams.get("adm4") || forecast.adm4;
    return { ok: true, json: async () => ({ ...forecast, adm4 }) };
  });
  vi.stubGlobal("fetch", fetchMock);
  const style = document.createElement("style");
  // Load both the legacy template and the new motion rules in application order.
  style.textContent = ["broadcast-cnn.css", "broadcast-motion.css", "broadcast-palettes.css"]
    .map((file) => readFileSync(resolve(__dirname, "../../web/src", file), "utf8")).join("\n");
  document.head.append(style);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.head.innerHTML = "";
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe.each([{ name: "output", Component: OverlayWindow }, { name: "Program", Component: ProgramMonitor }])("broadcast layer lifecycle ($name)", ({ Component }) => {
  it("renders only the applied rundown ticker, ignores legacy cue overrides, and has no fallback on an empty ticker", async () => {
    await act(async () => root.render(createElement(Component)));
    const legacyFields = { ...fields, ticker: "TICKER CUE LAMA" };
    await send({ type: "SYNC", onAir: true, graphic, fields: legacyFields,
      master: { ...master, tickerText: "TICKER RUNDOWN A", tickerRundownId: "A", tickerRevision: 1 } });
    expect(element(".cg-ticker-content")?.textContent).toContain("TICKER RUNDOWN A");
    expect(host.textContent).not.toContain("TICKER CUE LAMA");
    await send({ type: "MASTER_UPDATE", master: { ...master, tickerText: "TICKER RUNDOWN B", tickerRundownId: "B", tickerRevision: 2 } });
    expect(element(".cg-ticker-content")?.textContent).toContain("TICKER RUNDOWN B");
    expect(host.textContent).not.toContain("TICKER RUNDOWN A");
    await send({ type: "MASTER_UPDATE", master: { ...master, tickerText: "", tickerRundownId: "EMPTY", tickerRevision: 3 } });
    expect(element(".cg-ticker-content")?.textContent).toBe("");
    expect(host.textContent).not.toContain("INFORMASI TERKINI");
    await send({ type: "MASTER_UPDATE", master: { ...master, tickerText: "ISI BARU", tickerRundownId: "EMPTY", tickerRevision: 3 } });
    expect(element(".cg-ticker-content")?.textContent).toContain("ISI BARU");
  });
  it("immediately reflects a reconnect SYNC with no ON AIR layers", async () => {
    await act(async () => root.render(createElement(Component)));
    await send({ type: "TAKE", graphic, fields, master });
    expect(element(".cg-location-tag")).not.toBeNull();
    expect(element(".cg-logo-box.standalone")).not.toBeNull();
    await send({ type: "SYNC", onAir: false, graphic: null, fields: null,
      master: { ...defaultMasterOverlayState, showLogo: false, showTicker: false, showLiveBadge: false }, revision: 100 });
    expect(element(".cg-main-box")).toBeNull();
    expect(element(".cg-location-tag")).toBeNull();
    expect(element(".cg-logo-box.standalone")).toBeNull();
    expect(element(".cg-ticker-bar")).toBeNull();
  });
  it("removes the previous location on reconnect when only master layers remain", async () => {
    await act(async () => root.render(createElement(Component)));
    await send({ type: "TAKE", graphic, fields, master, revision: 10 });
    expect(element(".cg-location-tag")?.textContent).toBe("JAKARTA");
    await send({ type: "SYNC", onAir: false, graphic: null, fields: null, master, revision: 11 });
    expect(element(".cg-main-box")).toBeNull();
    expect(element(".cg-location-tag")).toBeNull();
    expect(element(".cg-ticker-bar")).not.toBeNull();
    expect(element(".cg-logo-box.standalone")).not.toBeNull();
  });
  it("renders HIGHLIGHT above the full-width headline and uses staged topic IN/OUT", async () => {
    await act(async () => root.render(createElement(Component)));
    const bulletin = { ...headlineBulletinPreset, headline: "HEADLINE PEMBUKA" };
    await send({ type: "TAKE", graphic, fields: bulletin, master });
    const panel = element(".cg-main-box");
    const label = element(".cg-kicker-tab");
    const title = element(".cg-headline-row-single");
    const ticker = element(".cg-ticker-track");
    expect(panel).not.toBeNull();
    expect(label?.textContent).toBe("HIGHLIGHT");
    expect(title?.textContent).toBe(bulletin.headline);
    expect(element(".cg-location-tag")).toBeNull();
    expect(element(".cg-headline-label")).toBeNull();
    expect(element(".cg-subline-row")).toBeNull();
    expect(getComputedStyle(label!).animation).toContain("news-topic-in");
    expect(getComputedStyle(label!).animation).toContain(`${broadcastMotion.topicInDelayMs}ms`);
    await send({ type: "UPDATE", graphicId: graphic.id, fields: { ...bulletin, headline: "JUDUL REVISI", kicker: "BERITA UTAMA" }, master });
    expect(element(".cg-main-box")).toBe(panel);
    expect(element(".cg-kicker-tab")).toBe(label);
    expect(element(".cg-headline-row-single")).toBe(title);
    expect(title?.textContent).toBe("JUDUL REVISI");
    expect(label?.textContent).toBe("BERITA UTAMA");
    expect(element(".cg-ticker-track")).toBe(ticker);
    await send({ type: "CLEAR", master });
    expect(getComputedStyle(label!).animation).toContain("news-topic-out");
    await advance(broadcastMotion.topicOutMs + 20);
    expect(element(".cg-kicker-tab")).toBeNull();
    expect(element(".cg-main-box")).toBe(panel);
    await advance(broadcastMotion.retainMs - broadcastMotion.topicOutMs - 20);
    expect(element(".cg-main-box")).toBeNull();
    expect(element(".cg-ticker-track")).toBe(ticker);
  });

  it("renders legacy side-label cues as topics and allows the topic to be hidden after normalization", async () => {
    await act(async () => root.render(createElement(Component)));
    await send({ type: "TAKE", graphic, fields: { headline: "JUDUL LAMA", headlinePresentation: "bulletin",
      headlineLabel: "HEADLINE", layoutStyle: "single", showKicker: "false" }, master });
    expect(element(".cg-headline-label")).toBeNull();
    expect(element(".cg-kicker-tab")?.textContent).toBe("HIGHLIGHT");
    await send({ type: "UPDATE", graphicId: graphic.id, fields: { headline: "JUDUL LAMA", headlinePresentation: "bulletin",
      kicker: "HIGHLIGHT", showKicker: "false", layoutStyle: "single" }, master });
    await advance(broadcastMotion.topicOutMs + 20);
    expect(element(".cg-kicker-tab")).toBeNull();
  });

  it.each(["studio-navy", "studio-graphite", "studio-copper"] as const)("applies %s to every layer without replaying the headline or ticker", async (colorTheme) => {
    await act(async () => root.render(createElement(Component)));
    await send({ type: "TAKE", graphic, fields, master });
    const panel = element(".cg-main-box");
    const headline = element(".cg-headline-row");
    const ticker = element(".cg-ticker-track");
    const logo = element(".cg-logo-box.standalone");
    const themedMaster = selectBroadcastColorTheme(master, colorTheme);
    await send({ type: "MASTER_UPDATE", master: themedMaster });
    expect(element(".cg-main-box")).toBe(panel);
    expect(element(".cg-headline-row")).toBe(headline);
    expect(element(".cg-ticker-track")).toBe(ticker);
    expect(element(".cg-logo-box.standalone")).toBe(logo);
    expect(element(".cg-lower-third")?.dataset.colorTheme).toBe(colorTheme);
    expect(element(".cg-location-tag")?.dataset.colorTheme).toBe(colorTheme);
    expect(element(".cg-lower-third")?.style.getPropertyValue("--cg-color-panel")).toBe(getBroadcastColorTheme(colorTheme).colors.panel);
    expect(element(".cg-brand-cnn")).toBeNull();
    /* ticker badge removed */
    expect(getComputedStyle(panel!).animation).toContain("news-panel-in");
    await send({ type: "CLEAR", master: themedMaster });
    expect(getComputedStyle(panel!).animation).toContain("news-panel-out");
    await advance(broadcastMotion.retainMs);
    expect(element(".cg-main-box")).toBeNull();
    expect(element(".cg-lower-third")?.dataset.colorTheme).toBe(colorTheme);
  });

  it("shows the story headline above the SOT speaker and role", async () => {
    await act(async () => root.render(createElement(Component)));
    const sotGraphic = { ...graphic, id: "sot-1", templateType: "SOT" as const };
    await send({ type: "TAKE", graphic: sotGraphic, fields: {
      headline: "PENCARIAN 5 JURNALIS HILANG", name: "Riski Dwianto",
      role: "Kasie Ops Basarnas Banten", contentMode: "sot"
    }, master });
    expect(element(".cg-headline-row")?.textContent).toBe("Riski Dwianto");
    expect(element(".cg-subline-row")?.textContent).toContain("Kasie Ops");
    expect(element(".cg-subline-row")?.textContent).toContain("Kasie Ops Basarnas Banten");
  });

  it("closes detail before SOT enters while keeping the headline panel", async () => {
    await act(async () => root.render(createElement(Component)));
    await send({ type: "TAKE", graphic, fields, master });
    await advance(700);
    const panel = element(".cg-main-box");
    const headline = element(".cg-headline-row");
    const sotGraphic = { ...graphic, id: "sot-2", templateType: "SOT" as const };
    await send({ type: "SWITCH_DETAIL", graphic: sotGraphic, fields: {
      headline: fields.headline, name: "Riski Dwianto", role: "Kasie Ops", contentMode: "sot"
    }, master });
    expect(element(".cg-main-box")).toBe(panel);
    expect(element(".cg-headline-row")).toBe(headline);
    /* SOT uses subline */
    expect(getComputedStyle(element(".cg-subline-row > .cg-copy-motion")!).animation).toContain("news-text-out");
    await advance(broadcastMotion.detailOutMs + 20);
    expect(element(".cg-main-box")).toBe(panel);
    expect(element(".cg-headline-row")).toBe(headline);
    expect(element(".cg-subline-row")?.textContent).toContain("Kasie Ops");
    await send({ type: "SWITCH_DETAIL", graphic, fields, master });
    expect(element(".cg-subline-row")).not.toBeNull();
    await advance(broadcastMotion.detailOutMs + 20);
    expect(element(".cg-main-box")).toBe(panel);
    expect(element(".cg-headline-row")).toBe(headline);
    /* SOT uses subline */
    expect(element(".cg-subline-row")?.textContent).toBe(fields.subline);
  });

  it("assigns IN animations to every visible layer, including headline text and clock", async () => {
    await act(async () => root.render(createElement(Component)));
    await send({ type: "TAKE", graphic, fields, master });
    for (const [selector, name] of [
      [".cg-main-box", "news-panel-in"], [".cg-headline-row > .cg-copy-motion", "news-text-in"],
      [".cg-subline-row > .cg-copy-motion", "news-detail-in"], [".cg-kicker-tab", "news-topic-in"],
      [".cg-location-tag", "news-location-in"], [".cg-logo-box.standalone", "news-logo-in"],
      [".cg-standalone-live-badge", "news-topic-in"], [".cg-ticker-bar", "news-ticker-in"],
      [".cg-ticker-clock", "news-ticker-item-in"]
    ]) {
      const node = element(selector!);
      expect(node, selector).not.toBeNull();
      expect(getComputedStyle(node!).animation, selector).toContain(name);
    }
    if (name === "output") {
      expect(getComputedStyle(element(".cg-text-area")!).overflowX).toBe("hidden");
      expect(getComputedStyle(element(".cg-headline-row")!).overflowX).toBe("hidden");
      expect(getComputedStyle(element(".cg-headline-row")!).animation).toBe("none");
    }
  });

  it("retains the headline throughout OUT in both Program and /output", async () => {
    await act(async () => root.render(createElement(Component)));
    await send({ type: "TAKE", graphic, fields, master });
    await advance(700);
    await send({ type: "CLEAR", master });
    expect(getComputedStyle(element(".cg-main-box")!).animation).toContain("news-panel-out");
    expect(getComputedStyle(element(".cg-headline-row > .cg-copy-motion")!).animation).toContain("news-text-out");
    await advance(broadcastMotion.retainMs - 1);
    expect(element(".cg-main-box")).not.toBeNull();
    await advance(1);
    expect(element(".cg-main-box")).toBeNull();
    expect(element(".cg-ticker-bar")).not.toBeNull();
    expect(element(".cg-logo-box.standalone")).not.toBeNull();
  });

  it("updates text and adds detail without replacing the headline or restarting master layers", async () => {
    await act(async () => root.render(createElement(Component)));
    await send({ type: "TAKE", graphic, fields: { ...fields, subline: "", layoutStyle: "single" }, master });
    const panel = element(".cg-main-box");
    const headline = element(".cg-headline-row-single");
    const ticker = element(".cg-ticker-track");
    await send({ type: "UPDATE", graphicId: graphic.id, fields: { ...fields, headline: "JUDUL DIPERBARUI" }, master });
    expect(element(".cg-main-box")).toBe(panel);
    expect(element(".cg-headline-row")).toBe(headline);
    expect(element(".cg-ticker-track")).toBe(ticker);
    expect(headline?.textContent).toBe("JUDUL DIPERBARUI");
    expect(getComputedStyle(element(".cg-subline-row > .cg-copy-motion")!).animation).toContain("news-detail-in");
    await send({ type: "UPDATE", graphicId: graphic.id, fields: { ...fields, subline: "", layoutStyle: "single", showKicker: "false" }, master });
    expect(getComputedStyle(element(".cg-subline-row > .cg-copy-motion")!).animation).toContain("news-text-out");
    expect(getComputedStyle(element(".cg-kicker-tab")!).animation).toContain("news-topic-out");
    await advance(broadcastMotion.topicOutMs + 20);
    expect(element(".cg-subline-row")).toBeNull();
    expect(element(".cg-kicker-tab")).toBeNull();
    expect(element(".cg-main-box")).toBe(panel);
  });

  it("animates master layers OUT and allows IN again before removal", async () => {
    await act(async () => root.render(createElement(Component)));
    await send({ type: "MASTER_UPDATE", master });
    await send({ type: "MASTER_UPDATE", master: defaultMasterOverlayState });
    expect(getComputedStyle(element(".cg-logo-box.standalone")!).animation).toContain("news-logo-out");
    expect(getComputedStyle(element(".cg-standalone-live-badge")!).animation).toContain("news-topic-out");
    expect(getComputedStyle(element(".cg-ticker-bar")!).animation).toMatch(/cg-bar-out|news-ticker-out/);
    expect(getComputedStyle(element(".cg-ticker-clock")!).animation).toMatch(/none|news-ticker-item-out/);
    expect(element(".empty-stage-center")).toBeNull();
    await advance(200);
    await send({ type: "MASTER_UPDATE", master });
    await advance(1000);
    expect(element(".cg-logo-box.standalone")).not.toBeNull();
    expect(getComputedStyle(element(".cg-ticker-bar")!).animation).toContain("news-ticker-in");
  });

  it("ALL OUT plays headline, ticker, and logo in order; emergency clear stays immediate", async () => {
    await act(async () => root.render(createElement(Component)));
    await send({ type: "TAKE", graphic, fields, master });
    await send({ type: "CLEAR_ALL_ANIMATED" });
    for (const selector of [".cg-main-box", ".cg-location-tag", ".cg-ticker-bar", ".cg-logo-box.standalone"])
      expect(element(selector), selector).not.toBeNull();
    expect(getComputedStyle(element(".cg-main-box")!).animation).toContain("news-panel-out");
    expect(getComputedStyle(element(".cg-ticker-bar")!).animation).not.toContain("news-ticker-out");
    expect(getComputedStyle(element(".cg-logo-box.standalone")!).animation).not.toContain("news-logo-out");
    await advance(broadcastMotion.retainMs);
    expect(element(".cg-main-box")).toBeNull();
    expect(getComputedStyle(element(".cg-ticker-bar")!).animation).toMatch(/cg-bar-out|news-ticker-out/);
    expect(getComputedStyle(element(".cg-logo-box.standalone")!).animation).not.toContain("news-logo-out");
    await advance(broadcastMotion.tickerOutMs + 20);
    expect(getComputedStyle(element(".cg-logo-box.standalone")!).animation).toContain("news-logo-out");
    await advance(broadcastMotion.logoOutMs + 20);
    expect(element(".cg-lower-third")).toBeNull();
    await send({ type: "TAKE", graphic, fields, master });
    await send({ type: "CLEAR_ALL_IMMEDIATE" });
    expect(element(".cg-lower-third")).toBeNull();
  });

  it("does not leave animation suppression on a synced graphic", async () => {
    await act(async () => root.render(createElement(Component)));
    await send({ type: "SYNC", onAir: true, graphic, fields, master });
    const panel = element(".cg-main-box");
    await send({ type: "SYNC", onAir: true, graphic, fields, master });
    expect(element(".cg-main-box")).toBe(panel);
    expect(host.querySelector(".cg-synced")).toBeNull();
    await send({ type: "CLEAR", master });
    expect(getComputedStyle(panel!).animation).toContain("news-panel-out");
  });

  it.each([
    { type: "REPORTER", mode: "presenter", selector: ".cg-presenter-row" },
    { type: "HEADLINE", mode: "paragraph", selector: ".cg-paragraph-row" },
    { type: "BREAKING", mode: "headline", selector: ".cg-headline-row" }
  ] as const)("animates $type/$mode text IN and OUT", async ({ type, mode, selector }) => {
    await act(async () => root.render(createElement(Component)));
    await send({ type: "TAKE", graphic: { ...graphic, templateType: type },
      fields: { ...fields, name: "NAMA REPORTER", role: "REPORTER", contentMode: mode }, master });
    expect(getComputedStyle(element(`${selector} > .cg-copy-motion`)!).animation).toContain("news-text-in");
    if (type === "REPORTER") expect(getComputedStyle(element(".cg-social-row > .cg-copy-motion")!).animation).toContain("news-detail-in");
    await send({ type: "CLEAR", master });
    expect(getComputedStyle(element(`${selector} > .cg-copy-motion`)!).animation).toContain("news-text-out");
    await advance(broadcastMotion.retainMs);
    expect(element(selector)).toBeNull();
  });
});

describe("broadcast color selection", () => {
  it("stages a color in Preview and only sends it when the operator applies MASTER", async () => {
    const updateMaster = vi.fn(async (_patch: Partial<MasterOverlayState>) => {});
    await act(async () => root.render(createElement(SimpleProductionEditor, {
      master, live: { connection: "STANDALONE", commandStatus: "idle", selectedGraphicId: null,
        onAirGraphicId: null, actualOverlayInputGuid: null, onAirSnapshot: null, lastActionAt: null,
        error: null, overlayClientsCount: 1 },
      reload: vi.fn(async () => {}), toast: vi.fn(), onUpdateMaster: updateMaster
    })));
    await send({ type: "SYNC", onAir: true, graphic, fields, master });
    const programPanel = element(".live-mini-screen-wrapper .cg-main-box");
    expect(programPanel).not.toBeNull();
    const select = element(".broadcast-color-select select") as HTMLSelectElement;
    await act(async () => {
      select.value = "studio-navy";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(updateMaster).not.toHaveBeenCalled();
    const layers = Array.from(host.querySelectorAll<HTMLElement>(".cg-lower-third"));
    expect(layers.map((node) => node.dataset.colorTheme)).toContain("studio-navy");
    expect(layers.map((node) => node.dataset.colorTheme)).toContain("cnn");
    expect(master.colorTheme).toBe("cnn");
    const urgent = Array.from(host.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent === "TICKER SEGERA")!;
    await act(async () => urgent.click());
    expect(urgent.disabled).toBe(true); // no rundown selected, never apply a shared ticker
    expect(updateMaster).not.toHaveBeenCalled();
    expect(select.value).toBe("studio-navy");
    const apply = Array.from(host.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent?.startsWith("TERAPKAN MASTER"))!;
    expect(apply.disabled).toBe(false);
    await act(async () => apply.click());
    expect(updateMaster).toHaveBeenCalledTimes(1);
    expect(updateMaster.mock.calls[0]?.[0]).toMatchObject({ colorTheme: "studio-navy", brandText: "NEWS UPDATE", logoText: "NEWS" });
    await send({ type: "MASTER_UPDATE", master: selectBroadcastColorTheme(master, "studio-navy") });
    expect(Array.from(host.querySelectorAll<HTMLElement>(".cg-lower-third")).every((node) => node.dataset.colorTheme === "studio-navy")).toBe(true);
    expect(host.contains(programPanel)).toBe(true);
  });

  it("the studio gallery uses the sequential production OUT and makes no live connection", async () => {
    await act(async () => root.render(createElement(TemplatePreview)));
    expect(streams).toHaveLength(0);
    expect(element(".preview-studio-reference")).not.toBeNull();
    const out = Array.from(host.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent === "Putar OUT semua")!;
    await act(async () => out.click());
    expect(element(".cg-main-box")).not.toBeNull();
    expect(getComputedStyle(element(".cg-ticker-bar")!).animation).not.toContain("news-ticker-out");
    await advance(broadcastMotion.retainMs);
    expect(element(".cg-main-box")).toBeNull();
    expect(getComputedStyle(element(".cg-ticker-bar")!).animation).toMatch(/cg-bar-out|news-ticker-out/);
    expect(getComputedStyle(element(".cg-logo-box.standalone")!).animation).not.toContain("news-logo-out");
    await advance(broadcastMotion.tickerOutMs + 20);
    expect(getComputedStyle(element(".cg-logo-box.standalone")!).animation).toContain("news-logo-out");
    await advance(broadcastMotion.logoOutMs + 20);
    expect(element(".cg-lower-third")).toBeNull();
  });

  it("the studio gallery offers the HIGHLIGHT topic preset", async () => {
    await act(async () => root.render(createElement(TemplatePreview)));
    const select = element(".template-demo-controls select") as HTMLSelectElement;
    expect(Array.from(select.options).map((option) => option.value)).toContain("highlight");
    await act(async () => { select.value = "highlight"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await advance(broadcastMotion.retainMs + 1200);
    expect(element(".cg-kicker-tab")?.textContent).toBe("HIGHLIGHT");
    expect(element(".cg-headline-row, .cg-headline-row-single")?.textContent).toContain("KEMARAU");
  });

  it("morphs weather strip in the CNN logo box immediately without requiring a CG lower-third or waiting 10 seconds", async () => {
    const cnnMasterWithWeather = { ...master, showLogo: true, showWeather: true };
    await act(async () => root.render(createElement(OverlayWindow)));
    await send({ type: "SYNC", onAir: false, master: cnnMasterWithWeather });
    await advance(broadcastMotion.panelInMs);

    expect(element(".cg-logo-box.standalone")).not.toBeNull();
    // Weather opens immediately with morph
    await advance(liputan7Motion.weatherMorphMs);
    expect(element(".cg-logo-box.standalone")?.classList.contains("cnn-weather-active")).toBe(true);
    expect(element(".cnn-weather-strip")).not.toBeNull();
    expect(element(".cg-weather-city")?.textContent).toBe("JAKARTA");
    expect(element(".cg-weather-temperature")?.textContent).toBe("29°C");

    await send({ type: "MASTER_UPDATE", master: { ...cnnMasterWithWeather, showWeather: false } });
    expect(element(".cnn-weather-strip")?.classList.contains("cg-weather-out")).toBe(true);
    await advance(750);
    expect(element(".cnn-weather-strip")).toBeNull();
    expect(element(".cg-logo-box.standalone")?.classList.contains("cnn-weather-active")).toBe(false);
  });

  it("shows the unified global ticker in Preview monitor across templates even without a rundown", async () => {
    const globalTickerMaster = {
      ...master,
      showTicker: true,
      tickerText: "BERITA UTAMA GLOBAL TERBARU",
      broadcastTemplate: "cnn" as const
    };
    await act(async () => root.render(createElement(SimpleProductionEditor, {
      master: globalTickerMaster,
      live: {
        connection: "STANDALONE", commandStatus: "idle", selectedGraphicId: null,
        onAirGraphicId: null, actualOverlayInputGuid: null, onAirSnapshot: null, lastActionAt: null,
        error: null, overlayClientsCount: 0
      },
      reload: vi.fn(async () => {}),
      toast: vi.fn(),
      onUpdateMaster: vi.fn(async () => {})
    })));

    const previewTicker = element(".preview-screen-wrapper .cg-ticker-content");
    expect(previewTicker).not.toBeNull();
    expect(previewTicker?.textContent).toContain("BERITA UTAMA GLOBAL TERBARU");
  });

  it("keeps cg-has-topic latched on .cg-content-layer during exit even after .cg-kicker-tab unmounts", async () => {
    await act(async () => root.render(createElement(OverlayWindow)));
    const topicFields = { ...fields, kicker: "TOPIK UTAMA", showTopic: "true" };
    await send({ type: "SYNC", onAir: true, graphic: { ...graphic, draftFields: topicFields }, fields: topicFields, master });
    await advance(broadcastMotion.panelInMs);

    expect(element(".cg-kicker-tab")?.textContent).toBe("TOPIK UTAMA");
    expect(element(".cg-content-layer")?.classList.contains("cg-has-topic")).toBe(true);

    await send({ type: "CLEAR", master });
    await advance(broadcastMotion.topicOutMs + 20);
    expect(element(".cg-kicker-tab")).toBeNull();
    expect(element(".cg-content-layer")).not.toBeNull();
    expect(element(".cg-content-layer")?.classList.contains("cg-has-topic")).toBe(true);

    await advance(broadcastMotion.retainMs);
    expect(element(".cg-content-layer")).toBeNull();
  });
});

