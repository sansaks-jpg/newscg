import { broadcastMotion, defaultMasterOverlayState, getGraphicRetainMs, hasVisibleMasterLayers, liputan7Motion } from "@newscg/shared";
import type { MasterOverlayState, OverlayEvent, OverlayPlaybackState } from "@newscg/shared";

function getDetailSwitchOutMs(master?: MasterOverlayState): number {
  return master?.broadcastTemplate === "liputan7"
    ? liputan7Motion.copyOutMs + 20
    : broadcastMotion.detailOutMs + 20;
}

export function createOverlayPlayback(publish: (state: OverlayPlaybackState) => void) {
  const initialState: OverlayPlaybackState = {
    graphic: null, fields: null, master: defaultMasterOverlayState,
    exiting: false, exitAll: false, blackout: false, synced: true, animationKey: 0
  };
  let state: OverlayPlaybackState = initialState;
  let revision = -1;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: Extract<OverlayEvent, { type: "TAKE" | "SWITCH_DETAIL" }> | null = null;
  const commit = (patch: Partial<OverlayPlaybackState>) => {
    state = { ...state, ...patch };
    publish(state);
  };
  const cancel = () => { clearTimeout(timer); timer = undefined; pending = null; };
  const enter = (event: Extract<OverlayEvent, { type: "TAKE" | "SWITCH_DETAIL" }>) => commit({
    graphic: event.graphic, fields: event.fields, exiting: false, exitAll: false,
    blackout: false, synced: false, animationKey: state.animationKey + 1
  });
  return {
    initial: initialState,
    dispose: cancel,
    reset() {
      cancel();
      revision = -1;
      state = initialState;
      publish(state);
    },
    receive(event: OverlayEvent) {
      if (event.revision !== undefined) {
        if (event.type !== "SYNC" && event.revision <= revision) return;
        revision = event.revision;
      }
      switch (event.type) {
        case "SYNC": {
          cancel();
          const hasLiveGraphic = Boolean(event.onAir && event.graphic && event.fields);
          const hasMaster = hasVisibleMasterLayers(event.master);
          commit({ graphic: event.onAir ? event.graphic : null, fields: event.onAir ? event.fields : null,
            master: event.master, exiting: false, exitAll: false, blackout: !hasLiveGraphic && !hasMaster, synced: true });
          break;
        }
        case "TAKE": {
          const needsOut = Boolean(state.graphic && state.graphic.id !== event.graphic.id);
          if (needsOut && state.exiting && !state.exitAll && timer) {
            // An exit animation is already running for the outgoing graphic.
            // Replace the queued destination without restarting the active exit timer.
            pending = event;
            commit({ master: event.master, exitAll: false, blackout: false, synced: false });
            break;
          }
          cancel();
          if (needsOut) {
            pending = event;
            commit({ master: event.master, exitAll: false, blackout: false, exiting: true, synced: false });
            timer = setTimeout(() => {
              const next = pending;
              pending = null;
              timer = undefined;
              if (next) enter(next);
            }, getGraphicRetainMs(state.master));
          } else if (state.graphic && !state.exiting) {
            commit({ master: event.master, exitAll: false, blackout: false, fields: event.fields });
          } else {
            state = { ...state, master: event.master };
            enter(event);
          }
          break;
        }
        case "SWITCH_DETAIL": {
          if (state.exiting && pending && timer) {
            // A full panel OUT is already running. Replace its queued destination
            // without cutting the outgoing graphic or restarting the timer.
            pending = event;
            commit({ master: event.master, exitAll: false, blackout: false });
            break;
          }
          cancel();
          if (!state.graphic || state.exiting) {
            state = { ...state, master: event.master };
            enter({ ...event, type: "TAKE" });
            break;
          }
          const oldFields = state.fields || {};
          const oldType = state.graphic.templateType;
          const isPresenter = oldType === "REPORTER" || oldFields.contentMode === "presenter";
          const hasDetail =
            (oldType === "SOT" && oldFields.showSot !== "false") ||
            (isPresenter && Boolean(oldFields.role?.trim() || oldFields.socialHandle?.trim() || oldFields.subline?.trim())) ||
            (oldFields.layoutStyle !== "single" && Boolean(oldFields.subline?.trim()));
          if (hasDetail) {
            pending = event;
            commit({
              fields: {
                ...oldFields,
                showDetail: "false",
                layoutStyle: "single",
                showSot: "false",
                ...(isPresenter ? { role: "", socialHandle: "", subline: "" } : {})
              },
              master: event.master
            });
            timer = setTimeout(() => {
              const next = pending;
              pending = null;
              timer = undefined;
              // Master changes are broadcast independently during the detail OUT.
              // Preserve the latest master instead of restoring the switch snapshot.
              if (next) commit({ graphic: next.graphic, fields: next.fields });
            }, getDetailSwitchOutMs(state.master));
          } else commit({ graphic: event.graphic, fields: event.fields, master: event.master });
          break;
        }
        case "UPDATE":
          commit({ master: event.master });
          if (pending?.graphic.id === event.graphicId) pending = { ...pending, fields: event.fields };
          else if (!pending && !state.exiting && state.graphic?.id === event.graphicId) commit({ fields: event.fields });
          break;
        case "MASTER_UPDATE":
          if (state.exitAll) {
            cancel();
            commit({ graphic: null, fields: null, exiting: false, exitAll: false });
          }
          commit({ master: event.master, blackout: false });
          break;
        case "CLEAR":
          cancel();
          if (!state.graphic) {
            commit({ ...(event.master ? { master: event.master } : {}), exiting: false, exitAll: false, synced: false });
            break;
          }
          commit({ ...(event.master ? { master: event.master } : {}), exiting: true, synced: false });
          timer = setTimeout(() => {
            const next = pending;
            pending = null;
            timer = undefined;
            if (next) enter(next);
            else commit({ graphic: null, fields: null, exiting: false });
          }, getGraphicRetainMs(state.master));
          break;
        case "CLEAR_ALL_IMMEDIATE":
        case "CLEAR_ALL_ANIMATED":
        case "CLEAR_ALL": {
          cancel();
          const finish = () => {
            timer = undefined;
            commit({ graphic: null, fields: null, exiting: false, exitAll: false, blackout: true,
              master: { ...state.master, showLogo: false, showTicker: false, showLiveBadge: false, showProgramLogo: false, showWeather: false } });
          };
          if (event.type === "CLEAR_ALL_ANIMATED" || (event.type === "CLEAR_ALL" && (event as any).immediate === false)) {
            commit({ exiting: true, exitAll: true, synced: false });
            timer = setTimeout(() => {
              commit({ graphic: null, fields: null, exiting: false,
                master: { ...state.master, showTicker: false } });
              timer = setTimeout(() => {
                if (state.master.broadcastTemplate === "liputan7") {
                  commit({ master: { ...state.master, showProgramLogo: false, showWeather: false } });
                  timer = setTimeout(() => {
                    commit({ master: { ...state.master, showLogo: false, showLiveBadge: false } });
                    timer = setTimeout(finish, liputan7Motion.logoOutMs + 20);
                  }, Math.max(liputan7Motion.logoOutMs, liputan7Motion.weatherMorphMs) + 20);
                  return;
                }
                const hideLogos = () => {
                  commit({ master: { ...state.master, showLogo: false, showLiveBadge: false, showProgramLogo: false } });
                  timer = setTimeout(finish, Math.max(broadcastMotion.logoOutMs, broadcastMotion.liveOutMs) + 20);
                };
                hideLogos();
              }, broadcastMotion.tickerOutMs + 20);
            }, state.graphic ? getGraphicRetainMs(state.master) : 0);
          } else finish();
          break;
        }
        case "LIVE_STATE":
          break;
        default:
          console.warn("Event overlay tidak dikenal diabaikan:", event);
          break;
      }
    }
  };
}
