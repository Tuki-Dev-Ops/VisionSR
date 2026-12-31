"use client";

import * as React from "react";
import { useDrivingStore } from "@/store/drivingStore";

/** Seconds the picture may be off before it is worth a seek, which costs a visible hitch. */
const PLAYING_DRIFT_S = 0.3;
const PAUSED_DRIFT_S = 0.05;

/** The dashcam clip, held to the replay clock. `onError` must be stable. */
export function RecordedVideo({ src, onError }: { src: string; onError: (src: string) => void }) {
  const ref = React.useRef<HTMLVideoElement>(null);

  React.useEffect(() => {
    const video = ref.current;
    if (!video) return;

    // Fetched whole, because seeking a URL needs range requests and not every static
    // server answers those.
    const abort = new AbortController();
    let url = "";
    fetch(src, { signal: abort.signal })
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.blob();
      })
      .then((blob) => {
        url = URL.createObjectURL(blob);
        video.src = url;
      })
      .catch(() => {
        if (!abort.signal.aborted) onError(src);
      });

    const sync = () => {
      const { frame, playing } = useDrivingStore.getState();
      if (!frame || video.readyState < HTMLMediaElement.HAVE_METADATA) return;
      const target = Math.min(frame.time, video.duration);
      const allowed = playing ? PLAYING_DRIFT_S : PAUSED_DRIFT_S;
      if (!video.seeking && Math.abs(video.currentTime - target) > allowed) {
        video.currentTime = target;
      }
      if (playing && video.paused && target < video.duration) {
        // Rejects when a pause comes first; the next sync settles it.
        video.play().catch(() => {});
      } else if (!playing && !video.paused) {
        video.pause();
      }
    };
    const unsubscribe = useDrivingStore.subscribe(sync);
    video.addEventListener("loadedmetadata", sync);

    return () => {
      unsubscribe();
      video.removeEventListener("loadedmetadata", sync);
      abort.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [src, onError]);

  return (
    <video
      ref={ref}
      muted
      playsInline
      onError={() => onError(src)}
      aria-label="Front camera, recorded and blurred for privacy"
      className="absolute inset-0 size-full object-cover"
    />
  );
}
