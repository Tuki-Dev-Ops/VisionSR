"use client";

import { CircleAlert, LocateFixed, Pause, Play } from "lucide-react";
import dynamic from "next/dynamic";
import * as React from "react";
import { impactText } from "@/components/driving/Status";
import { Steering } from "@/components/driving/Steering";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Slider } from "@/components/ui/slider";
import { useDrive, useDrives, useSlam } from "@/hooks/useDriving";
import type { Theme } from "@/hooks/useTheme";
import { replayRange, sections, type Section } from "@/lib/driving/replay";
import { duration, type Drive, type SignalState } from "@/lib/driving/world";
import { cn } from "@/lib/utils";
import { selectDrive, selectMode, useDrivingStore, type ViewMode } from "@/store/drivingStore";

/* Three.js is most of the bundle; the panels should not wait for it. */
const DrivingStage = dynamic(() => import("@/components/driving/DrivingStage"), { ssr: false });

const MODES: { value: ViewMode; label: string; title: string }[] = [
  { value: "chase", label: "Chase", title: "Behind the car" },
  { value: "dash", label: "Dash", title: "3D view from the front camera" },
  { value: "top", label: "Top", title: "Straight down" },
  { value: "slam", label: "SLAM", title: "The 3D map the car builds as it goes" },
  { value: "map", label: "Map", title: "The whole route" },
];

const SIGNAL_COLOR: Record<SignalState, string> = {
  red: "bg-danger",
  yellow: "bg-warn",
  green: "bg-success",
};

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

function Signal() {
  const state = useDrivingStore((s) => (s.features.signals ? s.frame?.signal?.state : undefined));
  const metres = useDrivingStore((s) => Math.round(s.frame?.signal?.distance ?? 0));
  if (!state) return null;
  return (
    <p
      className="flex items-center gap-1.5 text-xs text-fg-muted"
      title="Inferred from when the recorded car stopped, not read from the signal"
    >
      <span className={cn("size-2.5 rounded-full", SIGNAL_COLOR[state])} />
      <span className="text-fg capitalize">{state}</span>
      <span className="tabular">in {metres} m, inferred</span>
    </p>
  );
}

function Speed({ road, limit }: { road: string; limit: number }) {
  const kmh = useDrivingStore((s) => Math.round(Math.abs(s.frame?.speed ?? 0) * 3.6));
  const over = kmh > limit;
  return (
    <div className="hud absolute top-0 left-0 rounded-br-xl py-3 pr-4 pl-4">
      <div className="flex items-center gap-3">
        <p className={cn("w-[2ch] text-right text-[52px] leading-none font-semibold tracking-tighter tabular", kmh > 99 && "w-[3ch]", over && "text-danger")}>
          <span data-testid="speed">{kmh}</span>
        </p>
        <p className="text-xs text-fg-muted">
          km/h
          {over && <span className="block font-medium text-danger">Over limit</span>}
        </p>
        <span
          role="img"
          aria-label={`Speed limit ${limit} kilometres per hour`}
          className="tabular grid size-9 place-items-center rounded-full border-[3px] border-[#d2333a] bg-white text-[13px] font-bold text-black"
        >
          {limit}
        </span>
      </div>
      <p lang="ko" className="mt-2 text-sm font-medium">
        {road}
      </p>
      <Signal />
    </div>
  );
}

function ViewPicker() {
  const mode = useDrivingStore((s) => s.mode);
  const driveId = useDrivingStore((s) => s.driveId);
  const following = useDrivingStore((s) => s.following);
  const slam = useSlam(driveId, mode === "slam");
  const error = useDrivingStore((s) => s.slamError?.toFixed(1));

  return (
    <div className="hud absolute top-0 right-0 flex flex-col items-end gap-1.5 rounded-bl-xl p-2 max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:right-auto max-sm:rounded-none max-sm:rounded-tr-xl">
      <Segmented
        ariaLabel="View"
        value={mode}
        options={MODES}
        onChange={selectMode}
        className="w-72 max-sm:w-64"
      />
      {mode === "slam" && (
        <p className="tabular px-1 text-[11px] text-fg-muted">
          {slam.isError && "The SLAM map could not be built"}
          {slam.isPending && "Building the SLAM map"}
          {slam.isSuccess && error && `Position error ${error} m, simulated LiDAR`}
        </p>
      )}
      {!following && (
        <Button variant="primary" onClick={() => useDrivingStore.setState({ following: true })}>
          <LocateFixed />
          Follow car
        </Button>
      )}
    </div>
  );
}

function ImpactWarning() {
  const hit = useDrivingStore((s) => s.features.collision && s.impact !== null);
  const kind = useDrivingStore((s) => (s.features.collision ? s.impact?.target.kind : undefined));
  const text = useDrivingStore(impactText);
  return (
    <>
      {hit && (
        <p
          aria-hidden
          className="hud tabular absolute top-0 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-b-xl px-4 py-2 text-sm font-semibold whitespace-nowrap text-danger max-lg:top-32"
        >
          <CircleAlert className="size-4" />
          {text}
        </p>
      )}
      {/* Announced once per obstacle, not once per tenth of a second. */}
      <p role="status" className="sr-only">
        {kind && `Impact predicted: ${kind}`}
      </p>
    </>
  );
}

function Playback({ drive }: { drive: Drive }) {
  const playing = useDrivingStore((s) => s.playing);
  const section = useDrivingStore((s) => s.section);
  const { start, end } = replayRange(duration(drive), section, !!drive.footage);
  const position = useDrivingStore((s) => s.seek ?? s.frame?.time ?? start);
  const time = position - start;
  const length = end - start;
  return (
    <div className="flex min-w-0 flex-1 basis-64 items-center gap-3">
      <Button
        variant="ghost"
        size="icon"
        aria-label={playing ? "Pause" : "Play"}
        onClick={() => useDrivingStore.setState({ playing: !playing })}
      >
        {playing ? <Pause /> : <Play />}
      </Button>
      <Slider
        aria-label="Position in the drive"
        min={0}
        max={length}
        step={0.1}
        value={[time]}
        onValueChange={([seek]) => useDrivingStore.setState({ seek: start + seek })}
      />
      <span className="tabular shrink-0 text-xs text-fg-muted">
        {clock(time)} / {clock(length)}
      </span>
    </div>
  );
}

const routeNames: Record<string, string> = {
  busan: "부산 중앙대로 · 모의",
  daegu: "대구 달구벌대로 · 모의",
  "teheran-ro": "서울 테헤란로",
  "sapyeong-daero": "서울 사평대로",
  "wonju-bugwon-ro": "원주 북원로 · 영상",
};

function DrivePicker() {
  const driveId = useDrivingStore((s) => s.driveId);
  const section = useDrivingStore((s) => s.section);
  const { data: drives } = useDrives();
  if (!drives) return null;
  const choices = drives.flatMap(({ id, title }) =>
    (Object.keys(sections) as Section[]).map((part) => ({
      id,
      part,
      value: `${id}:${part}`,
      label: `${routeNames[id] ?? title} · ${sections[part]}`,
    })),
  );
  return (
    <select
      aria-label="Drive"
      value={`${driveId}:${section}`}
      onChange={(event) => {
        const choice = choices.find(({ value }) => value === event.target.value);
        if (choice) selectDrive(choice.id, choice.part);
      }}
      className="h-9 w-72 max-w-full rounded-md border border-border bg-panel-raised px-2 text-sm text-fg max-sm:w-full"
    >
      {drives.map(({ id, title }) => (
        <optgroup key={id} label={title}>
          {choices.filter(choice => choice.id === id).map(({ value, label }) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

export function MainView({ theme }: { theme: Theme }) {
  const driveId = useDrivingStore((s) => s.driveId);
  const drives = useDrives();
  const { data: drive, error, refetch } = useDrive(driveId);

  React.useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      useDrivingStore.setState({ playing: false });
    }
  }, []);

  const retry = () => {
    void refetch();
    if (drives.isError) void drives.refetch();
  };

  return (
    <section aria-label="Main view" className="flex min-h-0 flex-[3] flex-col max-lg:flex-none">
      <div className="relative min-h-0 flex-1 overflow-hidden bg-canvas max-lg:h-[62svh] max-lg:min-h-[26rem] max-lg:flex-none">
        {drive ? (
          <>
            <DrivingStage drive={drive} theme={theme} />
            <Speed road={drive.road} limit={drive.speed_limit_kmh} />
            <ImpactWarning />
            <ViewPicker />
            <Steering />
          </>
        ) : (
          <div className="grid h-full place-content-center justify-items-center gap-3 p-6 text-center text-sm text-fg-muted">
            {error ? (
              <>
                <p className="max-w-[50ch]">The drive could not be loaded. {error.message}</p>
                <Button onClick={retry}>Try again</Button>
              </>
            ) : (
              <p>Loading the drive</p>
            )}
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-border bg-panel py-1.5 pr-2 pl-2">
        {drive && <Playback drive={drive} />}
        <DrivePicker />
      </div>
    </section>
  );
}
