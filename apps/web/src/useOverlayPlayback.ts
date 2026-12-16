import { useEffect, useState } from "react";
import { createOverlayPlayback } from "./overlayPlayback";
import { subscribeLiveStream } from "./liveStream";

/** Program and browser output consume the same events and retain the same OUT frames. */
export function useOverlayPlayback(options?: { role?: "output" | "monitor" }) {
  const role = options?.role || "output";
  const [playback] = useState(() => createOverlayPlayback((next) => setState(next)));
  const [state, setState] = useState(playback.initial);

  useEffect(() => {
    const unsubscribe = subscribeLiveStream(role, {
      onEvent: (event) => playback.receive(event)
    });

    return () => {
      unsubscribe();
      playback.dispose();
    };
  }, [playback, role]);

  return state;
}
