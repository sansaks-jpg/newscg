import { useEffect, useRef, useState } from "react";
import { createOverlayPlayback } from "./overlayPlayback";
import { subscribeLiveStream } from "./liveStream";

/** Program and browser output consume the same events and retain the same OUT frames. */
export function useOverlayPlayback(options?: { role?: "output" | "monitor"; sessionId?: string | null }) {
  const role = options?.role || "output";
  const sessionId = options?.sessionId || "default";
  const [playback] = useState(() => createOverlayPlayback((next) => setState(next)));
  const [state, setState] = useState(playback.initial);
  const initializedRef = useRef(false);

  useEffect(() => {
    if (initializedRef.current) {
      playback.reset();
    } else {
      initializedRef.current = true;
    }

    const unsubscribe = subscribeLiveStream(
      role,
      {
        onEvent: (event) => playback.receive(event)
      },
      sessionId
    );

    return () => {
      unsubscribe();
      playback.dispose();
    };
  }, [playback, role, sessionId]);

  return state;
}
