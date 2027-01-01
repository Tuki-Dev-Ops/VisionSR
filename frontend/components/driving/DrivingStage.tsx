"use client";

import * as React from "react";
import { RouteMap } from "@/components/driving/RouteMap";
import { useFeeds, useSlam } from "@/hooks/useDriving";
import type { Theme } from "@/hooks/useTheme";
import { Stage } from "@/lib/driving/stage";
import type { Drive } from "@/lib/driving/world";
import { useDrivingStore } from "@/store/drivingStore";

/** The 3D view of a drive, and the loop that feeds every other panel. */
export default function DrivingStage({ drive, theme }: { drive: Drive; theme: Theme }) {
  const host = React.useRef<HTMLDivElement>(null);
  const [stage, setStage] = React.useState<Stage | null>(null);
  const [status, setStatus] = React.useState<"loading" | "ready" | "failed">("loading");
  const mode = useDrivingStore((s) => s.mode);
  const { data: slam } = useSlam(drive.id, mode === "slam" && drive.buildings.length > 0);
  const { data: feeds } = useFeeds(drive.id);

  React.useEffect(() => {
    setStatus("loading");
    let current: Stage;
    try {
      current = new Stage(host.current!, drive);
    } catch (error) {
      console.warn("WebGL is not available", error);
      setStatus("failed");
      return;
    }
    let live = true;
    setStage(current);
    current.start().then(
      () => live && setStatus("ready"),
      (error: unknown) => {
        if (!live) return;
        console.warn("The 3D view could not start", error);
        setStatus("failed");
      },
    );
    return () => {
      live = false;
      setStage(null);
      current.dispose();
    };
  }, [drive]);

  React.useEffect(() => stage?.setNight(theme === "dark"), [stage, theme]);
  React.useEffect(() => stage?.setWeather(feeds?.weather ?? null), [stage, feeds]);
  React.useEffect(() => {
    if (slam) stage?.setSlam(slam);
  }, [stage, slam]);

  return (
    <>
      <div ref={host} className="absolute inset-0" />
      {mode === "map" && <RouteMap drive={drive} theme={theme} />}
      {status !== "ready" && (
        <p role="status" className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-fg-muted">
          {status === "loading"
            ? "Loading the 3D view"
            : "The 3D view could not start. It needs WebGL 2; check that hardware acceleration is on."}
        </p>
      )}
    </>
  );
}
