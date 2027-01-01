"use client";

import * as React from "react";
import { attachDashcam } from "@/lib/driving/views";
import { useDrivingStore } from "@/store/drivingStore";

/** During playback the decoded video drives Stage. Seek only on attachment or pause. */
export function RecordedVideo({ src, hz, onError }: { src: string; hz: number; onError: (src: string) => void }) {
  const ref = React.useRef<HTMLVideoElement>(null);
  const overlay = React.useRef<HTMLCanvasElement>(null);

  React.useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const detach = attachDashcam(video, overlay.current!);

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

    let attached = false;
    const sync = () => {
      const { frame, playing } = useDrivingStore.getState();
      if (!frame || video.readyState < HTMLMediaElement.HAVE_METADATA) return;
      const target = Math.min(frame.time, video.duration);
      if ((!attached || !playing) && Math.abs(video.currentTime - target) > 0.2 / hz) {
        video.currentTime = target;
      }
      attached = true;
      if (playing && video.paused && !video.ended && target < video.duration) {
        // Rejects when a pause comes first; the next sync settles it.
        video.play().catch(() => {});
      } else if (!playing && !video.paused) {
        video.pause();
      }
    };
    const unsubscribe = useDrivingStore.subscribe(sync);
    video.addEventListener("loadedmetadata", sync);

    return () => {
      detach();
      unsubscribe();
      video.removeEventListener("loadedmetadata", sync);
      abort.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [src, hz, onError]);

  return (
    <>
    <video
      ref={ref}
      muted
      playsInline
      onError={() => onError(src)}
      aria-label="Front camera, recorded and blurred for privacy"
      className="absolute inset-0 size-full object-cover"
    />
    <canvas ref={overlay} width={854} height={480} aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full object-cover" />
    </>
  );
}
