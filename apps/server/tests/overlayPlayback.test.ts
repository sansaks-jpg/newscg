import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultMasterOverlayState, broadcastMotion, liputan7Motion, masterOverlayPatchSchema } from "@newscg/shared";
import type { GraphicItem, OverlayPlaybackState } from "@newscg/shared";
import { createOverlayPlayback } from "../../web/src/overlayPlayback";
import { subscribeLiveStream } from "../../web/src/liveStream";
import { advanceTicker, tickerCopies, tickerFrameDue } from "../../web/src/tickerMotion";

const master = { ...defaultMasterOverlayState, showLogo: true, showTicker: true };
const graphic = (id: string) => ({ id, templateType: "HEADLINE", draftFields: { headline: id } } as GraphicItem);
function setup() {
  vi.useFakeTimers();
  let current: OverlayPlaybackState;
  const player = createOverlayPlayback((next) => { current = next; });
  current = player.initial;
  const take = (id: string, revision?: number) => player.receive({ type: "TAKE", graphic: graphic(id), fields: { headline: id }, master, revision });
  return { player, take, state: () => current };
}
afterEach(() => vi.useRealTimers());

describe("output playback", () => {
  it("finishes the outgoing panel before replacing the headline", () => {
    const { take, state } = setup();
    take("A"); take("B");
    vi.advanceTimersByTime(320);
    expect(state().graphic?.id).toBe("A");
    expect(state().exiting).toBe(true);
    vi.advanceTimersByTime(broadcastMotion.retainMs - 320);
    expect(state().graphic?.id).toBe("B");
    expect(state().exiting).toBe(false);
  });
  it("updates the pending headline without putting its text on the outgoing panel", () => {
    const { player, take, state } = setup();
    take("A"); take("B");
    player.receive({ type: "UPDATE", graphicId: "B", fields: { headline: "B revised" }, master });
    expect(state().fields?.headline).toBe("A");
    vi.advanceTimersByTime(broadcastMotion.retainMs);
    expect(state().fields?.headline).toBe("B revised");
    const key = state().animationKey;
    player.receive({ type: "UPDATE", graphicId: "B", fields: { headline: "Final" }, master });
    expect(state().animationKey).toBe(key);
    expect(state().fields?.headline).toBe("Final");
  });
  it("keeps only the latest queued TAKE and cancels stale removals", () => {
    const { player, take, state } = setup();
    take("A"); take("B"); take("C");
    vi.advanceTimersByTime(broadcastMotion.retainMs);
    expect(state().graphic?.id).toBe("C");
    player.receive({ type: "CLEAR", master });
    take("D");
    vi.advanceTimersByTime(2000);
    expect(state().graphic?.id).toBe("D");
  });
  it("OUT preserves the master while emergency clear removes everything immediately", () => {
    const { player, take, state } = setup();
    take("A");
    player.receive({ type: "CLEAR", master });
    vi.advanceTimersByTime(broadcastMotion.retainMs);
    expect(state().graphic).toBeNull();
    expect(state().master.showTicker).toBe(true);
    take("B"); take("C");
    player.receive({ type: "CLEAR_ALL_IMMEDIATE" });
    expect(state().blackout).toBe(true);
    vi.advanceTimersByTime(2000);
    expect(state().graphic).toBeNull();
    expect(state().master.showLogo).toBe(false);
  });
  it("allows a new TAKE during ALL OUT without a delayed blackout", () => {
    const { player, take, state } = setup();
    take("A");
    player.receive({ type: "CLEAR_ALL_ANIMATED" });
    expect(state().exitAll).toBe(true);
    vi.advanceTimersByTime(100);
    take("B");
    vi.advanceTimersByTime(2000);
    expect(state().graphic?.id).toBe("B");
    expect(state().blackout).toBe(false);
    expect(state().exitAll).toBe(false);
  });
  it("ignores repeated revisions but accepts a fresh SYNC without replay", () => {
    const { player, take, state } = setup();
    take("A", 3);
    const key = state().animationKey;
    take("B", 3); take("C", 2);
    expect(state().graphic?.id).toBe("A");
    player.receive({ type: "SYNC", onAir: true, graphic: graphic("A"), fields: { headline: "restored" }, master, revision: 3 });
    expect(state().animationKey).toBe(key);
    expect(state().synced).toBe(true);
    expect(state().fields?.headline).toBe("restored");
    player.dispose();
  });
  it("cancels a pending TAKE when OUT arrives", () => {
    const { player, take, state } = setup();
    take("A"); take("B");
    player.receive({ type: "CLEAR", master });
    vi.advanceTimersByTime(2000);
    expect(state().graphic).toBeNull();
  });
  it("accepts an authoritative SYNC after the server restarts its revision counter", () => {
    const { player, take, state } = setup();
    take("A", 100);
    player.receive({ type: "SYNC", onAir: false, graphic: null, fields: null, master, revision: 1 });
    take("B", 2);
    expect(state().graphic?.id).toBe("B");
  });
  it("treats a blank authoritative SYNC as an immediately empty output and accepts the next TAKE", () => {
    const { player, take, state } = setup();
    take("A", 10);
    player.receive({ type: "SYNC", onAir: false, graphic: null, fields: null,
      master: { ...master, showLogo: false, showTicker: false, showLiveBadge: false }, revision: 20 });
    expect(state().blackout).toBe(true);
    expect(state().graphic).toBeNull();
    take("B", 21);
    expect(state().blackout).toBe(false);
    expect(state().graphic?.id).toBe("B");
  });
  it("applies the latest master when switching detail without an OUT phase", () => {
    const { player, take, state } = setup();
    take("A");
    const updatedMaster = { ...master, tickerText: "TICKER SAAT GANTI DETAIL" };
    player.receive({ type: "SWITCH_DETAIL", graphic: graphic("B"),
      fields: { headline: "B" }, master: updatedMaster });
    expect(state().graphic?.id).toBe("B");
    expect(state().master.tickerText).toBe("TICKER SAAT GANTI DETAIL");
  });
  it("applies the switch master when restoring a missing prior graphic", () => {
    const { player, state } = setup();
    const incomingMaster = { ...master, tickerText: "MASTER BARU", showLiveBadge: true };
    player.receive({ type: "SWITCH_DETAIL", graphic: graphic("B"),
      fields: { headline: "B" }, master: incomingMaster });
    expect(state().graphic?.id).toBe("B");
    expect(state().master).toEqual(incomingMaster);
  });
  it("does not restore a stale master after the outgoing detail disappears", () => {
    const { player, state } = setup();
    player.receive({ type: "TAKE", graphic: graphic("A"),
      fields: { headline: "A", layoutStyle: "sub", subline: "DETAIL LAMA" }, master });
    player.receive({ type: "SWITCH_DETAIL", graphic: graphic("B"),
      fields: { headline: "B", name: "Narasumber", contentMode: "sot" }, master });
    const updatedMaster = { ...master, tickerText: "TICKER TERBARU", showLiveBadge: true };
    player.receive({ type: "MASTER_UPDATE", master: updatedMaster });
    vi.advanceTimersByTime(broadcastMotion.detailOutMs + 20);
    expect(state().graphic?.id).toBe("B");
    expect(state().master).toEqual(updatedMaster);
  });
  it("keeps UPDATE master and content while a detail switch is queued", () => {
    const { player, state } = setup();
    player.receive({ type: "TAKE", graphic: graphic("A"),
      fields: { headline: "A", layoutStyle: "sub", subline: "DETAIL LAMA" }, master });
    player.receive({ type: "SWITCH_DETAIL", graphic: graphic("B"), fields: { headline: "B" }, master });
    const updatedMaster = { ...master, tickerText: "BERITA CEPAT" };
    player.receive({ type: "UPDATE", graphicId: "B", fields: { headline: "B DIREVISI" }, master: updatedMaster });
    vi.advanceTimersByTime(broadcastMotion.detailOutMs + 20);
    expect(state().fields?.headline).toBe("B DIREVISI");
    expect(state().master.tickerText).toBe("BERITA CEPAT");
  });
  it("waits for an ongoing TAKE OUT before applying a newer detail switch", () => {
    const { player, take, state } = setup();
    take("A", 10);
    take("B", 11);
    vi.advanceTimersByTime(180);
    const newerMaster = { ...master, showLiveBadge: true, tickerText: "BERITA C" };
    player.receive({ type: "SWITCH_DETAIL", graphic: graphic("C"),
      fields: { headline: "C" }, master: newerMaster, revision: 12 });
    player.receive({ type: "UPDATE", graphicId: "C",
      fields: { headline: "C FINAL" }, master: newerMaster, revision: 13 });
    expect(state().graphic?.id).toBe("A");
    expect(state().exiting).toBe(true);
    expect(state().master).toEqual(newerMaster);
    vi.advanceTimersByTime(broadcastMotion.retainMs - 180);
    expect(state().graphic?.id).toBe("C");
    expect(state().fields?.headline).toBe("C FINAL");
    expect(state().exiting).toBe(false);
  });
});

describe("ticker canvas motion", () => {
  it("rejects invalid speeds and shared ticker writes through master PATCH", () => {
    expect(masterOverlayPatchSchema.safeParse({ tickerSpeed: 0 }).success).toBe(false);
    expect(masterOverlayPatchSchema.safeParse({ tickerSpeed: 251 }).success).toBe(false);
    expect(masterOverlayPatchSchema.safeParse({ tickerSpeed: 85, tickerRevision: 42, tickerText: "Berita baru" }).success).toBe(false);
    expect(masterOverlayPatchSchema.safeParse({ outputFps: 25 }).success).toBe(true);
    expect(masterOverlayPatchSchema.safeParse({ outputFps: 30 }).success).toBe(true);
    expect(masterOverlayPatchSchema.safeParse({ outputFps: 60 }).success).toBe(true);
    expect(masterOverlayPatchSchema.safeParse({ outputFps: 45 }).success).toBe(false);
  });
  it("exits headline, then ticker, then logo before blackout", () => {
    const { player, take, state } = setup();
    take("A");
    player.receive({ type: "CLEAR_ALL_ANIMATED" });
    expect(state().graphic?.id).toBe("A");
    expect(state().master.showLogo).toBe(true);
    expect(state().master.showTicker).toBe(true);
    expect(state().exiting).toBe(true);
    expect(state().exitAll).toBe(true);
    expect(state().blackout).toBe(false);
    vi.advanceTimersByTime(broadcastMotion.retainMs - 1);
    expect(state().graphic?.id).toBe("A");
    expect(state().master.showTicker).toBe(true);
    expect(state().blackout).toBe(false);
    vi.advanceTimersByTime(1);
    expect(state().graphic).toBeNull();
    expect(state().master.showTicker).toBe(false);
    expect(state().master.showLogo).toBe(true);
    vi.advanceTimersByTime(broadcastMotion.tickerOutMs + 19);
    expect(state().master.showLogo).toBe(true);
    vi.advanceTimersByTime(1);
    expect(state().master.showLogo).toBe(false);
    expect(state().blackout).toBe(false);
    vi.advanceTimersByTime(broadcastMotion.logoOutMs + 20);
    expect(state().blackout).toBe(true);
  });
  it.each([25, 30, 60] as const)("paces a 60 Hz browser to %i ticker updates per second", (fps) => {
    let nextFrameAt: number | undefined;
    let frames = 0;
    for (let i = 0; i < 60; i++) {
      const result = tickerFrameDue(i * 1000 / 60, nextFrameAt, fps);
      nextFrameAt = result.nextFrameAt;
      if (result.render) frames++;
    }
    expect(frames).toBe(fps);
  });
  it.each([25, 30, 50, 60])("moves 85 canvas pixels in one second at %i fps", (fps) => {
    let position = 0;
    for (let i = 0; i < fps; i++) position = advanceTicker(position, 1000 / fps, 85, 10000).position;
    expect(position).toBeCloseTo(85, 8);
  });
  it("changes speed without resetting the position", () => {
    const next = advanceTicker(450, 100, 105, 5000);
    expect(next.position).toBe(460.5);
  });
  it("wraps fractional widths without rounding or a gap", () => {
    const next = advanceTicker(499.5, 20, 85, 500.25);
    expect(next.position).toBeCloseTo(.95, 8);
    expect(next.wrapped).toBe(true);
  });
  it("covers the viewport for short and long messages", () => {
    for (const width of [15.5, 200, 4000]) expect(tickerCopies(1920, width) * width).toBeGreaterThan(1920);
  });
  it("does not fast-forward after browser suspension", () => {
    expect(advanceTicker(100, 60000, 85, 4000).position).toBeCloseTo(108.5);
  });

  it("waits liputan7Motion.copyOutMs + 20 on Liputan 7 SWITCH_DETAIL while CNN stays broadcastMotion.detailOutMs + 20", () => {
    const cnnSetup = setup();
    const cnnMaster = { ...master, broadcastTemplate: "cnn" as const };
    cnnSetup.player.receive({
      type: "TAKE",
      graphic: graphic("CNN1"),
      fields: { headline: "H1", subline: "Old CNN", showDetail: "true" },
      master: cnnMaster
    });
    cnnSetup.player.receive({
      type: "SWITCH_DETAIL",
      graphic: graphic("CNN1"),
      fields: { headline: "H1", subline: "New CNN", showDetail: "true" },
      master: cnnMaster
    });
    vi.advanceTimersByTime(broadcastMotion.detailOutMs + 19);
    expect(cnnSetup.state().fields?.subline).toBe("Old CNN");
    vi.advanceTimersByTime(1);
    expect(cnnSetup.state().fields?.subline).toBe("New CNN");

    const l7Setup = setup();
    const l7Master = { ...master, broadcastTemplate: "liputan7" as const };
    l7Setup.player.receive({
      type: "TAKE",
      graphic: graphic("L7"),
      fields: { headline: "H1", subline: "Old L7", showDetail: "true" },
      master: l7Master
    });
    l7Setup.player.receive({
      type: "SWITCH_DETAIL",
      graphic: graphic("L7"),
      fields: { headline: "H1", subline: "New L7", showDetail: "true" },
      master: l7Master
    });
    vi.advanceTimersByTime(broadcastMotion.detailOutMs + 20);
    expect(l7Setup.state().fields?.subline).toBe("Old L7");
    vi.advanceTimersByTime(liputan7Motion.copyOutMs + 20 - (broadcastMotion.detailOutMs + 20) - 1);
    expect(l7Setup.state().fields?.subline).toBe("Old L7");
    vi.advanceTimersByTime(1);
    expect(l7Setup.state().fields?.subline).toBe("New L7");
  });

  it("preserves the active exit timer and queues the latest pending graphic on TAKE during exit", () => {
    const { take, state } = setup();
    take("A");
    take("B");
    expect(state().graphic?.id).toBe("A");
    expect(state().exiting).toBe(true);

    vi.advanceTimersByTime(300);
    take("C");
    expect(state().graphic?.id).toBe("A");
    expect(state().exiting).toBe(true);

    // Timer was NOT reset to a fresh retainMs: completes at original retainMs from take("B")
    vi.advanceTimersByTime(broadcastMotion.retainMs - 300 - 1);
    expect(state().graphic?.id).toBe("A");
    vi.advanceTimersByTime(1);
    expect(state().graphic?.id).toBe("C");
    expect(state().exiting).toBe(false);
  });

  it("reset() clears playback state and revision tracking for session switch", () => {
    const { player, take, state } = setup();
    take("A", 5);
    expect(state().graphic?.id).toBe("A");
    // Older revision is ignored before reset()
    take("STALE", 4);
    expect(state().graphic?.id).toBe("A");

    player.reset();
    expect(state().graphic).toBeNull();
    expect(state().exiting).toBe(false);

    // Lower revision from a newly opened session is accepted after reset()
    take("B", 1);
    expect(state().graphic?.id).toBe("B");
  });

  it("clears presenter role, socialHandle, and subline on SWITCH_DETAIL intermediate commit", () => {
    const { player, state } = setup();
    const reporter = { id: "REP1", templateType: "REPORTER", draftFields: { name: "Dina", role: "Reporter", socialHandle: "@dina", subline: "Jakarta" } } as GraphicItem;
    player.receive({
      type: "TAKE",
      graphic: reporter,
      fields: { name: "Dina", role: "Reporter", socialHandle: "@dina", subline: "Jakarta" },
      master
    });
    player.receive({
      type: "SWITCH_DETAIL",
      graphic: graphic("H2"),
      fields: { headline: "BERITA UTAMA", subline: "Detail baru" },
      master
    });

    // Intermediate commit keeps outgoing graphic while clearing presenter detail fields for OUT animation
    expect(state().graphic?.id).toBe("REP1");
    expect(state().fields).toMatchObject({
      name: "Dina",
      role: "",
      socialHandle: "",
      subline: "",
      showDetail: "false",
      layoutStyle: "single",
      showSot: "false"
    });

    vi.advanceTimersByTime(broadcastMotion.detailOutMs + 20);
    expect(state().graphic?.id).toBe("H2");
    expect(state().fields).toEqual({ headline: "BERITA UTAMA", subline: "Detail baru" });
  });
});

describe("liveStream shared connection sync", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("only requests server sync for a new listener when no lastSyncEvent is cached", () => {
    const sockets: Array<{
      readyState: number;
      send: ReturnType<typeof vi.fn>;
      close: ReturnType<typeof vi.fn>;
      onopen?: () => void;
      onmessage?: (ev: { data: string }) => void;
      onclose?: () => void;
    }> = [];

    class MockWebSocket {
      static OPEN = 1;
      readyState = 1;
      send = vi.fn();
      close = vi.fn();
      onopen?: () => void;
      onmessage?: (ev: { data: string }) => void;
      onclose?: () => void;
      constructor(_url: string) {
        sockets.push(this);
      }
    }

    vi.stubGlobal("window", { location: { protocol: "http:", host: "localhost:3000" } });
    vi.stubGlobal("WebSocket", MockWebSocket);

    const listener1Events: string[] = [];
    const listener2Events: string[] = [];
    const listener3Events: string[] = [];

    // 1. Existing connection WITHOUT lastSyncEvent -> attaching a second listener requests sync
    const unsub1 = subscribeLiveStream("monitor", { onEvent: (e) => listener1Events.push(e.type) }, "sync-test");
    expect(sockets).toHaveLength(1);
    const ws = sockets[0];
    expect(ws.send).not.toHaveBeenCalled();

    const unsub2 = subscribeLiveStream("monitor", { onEvent: (e) => listener2Events.push(e.type) }, "sync-test");
    expect(ws.send).toHaveBeenCalledTimes(1);
    expect(ws.send).toHaveBeenCalledWith("sync");

    // 2. Once a SYNC/TAKE event has populated lastSyncEvent, attaching another listener replays cached SYNC without ws.send("sync")
    ws.onmessage?.({
      data: JSON.stringify({ type: "TAKE", graphic: graphic("G1"), fields: { headline: "G1" }, master, revision: 1 })
    });
    const unsub3 = subscribeLiveStream("monitor", { onEvent: (e) => listener3Events.push(e.type) }, "sync-test");
    expect(ws.send).toHaveBeenCalledTimes(1);
    expect(listener3Events).toEqual(["SYNC"]);
    expect(listener1Events).toEqual(["TAKE"]);

    unsub1();
    unsub2();
    unsub3();
  });
});
