import type { Section } from "@/lib/driving/replay";
import { create } from "zustand";
import type { TrackedObject } from "@/lib/driving/perception";
import type { Impact, LaneChange } from "@/lib/driving/planner";
import type { ParkingSpace } from "@/lib/driving/parking";
import type { Frame } from "@/lib/driving/world";

export type ViewMode = "chase" | "dash" | "top" | "slam" | "map";

/** Everything the console can switch. Each one changes what is drawn or computed. */
export const FEATURES = [
  "lidar",
  "radar",
  "cameras",
  "frontVision",
  "ultrasonic",
  "path",
  "steering",
  "collision",
  "braking",
  "risk",
  "boxes",
  "parking",
  "lanes",
  "signals",
  "traffic",
  "people",
  "buildings",
  "street",
  "lights",
  "reflections",
  "occlusion",
  "satellite",
  "motionBlur",
] as const;
export type Feature = (typeof FEATURES)[number];

/** "live" follows the weather service. */
export const WEATHER_MODES = ["live", "clear", "rain", "snow"] as const;
export type WeatherMode = (typeof WEATHER_MODES)[number];

interface DrivingState {
  driveId: string;
  section: Section;
  mode: ViewMode;
  playing: boolean;
  /** Camera locked to the car. Dragging the view releases it. */
  following: boolean;
  /** Playback position requested by the user, until the render loop takes it. */
  seek: number | null;
  features: Record<Feature, boolean>;
  weather: WeatherMode;

  /** The recording drives, or the user does. */
  control: "replay" | "manual";
  /** Steering wheel, -1 (full right) to 1 (full left). In replay it is a what-if. */
  steer: number;
  /** Manual only: -1 (full brake or reverse) to 1 (full throttle). */
  pedal: number;

  /* Published by the render loop about ten times a second, for the panels. */
  frame: Frame | null;
  /** What perception recognised in the simulated LiDAR returns. */
  objects: TrackedObject[];
  /** First thing the current steering would hit. */
  impact: Impact | null;
  contact: boolean;
  laneChange: { left: LaneChange; right: LaneChange } | null;
  spaces: ParkingSpace[];
  /** Position error of the SLAM estimate at the current keyframe. */
  slamError: number | null;
  fps: number;
}

const OFF_AT_START: readonly Feature[] = ["radar", "ultrasonic", "boxes"];

export const useDrivingStore = create<DrivingState>(() => ({
  driveId: "wonju-bugwon-ro",
  section: "full",
  mode: "chase",
  playing: true,
  following: true,
  seek: null,
  features: Object.fromEntries(
    FEATURES.map((name) => [name, !OFF_AT_START.includes(name)]),
  ) as Record<Feature, boolean>,
  weather: "live",
  control: "replay",
  steer: 0,
  pedal: 0,
  frame: null,
  objects: [],
  impact: null,
  contact: false,
  laneChange: null,
  spaces: [],
  slamError: null,
  fps: 0,
}));

export function selectDrive(driveId: string, section: Section = "full"): void {
  useDrivingStore.setState({
    driveId,
    section,
    seek: null,
    frame: null,
    objects: [],
    impact: null,
    contact: false,
    laneChange: null,
    spaces: [],
    slamError: null,
    following: true,
    control: "replay",
    steer: 0,
    pedal: 0,
  });
}

export function selectMode(mode: ViewMode): void {
  useDrivingStore.setState({ mode, following: true });
}

export function toggleFeature(name: Feature): void {
  useDrivingStore.setState(({ features }) => ({
    features: { ...features, [name]: !features[name] },
  }));
}
