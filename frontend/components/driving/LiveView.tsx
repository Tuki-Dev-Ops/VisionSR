"use client";

import * as React from "react";
import { attachView, type ViewId } from "@/lib/driving/views";

/** Sharper than this is not worth the copy: these are small pictures of a moving scene. */
const MAX_PIXEL_RATIO = 1.5;

/** A canvas the render loop draws into for as long as it is on the page. */
export function LiveView({ id, label }: { id: ViewId; label: string }) {
  const attach = React.useCallback(
    (canvas: HTMLCanvasElement | null) => {
      if (!canvas) return;
      const resize = new ResizeObserver(([entry]) => {
        const ratio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
        canvas.width = Math.round(entry.contentRect.width * ratio);
        canvas.height = Math.round(entry.contentRect.height * ratio);
      });
      resize.observe(canvas);
      const detach = attachView(id, canvas);
      return () => {
        resize.disconnect();
        detach();
      };
    },
    [id],
  );

  return (
    <canvas ref={attach} role="img" aria-label={label} className="absolute inset-0 size-full" />
  );
}
