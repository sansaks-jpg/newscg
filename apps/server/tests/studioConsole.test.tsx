// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultMasterOverlayState } from "@newscg/shared";
import type { LiveState, MasterOverlayState, Rundown } from "@newscg/shared";
import App from "../../web/src/App";
import { StudioConsole } from "../../web/src/studio/StudioConsole";
import { SessionsLobby } from "../../web/src/studio/lobby/SessionsLobby";
import { TemplateSettingsPanel } from "../../web/src/studio/settings/TemplateSettingsPanel";

const broadcastGraphicSpy = vi.fn((_props: any) => null);
vi.mock("../../web/src/BroadcastGraphic", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../web/src/BroadcastGraphic")>();
  return {
    ...actual,
    BroadcastGraphic: (props: any) => broadcastGraphicSpy(props)
  };
});

let capturedMonitorOnEvent: ((event: any) => void) | null = null;
let interceptLiveStream = false;
vi.mock("../../web/src/liveStream", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../web/src/liveStream")>();
  return {
    ...actual,
    subscribeLiveStream: (role: any, handlers: any) => {
      if (interceptLiveStream) {
        if (role === "monitor" && handlers?.onEvent) {
          capturedMonitorOnEvent = handlers.onEvent;
        }
        return () => {};
      }
      return actual.subscribeLiveStream(role, handlers);
    }
  };
});

let root: Root;
let host: HTMLDivElement;
const fetchMock = vi.fn<typeof fetch>();

const baseLive: LiveState = {
  connection: "STANDALONE",
  commandStatus: "idle",
  selectedGraphicId: null,
  onAirGraphicId: null,
  actualOverlayInputGuid: null,
  onAirSnapshot: null,
  lastActionAt: null,
  error: null,
  overlayClientsCount: 1
};

const baseMaster: MasterOverlayState = {
  ...defaultMasterOverlayState,
  broadcastTemplate: "liputan7",
  showLogo: true,
  showProgramLogo: true,
  showTicker: false,
  showLiveBadge: false,
  showWeather: false
};

const sampleRundown: Rundown = {
  id: "rd-1",
  programName: "LIPUTAN 7 PETANG",
  title: "Edisi Utama",
  updatedAt: "2026-12-17T00:00:00Z",
  broadcastSchedule: null,
  items: [
    {
      id: "st-1",
      rundownId: "rd-1",
      slug: "HL-01",
      title: "RAPAT TERBATAS",
      format: "PKG",
      cgRequired: true,
      estimatedDurationSeconds: 90,
      sortOrder: 0,
      graphics: [
        {
          id: "g-1",
          itemId: "st-1",
          templateType: "HEADLINE",
          sortOrder: 0,
          lastPushedFields: null,
          draftFields: {
            headline: "RAPAT TERBATAS DIGELAR HARI INI",
            subline: "Dihadiri pimpinan daerah",
            kicker: "UTAMA",
            showKicker: "true",
            location: "JAKARTA",
            showLocation: "true",
            layoutStyle: "sub",
            showDetail: "true"
          }
        },
        {
          id: "g-sot-1",
          itemId: "st-1",
          templateType: "SOT",
          sortOrder: 1,
          lastPushedFields: null,
          draftFields: {
            name: "BUDI SANTOSO",
            role: "Direktur Utama",
            headline: "RAPAT TERBATAS"
          }
        }
      ]
    },
    {
      id: "st-empty",
      rundownId: "rd-1",
      slug: "HL-02",
      title: "BERITA TANPA CG",
      format: "VO",
      cgRequired: false,
      estimatedDurationSeconds: 60,
      sortOrder: 1,
      graphics: []
    }
  ]
};

function findButton(label: string): HTMLButtonElement {
  const btn = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(
    (b) => b.textContent?.trim() === label
  );
  expect(btn, `Expected button "${label}"`).toBeDefined();
  return btn!;
}

beforeEach(() => {
  broadcastGraphicSpy.mockClear();
  capturedMonitorOnEvent = null;
  interceptLiveStream = false;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "EventSource",
    class {
      onopen = null;
      onmessage = null;
      onerror = null;
      close() {}
    }
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    }
  );
  fetchMock.mockReset().mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes("/api/settings/news-anchor-defaults")) {
      return new Response(JSON.stringify({ name: "", role: "News Anchor" }), { status: 200 });
    }
    if (url.includes("/api/settings/reporter-defaults")) {
      return new Response(
        JSON.stringify({ name: "", role: "Reporter Lapangan", location: "" }),
        { status: 200 }
      );
    }
    if (url.includes("/api/settings/headline-defaults")) {
      return new Response(
        JSON.stringify({ headline: "", location: "", kicker: "", subline: "" }),
        { status: 200 }
      );
    }
    if (url.includes("/api/sessions")) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (url.includes("/api/live/")) {
      return new Response(JSON.stringify({ state: { ...baseLive, onAirGraphicId: "g-1" } }), {
        status: 200
      });
    }
    return new Response(JSON.stringify({ id: "created-1" }), { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  localStorage.removeItem("newscg-ui-mode");
  window.history.replaceState({}, "", "/");
});

describe("Studio Console end-to-end safety", () => {
  it("does NOT throw ZodError when switching to Anchor (P) or Reporter (O) with empty default names", async () => {
    const onToast = vi.fn();
    await act(async () => {
      root.render(
        createElement(StudioConsole, {
          rundown: sampleRundown,
          live: baseLive,
          master: baseMaster,
          activeTab: "kontrol",
          settingsSection: "template",
          activeStoryId: "st-1",
          canvasBackdrop: "grid",
          uiMode: "studio",
          enlargedPadMode: "cg",
          onSelectTab: vi.fn(),
          onSelectSettingsSection: vi.fn(),
          onStoryChange: vi.fn(),
          onChangeCanvasBackdrop: vi.fn(),
          onChangeUiMode: vi.fn(),
          onChangeEnlargedPadMode: vi.fn(),
          onBackToSessions: vi.fn(),
          onUpdateMaster: vi.fn(async () => {}),
          onRefresh: vi.fn(async () => {}),
          onLiveChange: vi.fn(),
          onCopyOutputUrl: vi.fn(async () => {}),
          onToast
        })
      );
    });

    // Click Anchor tab (empty name!) -> must NOT crash
    await act(async () => findButton("Anchor").click());
    expect(host.textContent).toContain("Nama News Anchor");

    // Click Reporter tab (empty name!) -> must NOT crash
    await act(async () => findButton("Reporter").click());
    expect(host.textContent).toContain("Nama Reporter");

    // Press Space while Reporter name is empty -> shows toast, no crash
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    });
    expect(onToast).toHaveBeenCalledWith(
      "Isi nama Reporter Lapangan terlebih dahulu sebelum TAKE."
    );
  });

  it("handles Rundown Credits switch and stories without graphics cleanly", async () => {
    await act(async () => {
      root.render(
        createElement(StudioConsole, {
          rundown: sampleRundown,
          live: baseLive,
          master: baseMaster,
          activeTab: "rundown",
          settingsSection: "template",
          activeStoryId: "st-1",
          canvasBackdrop: "grid",
          uiMode: "studio",
          enlargedPadMode: "cg",
          onSelectTab: vi.fn(),
          onSelectSettingsSection: vi.fn(),
          onStoryChange: vi.fn(),
          onChangeCanvasBackdrop: vi.fn(),
          onChangeUiMode: vi.fn(),
          onChangeEnlargedPadMode: vi.fn(),
          onBackToSessions: vi.fn(),
          onUpdateMaster: vi.fn(async () => {}),
          onRefresh: vi.fn(async () => {}),
          onLiveChange: vi.fn(),
          onCopyOutputUrl: vi.fn(async () => {}),
          onToast: vi.fn()
        })
      );
    });

    // Switch primary graphic mode to Credits -> must send creditList in PATCH
    await act(async () => findButton("Credits").click());
    const graphicPatch = fetchMock.mock.calls.find(
      ([url, opts]) => String(url).includes("/api/graphics/g-1") && opts?.method === "PATCH"
    );
    expect(graphicPatch).toBeDefined();
    const body = JSON.parse(String(graphicPatch![1]?.body));
    expect(body.templateType).toBe("CREDITS");
    expect(body.draftFields.creditList).toBeTruthy();

    // Select story with 0 graphics -> shows "Tambah Grafis Utama"
    const emptyRow = Array.from(host.querySelectorAll<HTMLElement>('[role="button"]')).find((el) =>
      el.textContent?.includes("BERITA TANPA CG")
    );
    expect(emptyRow).toBeDefined();
    await act(async () => emptyRow!.click());
    expect(host.textContent).toContain("Tambah Grafis Utama");
  });

  it("navigates Highlight multi-headline cues with ArrowRight/ArrowLeft without triggering TAKE and handles ArrowDown even when a button is focused", async () => {
    const highlightRundown: Rundown = {
      ...sampleRundown,
      items: [
        {
          id: "st-hl",
          rundownId: "rd-1",
          slug: "HL-MULTI",
          title: "HIGHLIGHT UTAMA",
          format: "PKG",
          cgRequired: true,
          estimatedDurationSeconds: 90,
          sortOrder: 0,
          graphics: [
            {
              id: "hl-1",
              itemId: "st-hl",
              templateType: "HEADLINE",
              sortOrder: 0,
              lastPushedFields: null,
              draftFields: {
                headline: "HEADLINE SATU",
                kicker: "HIGHLIGHT",
                showKicker: "true",
                headlinePresentation: "bulletin"
              }
            },
            {
              id: "hl-2",
              itemId: "st-hl",
              templateType: "HEADLINE",
              sortOrder: 1,
              lastPushedFields: null,
              draftFields: {
                headline: "HEADLINE DUA",
                kicker: "HIGHLIGHT",
                showKicker: "true",
                headlinePresentation: "bulletin"
              }
            }
          ]
        },
        ...sampleRundown.items
      ]
    };

    const onStoryChange = vi.fn();
    await act(async () => {
      root.render(
        createElement(StudioConsole, {
          rundown: highlightRundown,
          live: baseLive,
          master: baseMaster,
          activeTab: "kontrol",
          settingsSection: "template",
          activeStoryId: "st-hl",
          canvasBackdrop: "grid",
          uiMode: "studio",
          enlargedPadMode: "cg",
          onSelectTab: vi.fn(),
          onSelectSettingsSection: vi.fn(),
          onStoryChange,
          onChangeCanvasBackdrop: vi.fn(),
          onChangeUiMode: vi.fn(),
          onChangeEnlargedPadMode: vi.fn(),
          onBackToSessions: vi.fn(),
          onUpdateMaster: vi.fn(async () => {}),
          onRefresh: vi.fn(async () => {}),
          onLiveChange: vi.fn(),
          onCopyOutputUrl: vi.fn(async () => {}),
          onToast: vi.fn()
        })
      );
    });

    // Both resizable workspace splitters exist & Editor Preview + Overlay Master + data-broadcast-motion are present
    const splitters = host.querySelectorAll('[role="separator"]');
    expect(splitters.length).toBe(2);
    expect(host.querySelector(".sc-resizable-list")).not.toBeNull();
    expect(host.textContent).toContain("Editor Preview");
    expect(host.textContent).toContain("Overlay Master");
    expect(host.querySelectorAll("[data-broadcast-motion]").length).toBe(2);

    // Focus a button (simulating white focus ring) and press ArrowRight on Highlight -> moves to HL 2 without calling /api/live/take
    const someBtn = findButton("Headline");
    someBtn.focus();
    await act(async () => {
      someBtn.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    const takeCalls = fetchMock.mock.calls.filter(([u]) => String(u).includes("/api/live/take"));
    expect(takeCalls.length).toBe(0);

    // ArrowDown navigates to next story even while button had focus
    await act(async () => {
      someBtn.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    expect(onStoryChange).toHaveBeenCalledWith("st-1");
  });

  it("opens Edit dengan AI modal in Rundown tab", async () => {
    await act(async () => {
      root.render(
        createElement(StudioConsole, {
          rundown: sampleRundown,
          live: baseLive,
          master: baseMaster,
          activeTab: "rundown",
          settingsSection: "template",
          activeStoryId: "st-1",
          canvasBackdrop: "grid",
          uiMode: "studio",
          enlargedPadMode: "cg",
          onSelectTab: vi.fn(),
          onSelectSettingsSection: vi.fn(),
          onStoryChange: vi.fn(),
          onChangeCanvasBackdrop: vi.fn(),
          onChangeUiMode: vi.fn(),
          onChangeEnlargedPadMode: vi.fn(),
          onBackToSessions: vi.fn(),
          onUpdateMaster: vi.fn(async () => {}),
          onRefresh: vi.fn(async () => {}),
          onLiveChange: vi.fn(),
          onCopyOutputUrl: vi.fn(async () => {}),
          onToast: vi.fn()
        })
      );
    });

    await act(async () => findButton("Edit dengan AI").click());
    expect(host.textContent).toContain("Tambah / Edit Rundown dengan AI Agent");
  });

  it("renders UI Klasik toggle in SessionsLobby and Settings Output panel", async () => {
    const onSwitchClassicUi = vi.fn();
    await act(async () => {
      root.render(
        createElement(SessionsLobby, {
          rundowns: [sampleRundown],
          onOpenSession: vi.fn(),
          onSwitchClassicUi,
          onRefresh: vi.fn(async () => {}),
          onToast: vi.fn()
        })
      );
    });

    await act(async () => findButton("UI Klasik").click());
    expect(onSwitchClassicUi).toHaveBeenCalledTimes(1);
  });

  it("StudioMonitor uses overlay-stage-1080, caps outputFps to 30, and keeps safe-title outside data-broadcast-motion", async () => {
    await act(async () => {
      root.render(
        createElement(StudioConsole, {
          rundown: sampleRundown,
          live: baseLive,
          master: { ...baseMaster, outputFps: 60 },
          activeTab: "kontrol",
          settingsSection: "template",
          activeStoryId: "st-1",
          canvasBackdrop: "grid",
          uiMode: "studio",
          enlargedPadMode: "cg",
          onSelectTab: vi.fn(),
          onSelectSettingsSection: vi.fn(),
          onStoryChange: vi.fn(),
          onChangeCanvasBackdrop: vi.fn(),
          onChangeUiMode: vi.fn(),
          onChangeEnlargedPadMode: vi.fn(),
          onBackToSessions: vi.fn(),
          onUpdateMaster: vi.fn(async () => {}),
          onRefresh: vi.fn(async () => {}),
          onLiveChange: vi.fn(),
          onCopyOutputUrl: vi.fn(async () => {}),
          onToast: vi.fn()
        })
      );
    });

    const stages = host.querySelectorAll(".overlay-stage-1080[data-broadcast-motion]");
    expect(stages.length).toBe(2);

    const safeTitles = Array.from(host.querySelectorAll(".sc-safe-title"));
    expect(safeTitles.length).toBe(2);
    for (const safeTitle of safeTitles) {
      expect(safeTitle.closest("[data-broadcast-motion]")).toBeNull();
    }

    expect(broadcastGraphicSpy).toHaveBeenCalled();
    for (const [props] of broadcastGraphicSpy.mock.calls) {
      expect(props.master.outputFps).toBe(30);
    }
  });

  it("updates both showLogo and showProgramLogo on non-liputan7 logo toggle and sets showWeather on All Live", async () => {
    const onUpdateMaster = vi.fn(async () => {});
    const cnnMaster: MasterOverlayState = {
      ...baseMaster,
      broadcastTemplate: "cnn",
      showLogo: true,
      showProgramLogo: true,
      showTicker: false,
      showLiveBadge: false,
      showWeather: false
    };
    await act(async () => {
      root.render(
        createElement(StudioConsole, {
          rundown: sampleRundown,
          live: baseLive,
          master: cnnMaster,
          activeTab: "kontrol",
          settingsSection: "template",
          activeStoryId: "st-1",
          canvasBackdrop: "grid",
          uiMode: "studio",
          enlargedPadMode: "cg",
          onSelectTab: vi.fn(),
          onSelectSettingsSection: vi.fn(),
          onStoryChange: vi.fn(),
          onChangeCanvasBackdrop: vi.fn(),
          onChangeUiMode: vi.fn(),
          onChangeEnlargedPadMode: vi.fn(),
          onBackToSessions: vi.fn(),
          onUpdateMaster,
          onRefresh: vi.fn(async () => {}),
          onLiveChange: vi.fn(),
          onCopyOutputUrl: vi.fn(async () => {}),
          onToast: vi.fn()
        })
      );
    });

    // Toggle Logo off (hotkey 1) then Apply Master (hotkey m)
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "1", bubbles: true }));
    });
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "m", bubbles: true }));
    });
    expect(onUpdateMaster).toHaveBeenCalledWith(
      expect.objectContaining({ showLogo: false, showProgramLogo: false })
    );

    onUpdateMaster.mockClear();

    // All Live (5) sets showWeather: true on non-liputan7 templates too
    await act(async () => {
      findButton("All Live (5)").click();
    });
    expect(onUpdateMaster).toHaveBeenCalledWith(
      expect.objectContaining({
        showLogo: true,
        showProgramLogo: true,
        showTicker: true,
        showWeather: true
      })
    );
  });

  it("Escape inside open HotkeysModal closes modal without clearing live CG", async () => {
    await act(async () => {
      root.render(
        createElement(StudioConsole, {
          rundown: sampleRundown,
          live: { ...baseLive, onAirGraphicId: "gr-1" },
          master: baseMaster,
          activeTab: "kontrol",
          settingsSection: "template",
          activeStoryId: "st-1",
          canvasBackdrop: "grid",
          uiMode: "studio",
          enlargedPadMode: "cg",
          onSelectTab: vi.fn(),
          onSelectSettingsSection: vi.fn(),
          onStoryChange: vi.fn(),
          onChangeCanvasBackdrop: vi.fn(),
          onChangeUiMode: vi.fn(),
          onChangeEnlargedPadMode: vi.fn(),
          onBackToSessions: vi.fn(),
          onUpdateMaster: vi.fn(async () => {}),
          onRefresh: vi.fn(async () => {}),
          onLiveChange: vi.fn(),
          onCopyOutputUrl: vi.fn(async () => {}),
          onToast: vi.fn()
        })
      );
    });

    const hotkeysBtn = host.querySelector<HTMLButtonElement>('button[title="Pintasan Keyboard (?)"]');
    expect(hotkeysBtn).not.toBeNull();
    await act(async () => { hotkeysBtn!.click(); });
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();

    fetchMock.mockClear();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });

    expect(document.querySelector('[role="dialog"]')).toBeNull();
    const clearCalls = fetchMock.mock.calls.filter(([u]) => String(u).includes("/api/live/clear"));
    expect(clearCalls.length).toBe(0);
  });

  it("stageSot preserves inherited location/showLocation and restores unsaved headline edits on return", async () => {
    await act(async () => {
      root.render(
        createElement(StudioConsole, {
          rundown: sampleRundown,
          live: baseLive,
          master: baseMaster,
          activeTab: "kontrol",
          settingsSection: "template",
          activeStoryId: "st-1",
          canvasBackdrop: "grid",
          uiMode: "studio",
          enlargedPadMode: "cg",
          onSelectTab: vi.fn(),
          onSelectSettingsSection: vi.fn(),
          onStoryChange: vi.fn(),
          onChangeCanvasBackdrop: vi.fn(),
          onChangeUiMode: vi.fn(),
          onChangeEnlargedPadMode: vi.fn(),
          onBackToSessions: vi.fn(),
          onUpdateMaster: vi.fn(async () => {}),
          onRefresh: vi.fn(async () => {}),
          onLiveChange: vi.fn(),
          onCopyOutputUrl: vi.fn(async () => {}),
          onToast: vi.fn()
        })
      );
    });

    // Make an unsaved edit on the headline (toggle kicker off via hotkey T)
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "t", bubbles: true }));
    });

    // Stage SOT via hotkey K -> must retain inherited location & showLocation
    broadcastGraphicSpy.mockClear();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", bubbles: true }));
    });
    const sotCalls = broadcastGraphicSpy.mock.calls.filter(
      ([props]) => props.isLive === false && props.type === "SOT"
    );
    expect(sotCalls.length).toBeGreaterThan(0);
    const latestSot = sotCalls[sotCalls.length - 1]![0];
    expect(latestSot.fields.location).toBe("JAKARTA");
    expect(latestSot.fields.showLocation).toBe("true");

    // Press K again to return to headline -> must restore unsaved showKicker="false" edit
    broadcastGraphicSpy.mockClear();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", bubbles: true }));
    });
    const headlineCalls = broadcastGraphicSpy.mock.calls.filter(
      ([props]) => props.isLive === false && props.type === "HEADLINE"
    );
    expect(headlineCalls.length).toBeGreaterThan(0);
    const latestHeadline = headlineCalls[headlineCalls.length - 1]![0];
    expect(latestHeadline.fields.showKicker).toBe("false");
  });

  it("resets isUserStagingMasterRef when toggling stagedMaster back to live master so future master updates sync", async () => {
    const onUpdateMaster = vi.fn(async () => {});
    const renderWithMaster = (master: MasterOverlayState) =>
      createElement(StudioConsole, {
        rundown: sampleRundown,
        live: baseLive,
        master,
        activeTab: "kontrol",
        settingsSection: "template",
        activeStoryId: "st-1",
        canvasBackdrop: "grid",
        uiMode: "studio",
        enlargedPadMode: "cg",
        onSelectTab: vi.fn(),
        onSelectSettingsSection: vi.fn(),
        onStoryChange: vi.fn(),
        onChangeCanvasBackdrop: vi.fn(),
        onChangeUiMode: vi.fn(),
        onChangeEnlargedPadMode: vi.fn(),
        onBackToSessions: vi.fn(),
        onUpdateMaster,
        onRefresh: vi.fn(async () => {}),
        onLiveChange: vi.fn(),
        onCopyOutputUrl: vi.fn(async () => {}),
        onToast: vi.fn()
      });

    await act(async () => {
      root.render(renderWithMaster(baseMaster));
    });

    // Toggle logo off then back on -> stagedMaster matches live master again
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "1", bubbles: true }));
    });
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "1", bubbles: true }));
    });

    // External master update enables ticker -> Preview must sync and not report a stale diff
    broadcastGraphicSpy.mockClear();
    await act(async () => {
      root.render(renderWithMaster({ ...baseMaster, showTicker: true }));
    });
    const previewCalls = broadcastGraphicSpy.mock.calls.filter(
      ([props]) => props.isLive === false
    );
    expect(previewCalls.length).toBeGreaterThan(0);
    const latestProps = previewCalls[previewCalls.length - 1]![0];
    expect(latestProps.master.showTicker).toBe(true);

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "m", bubbles: true }));
    });
    expect(onUpdateMaster).not.toHaveBeenCalled();
  });

  it("App ignores stale reload() /api/live/master response after a fresher WS master event", async () => {
    interceptLiveStream = true;
    localStorage.setItem("newscg-ui-mode", "studio");
    window.history.replaceState({}, "", "/sessions/rd-1/kontrol");

    let resolveStaleMaster!: (res: Response) => void;
    const staleMasterPromise = new Promise<Response>((resolve) => {
      resolveStaleMaster = resolve;
    });

    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/api/rundowns")) {
        return new Response(JSON.stringify([sampleRundown]), { status: 200 });
      }
      if (url.endsWith("/api/settings")) {
        return new Response(JSON.stringify({}), { status: 200 });
      }
      if (url.endsWith("/api/live/state")) {
        return new Response(JSON.stringify(baseLive), { status: 200 });
      }
      if (url.endsWith("/api/live/master")) {
        return staleMasterPromise;
      }
      if (url.includes("/api/settings/news-anchor-defaults")) {
        return new Response(JSON.stringify({ name: "", role: "News Anchor" }), { status: 200 });
      }
      if (url.includes("/api/settings/reporter-defaults")) {
        return new Response(
          JSON.stringify({ name: "", role: "Reporter Lapangan", location: "" }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    await act(async () => {
      root.render(createElement(App));
    });

    expect(capturedMonitorOnEvent).not.toBeNull();

    // WS delivers fresher master update while reload()'s /api/live/master is still in flight
    await act(async () => {
      capturedMonitorOnEvent!({
        type: "MASTER_UPDATE",
        master: { ...baseMaster, showTicker: true, brandText: "WS FRESH" }
      });
    });

    // Now the stale reload() /api/live/master resolves with older values
    broadcastGraphicSpy.mockClear();
    await act(async () => {
      resolveStaleMaster(
        new Response(
          JSON.stringify({ ...baseMaster, showTicker: false, brandText: "STALE RELOAD" }),
          { status: 200 }
        )
      );
      await Promise.resolve();
    });

    const previewCalls = broadcastGraphicSpy.mock.calls.filter(
      ([props]) => props.isLive === false
    );
    expect(previewCalls.length).toBeGreaterThan(0);
    const latestProps = previewCalls[previewCalls.length - 1]![0];
    expect(latestProps.master.showTicker).toBe(true);
    expect(latestProps.master.brandText).toBe("WS FRESH");
  });

  it("TemplateSettingsPanel lets users type multi-digit tickerSpeed freely and clamps on blur/save", async () => {
    const onUpdateMaster = vi.fn(async () => {});
    const bccMaster: MasterOverlayState = {
      ...baseMaster,
      broadcastTemplate: "bcc",
      tickerSpeed: 85
    };

    const setInputValue = (input: HTMLInputElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };

    await act(async () => {
      root.render(
        createElement(TemplateSettingsPanel, {
          master: bccMaster,
          onUpdateMaster,
          onToast: vi.fn()
        })
      );
    });

    const numInput = host.querySelector<HTMLInputElement>('input[type="number"]');
    expect(numInput).not.toBeNull();

    // Typing "1", "12", "120" must not clamp prematurely on keystroke
    await act(async () => setInputValue(numInput!, "1"));
    expect(numInput!.value).toBe("1");
    await act(async () => setInputValue(numInput!, "12"));
    expect(numInput!.value).toBe("12");
    await act(async () => setInputValue(numInput!, "120"));
    expect(numInput!.value).toBe("120");

    // Blurring an out-of-range low value clamps to 30
    await act(async () => {
      numInput!.focus();
      setInputValue(numInput!, "10");
    });
    expect(numInput!.value).toBe("10");
    await act(async () => {
      numInput!.blur();
    });
    expect(numInput!.value).toBe("30");

    // Saving an out-of-range high value without blur clamps to 250
    await act(async () => setInputValue(numInput!, "999"));
    expect(numInput!.value).toBe("999");
    await act(async () => findButton("Simpan").click());
    expect(onUpdateMaster).toHaveBeenCalledWith(
      expect.objectContaining({ tickerSpeed: 250 })
    );
    expect(numInput!.value).toBe("250");
  });
});
