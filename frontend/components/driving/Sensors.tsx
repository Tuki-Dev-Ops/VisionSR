"use client";

import * as React from "react";
import { LiveView } from "@/components/driving/LiveView";
import { RecordedVideo } from "@/components/driving/RecordedVideo";
import { useDrive } from "@/hooks/useDriving";
import type { ViewId } from "@/lib/driving/views";
import { cn } from "@/lib/utils";
import { useDrivingStore } from "@/store/drivingStore";

function Tile({
  name,
  origin,
  off = false,
  className,
  children,
}: {
  name: string;
  /** Where the picture comes from, in one word. */
  origin?: string;
  off?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <figure className={cn("relative overflow-hidden bg-canvas", className)}>
      {off ? (
        <p className="absolute inset-0 grid place-items-center text-xs text-fg-muted">Off</p>
      ) : (
        children
      )}
      <figcaption className="hud absolute top-0 left-0 rounded-br-md px-2 py-0.5 text-[11px] text-fg-muted">
        <span className="font-medium text-fg">{name}</span> {!off && origin}
      </figcaption>
    </figure>
  );
}

function SimulatedCamera({ id, name, className }: { id: ViewId; name: string; className: string }) {
  const on = useDrivingStore((s) => s.features.cameras);
  return (
    <Tile name={name} origin="simulated" off={!on} className={className}>
      <LiveView id={id} label={`${name} camera, simulated`} />
    </Tile>
  );
}

function FrontCamera({ className }: { className: string }) {
  const driveId = useDrivingStore((s) => s.driveId);
  // Once the user drives, the car is no longer where the video was taken.
  const replaying = useDrivingStore((s) => s.control === "replay");
  const on = useDrivingStore((s) => s.features.cameras);
  const { data: drive } = useDrive(driveId);
  const [broken, setBroken] = React.useState<string | null>(null);

  const video = drive?.footage?.video;
  if (!video || !drive?.footage || !replaying || video === broken) {
    return <SimulatedCamera id="front" name="Front" className={className} />;
  }
  return (
    <Tile name="Front" origin="recorded" off={!on} className={className}>
      <RecordedVideo key={video} src={video} hz={drive.footage.hz} onError={setBroken} />
    </Tile>
  );
}

function Lidar({ className }: { className: string }) {
  const on = useDrivingStore((s) => s.features.lidar);
  return (
    <Tile name="LiDAR" origin="simulated" off={!on} className={className}>
      <LiveView id="lidar" label="LiDAR returns around the car, simulated" />
    </Tile>
  );
}

/** What the car senses: ahead and the point cloud large, the other three cameras below. */
export function Sensors() {
  return (
    <section aria-label="Cameras and LiDAR" className="grid shrink-0 grid-cols-6 gap-px bg-border">
      <FrontCamera className="col-span-3 aspect-video" />
      <Lidar className="col-span-3 aspect-video" />
      <SimulatedCamera id="left" name="Left" className="col-span-2 aspect-video" />
      <SimulatedCamera id="rear" name="Rear" className="col-span-2 aspect-video" />
      <SimulatedCamera id="right" name="Right" className="col-span-2 aspect-video" />
    </section>
  );
}

/** Map data and recordings are used under licences that ask for this line. */
function Credits() {
  const driveId = useDrivingStore((s) => s.driveId);
  const { data: drive } = useDrive(driveId);
  const link = "underline underline-offset-2 hover:text-fg";
  return (
    <p className="hud absolute right-0 bottom-0 rounded-tl-md px-2 py-0.5 text-[11px] text-fg-muted">
      Map ©{" "}
      <a className={link} href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
        OpenStreetMap contributors
      </a>
      {drive?.satellite ? <span title={drive.satellite.credit}> · Copernicus Sentinel-2 {drive.satellite.date} (가공)</span>
        : drive?.imagery?.length ? " · 국토교통부 브이월드" : null}
      {!!drive?.trees?.length && !drive.footage && (
        <a className={link} href="https://data.seoul.go.kr/dataList/OA-23040/S/1/datasetView.do" target="_blank" rel="noreferrer">
          {" · 서울시 가로수"}
        </a>
      )}
      {drive && (
        <>
          {", "}
          <a className={link} href={drive.source} target="_blank" rel="noreferrer">
            {drive.footage ? "video from Wikimedia Commons" : drive.raw.length ? "GPS trace" : "Simulated route"}
          </a>
        </>
      )}
    </p>
  );
}

export function AerialView() {
  return (
    <Tile name="From above" className="min-h-0 flex-[2] max-lg:aspect-video max-lg:flex-none">
      <LiveView id="aerial" label="The car seen from the air" />
      <Credits />
    </Tile>
  );
}
