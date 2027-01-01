"use client";

import * as React from "react";
import { useMutation } from "@tanstack/react-query";
import { useDrive, useFeeds, useServices } from "@/hooks/useDriving";
import { analyzeFrame, type LiveFeeds } from "@/lib/driving/api";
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
      : precipitation_type && precipitation_type !== "none" ? precipitation_type : "dry";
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
            {drive.raw.length || drive.footage
              ? `Drive recorded ${new Date(drive.recorded_at).getFullYear()}`
              : "Simulated drive · OSM"}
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
      {drive?.footage?.video && <FrameAnalysis key={driveId} drive={driveId} />}
    </section>
  );
}

function FrameAnalysis({ drive }: { drive: string }) {
  const services = useServices();
  const ready = useDrivingStore((s) => s.frame !== null);
  const analysis = useMutation({
    mutationFn: ({ kind, time }: { kind: "detect" | "reason"; time: number }) =>
      analyzeFrame(drive, time, kind),
    retry: false,
  });
  if (services.isPending) return null;
  const service = services.data?.find((entry) => entry.id === "nvidia");
  if (service?.status !== "connected") {
    return <p className="mt-2 text-fg-muted">
      {service?.env ? `NVIDIA requires ${service.env} on the server.` : "NVIDIA status unavailable"}
    </p>;
  }
  return (
    <div className="mt-2 space-y-1">
      <p>Send one recorded frame to NVIDIA. Faces may be visible.</p>
      {(["detect", "reason"] as const).map((kind) => (
        <button
          key={kind}
          type="button"
          className="mr-2 rounded border border-border px-2 py-1 disabled:opacity-50"
          disabled={!ready || analysis.isPending}
          onClick={() => {
            const frame = useDrivingStore.getState().frame;
            if (frame) analysis.mutate({ kind, time: frame.time });
          }}
        >
          {kind === "detect" ? "Detect objects" : "Describe scene"}
        </button>
      ))}
      <p role="status" className="break-words">
        {analysis.isPending && "Analyzing recorded frame…"}
        {analysis.error?.message}
        {analysis.data && `${analysis.data.time.toFixed(2)} s · ${analysis.data.model} · ${analysis.data.text}`}
      </p>
    </div>
  );
}
