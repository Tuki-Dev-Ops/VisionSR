/**
 * Small live views (aerial, cameras, LiDAR) all come from the one WebGL context of the
 * main view: the render loop draws each in turn and copies it onto the 2D canvas that a
 * panel has registered here. A view nobody shows costs nothing.
 */
export type ViewId = "aerial" | "front" | "left" | "right" | "rear" | "lidar";

const canvases = new Map<ViewId, HTMLCanvasElement>();

export let dashcam: { video: HTMLVideoElement; overlay: HTMLCanvasElement; mediaTime: number | null } | null = null;

export function attachDashcam(video: HTMLVideoElement, overlay: HTMLCanvasElement) {
  dashcam = { video, overlay, mediaTime: null };
  let callback = 0;
  const presented: VideoFrameRequestCallback = (_, metadata) => {
    if (dashcam?.video !== video) return;
    dashcam.mediaTime = metadata.mediaTime;
    callback = video.requestVideoFrameCallback(presented);
  };
  if (video.requestVideoFrameCallback) callback = video.requestVideoFrameCallback(presented);
  return () => {
    if (callback) video.cancelVideoFrameCallback(callback);
    if (dashcam?.video === video) dashcam = null;
  };
}

/** Use as a ref callback: `<canvas ref={(el) => attachView("front", el)} />`. */
export function attachView(id: ViewId, canvas: HTMLCanvasElement): () => void {
  canvases.set(id, canvas);
  return () => {
    if (canvases.get(id) === canvas) canvases.delete(id);
  };
}

export function attachedViews(): ReadonlyMap<ViewId, HTMLCanvasElement> {
  return canvases;
}
