import { BroadcastPreviewBox } from "./BroadcastGraphic";
import { useOverlayPlayback } from "./useOverlayPlayback";

export function ProgramMonitor({ sessionId }: { sessionId?: string | null } = {}) {
  const state = useOverlayPlayback({ role: "monitor", sessionId });
  return <BroadcastPreviewBox graphic={state.graphic} fields={state.fields} master={state.master}
    isExiting={state.exiting} exitAll={state.exitAll} blackout={state.blackout}
    animationKey={state.animationKey} emptyText="OUTPUT KOSONG" isLive={true} />;
}
