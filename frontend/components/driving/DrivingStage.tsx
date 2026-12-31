"use client";

/* PLACEHOLDER until the 3D stage is integrated: runs the replay clock and draws nothing. */

import * as React from "react";
import type { Theme } from "@/hooks/useTheme";
import { findSpaces, parkedCars } from "@/lib/driving/parking";
import { assessLaneChange, predictImpact, predictPath, WallIndex } from "@/lib/driving/planner";
import { duration, frameAt, Track, type Drive } from "@/lib/driving/world";
import { useDrivingStore } from "@/store/drivingStore";

export default function DrivingStage({ drive }: { drive: Drive; theme: Theme }) {
  React.useEffect(() => {
    const path = new Track(drive.path);
    const walls = new WallIndex(drive.buildings);
    const parked = parkedCars(drive);
    let time = 5;
    const timer = setInterval(() => {
      const { playing, seek, steer } = useDrivingStore.getState();
      if (seek !== null) time = seek;
      else if (playing) time += 0.1;
      if (time > duration(drive) - 5) time = 5;
      const frame = frameAt(drive, path, time);
      const movers = frame.actors.map((box) => ({
        box,
        vx: box.speed * Math.cos(box.pose.heading),
        vy: box.speed * Math.sin(box.pose.heading),
      }));
      useDrivingStore.setState({
        seek: null,
        frame,
        impact: predictImpact(predictPath(frame.ego, frame.speed, steer), movers, walls),
        laneChange: {
          left: assessLaneChange(frame, drive, "left"),
          right: assessLaneChange(frame, drive, "right"),
        },
        spaces: findSpaces(frame.ego, [...frame.actors, ...parked], drive),
      });
    }, 100);
    return () => clearInterval(timer);
  }, [drive]);

  return (
    <p className="grid h-full place-items-center text-sm text-fg-muted">3D stage placeholder</p>
  );
}
