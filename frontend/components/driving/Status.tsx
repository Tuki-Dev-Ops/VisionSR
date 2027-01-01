"use client";

import { Check, CircleAlert, CircleCheck, TriangleAlert, X } from "lucide-react";
import * as React from "react";
import { useDrive } from "@/hooks/useDriving";
import type { RiskLevel } from "@/lib/driving/world";
import { cn } from "@/lib/utils";
import { useDrivingStore } from "@/store/drivingStore";

type State = ReturnType<typeof useDrivingStore.getState>;
type Side = "left" | "right";

/* Colour never carries the level alone: each has its own icon and words. */
const RISK = {
  clear: { label: "Clear ahead", icon: CircleCheck, className: "text-success" },
  caution: { label: "Too close to the car ahead", icon: TriangleAlert, className: "text-warn" },
  danger: { label: "Collision risk ahead", icon: CircleAlert, className: "text-danger" },
  impact: { label: "On a collision course", icon: CircleAlert, className: "text-danger" },
} as const satisfies Record<RiskLevel | "impact", unknown>;

function Risk() {
  const level = useDrivingStore((s) =>
    s.features.collision && s.impact ? "impact" : (s.frame?.ahead?.level ?? "clear"),
  );
  const { label, icon: Icon, className } = RISK[level];
  return (
    <p className={cn("flex items-center gap-2 text-base font-semibold tracking-tight", className)}>
      <Icon className="size-[18px]" />
      {label}
    </p>
  );
}

function Metric({ label, title, children }: { label: string; title?: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0" title={title}>
      <dt className="truncate text-[11px] text-fg-muted">{label}</dt>
      <dd className="tabular flex items-center gap-1 truncate text-sm font-medium [&_svg]:size-3.5 [&_svg]:shrink-0">
        {children}
      </dd>
    </div>
  );
}

/** Re-renders only when its own text changes, not on each of the ten updates a second. */
function Live({ select }: { select: (state: State) => string }) {
  return useDrivingStore(select);
}

function PredictedImpact() {
  const text = useDrivingStore(impactText);
  const hit = useDrivingStore((s) => s.features.collision && s.impact !== null);
  return hit ? (
    <span className="flex items-center gap-1 text-danger">
      <CircleAlert />
      {text}
    </span>
  ) : (
    text
  );
}

function LaneChange({ side }: { side: Side }) {
  const text = useDrivingStore((s) =>
    s.features.lanes ? (s.laneChange?.[side].reason ?? (s.laneChange ? "Safe" : "No data")) : "Off",
  );
  const safe = useDrivingStore((s) => (s.features.lanes ? s.laneChange?.[side].safe : undefined));
  return (
    <span className={cn("flex min-w-0 items-center gap-1", safe && "text-success", safe === false && "text-warn")}>
      {safe === true && <Check />}
      {safe === false && <X />}
      <span className="truncate">{text}</span>
    </span>
  );
}

/** "Car in 1.8 s", also used by the warning over the main view. */
export function impactText({ features, impact }: State): string {
  if (!features.collision) return "Off";
  if (!impact) return "None";
  const { kind } = impact.target;
  return `${kind[0].toUpperCase()}${kind.slice(1)} in ${impact.time.toFixed(1)} s`;
}

const gap = ({ frame }: State) => (frame?.ahead ? `${frame.ahead.gap.toFixed(1)} m` : "None");

const collisionTime = ({ frame }: State) => {
  const ttc = frame?.ahead?.ttc;
  return ttc != null && ttc < 30 ? `${ttc.toFixed(1)} s` : "Not closing";
};

const stopping = ({ frame }: State) => (frame ? `${frame.stopping.toFixed(1)} m` : "No data");

const freeSpaces = ({ features, spaces }: State) => {
  if (!features.parking) return "Off";
  const free = spaces.filter((space) => space.fits);
  if (free.length === 0) return "None near";
  const nearest = Math.min(...free.map((space) => space.distance));
  return `${free.length}, nearest ${nearest.toFixed(0)} m`;
};

const tracked = ({ features, objects }: State) => (features.lidar ? String(objects.length) : "Off");

export function Status() {
  const driveId = useDrivingStore((s) => s.driveId);
  const { data: drive } = useDrive(driveId);

  return (
    <section aria-label="Driving status" className="shrink-0 space-y-2 px-4 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <Risk />
        {drive && (
          <p className="text-[11px] text-fg-muted">
            {drive.footage ? "Traffic detected from the video" : "Traffic simulated"}
          </p>
        )}
      </div>
      {/* The middle row lies as the car does: left, ahead, right. */}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
        <Metric label="Car ahead">
          <Live select={gap} />
        </Metric>
        <Metric label="Time to collision" title="At the current speed of both cars">
          <Live select={collisionTime} />
        </Metric>
        <Metric label="Stopping distance" title="Half a second of reaction, then gentle braking">
          <Live select={stopping} />
        </Metric>
        <Metric label="Change to left lane">
          <LaneChange side="left" />
        </Metric>
        <Metric label="Predicted impact" title="Next four seconds along the replay route or with the current steering angle">
          <PredictedImpact />
        </Metric>
        <Metric label="Change to right lane">
          <LaneChange side="right" />
        </Metric>
        <Metric label="Free parking spaces" title="Large enough for this car. Kerbside parked cars are simulated">
          <Live select={freeSpaces} />
        </Metric>
        <Metric label="Tracked objects" title="Recognised in the simulated LiDAR returns">
          <Live select={tracked} />
        </Metric>
        <Metric label="Lane" title="GPS cannot resolve lanes: the lane is assumed, the count is from OpenStreetMap">
          {drive ? `${drive.lane_index + 1} of ${drive.lanes}, assumed` : "No data"}
        </Metric>
      </dl>
    </section>
  );
}
