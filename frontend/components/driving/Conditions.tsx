"use client";

import * as React from "react";
import { useDrive, useFeeds } from "@/hooks/useDriving";
import type { LiveFeeds } from "@/lib/driving/api";
import { useDrivingStore } from "@/store/drivingStore";

const UNAVAILABLE = "Not available";

function Row({ label, title, children }: { label: string; title?: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-fg-muted">{label}</dt>
      <dd className="tabular truncate" title={title}>
        {children}
      </dd>
    </>
  );
}

function weatherText({ temperature_c, precipitation_mm, precipitation_type, source }: NonNullable<LiveFeeds["weather"]>) {
  const falling =
    precipitation_mm > 0
      ? `${precipitation_type && precipitation_type !== "none" ? precipitation_type : "precipitation"} ${precipitation_mm} mm`
      : "dry";
  return `${temperature_c.toFixed(0)}°C, ${falling}, from ${source}`;
}

/** What is happening on that road right now, as opposed to when it was recorded. */
export function Conditions() {
  const driveId = useDrivingStore((s) => s.driveId);
  const { data: drive } = useDrive(driveId);
  const { data: feeds, isPending } = useFeeds(driveId);
  const missing = isPending ? "Loading" : UNAVAILABLE;

  const speed = feeds?.traffic_speed_kmh ?? feeds?.its_traffic?.speed_kmh;
  const events =
    feeds?.incidents || feeds?.road_events
      ? [...(feeds.incidents ?? []), ...(feeds.road_events ?? [])].sort(
          (a, b) => a.distance_km - b.distance_km,
        )
      : null;
  const air = feeds?.air_quality;
  const lots = feeds?.parking;
  const total = (of: "free" | "capacity") =>
    lots?.reduce((sum, lot) => sum + lot[of], 0).toLocaleString("en");

  return (
    <section aria-label="Live conditions" className="shrink-0 px-4 py-2.5 text-xs">
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <h2 className="font-semibold">On this road now</h2>
        {drive && (
          <p className="text-[11px] text-fg-muted">
            Drive recorded {new Date(drive.recorded_at).getFullYear()}
          </p>
        )}
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
        <Row label="Weather">{feeds?.weather ? weatherText(feeds.weather) : missing}</Row>
        <Row label="Traffic">{speed != null ? `Moving at ${speed.toFixed(0)} km/h` : missing}</Row>
        <Row label="Incident" title={events?.[0]?.text}>
          {events?.[0] ? (
            <>
              {events[0].distance_km.toFixed(1)} km away, <span lang="ko">{events[0].text}</span>
            </>
          ) : events ? (
            "None reported"
          ) : (
            missing
          )}
        </Row>
        <Row label="Air">
          {air ? (
            <>
              PM2.5 {air.pm2_5}, PM10 {air.pm10} µg/m³, <span lang="ko">{air.station}</span>
            </>
          ) : (
            missing
          )}
        </Row>
        <Row label="Parking" title="City car parks of this district that report a live count">
          {lots?.length
            ? `${total("free")} of ${total("capacity")} free in ${lots.length} city car parks`
            : lots
              ? "No live count in this district"
              : missing}
        </Row>
      </dl>
    </section>
  );
}
