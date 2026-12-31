/**
 * Small live views (aerial, cameras, LiDAR) all come from the one WebGL context of the
 * main view: the render loop draws each in turn and copies it onto the 2D canvas that a
 * panel has registered here. A view nobody shows costs nothing.
 */
export type ViewId = "aerial" | "front" | "left" | "right" | "rear" | "lidar";

const canvases = new Map<ViewId, HTMLCanvasElement>();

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
