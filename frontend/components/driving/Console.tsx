"use client";

import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import {
  FEATURES,
  toggleFeature,
  useDrivingStore,
  WEATHER_MODES,
  type Feature,
  type WeatherMode,
} from "@/store/drivingStore";

type Group = "Sensors" | "Driving" | "Scene" | "Effects";

/** Keyed by feature, so one added to the store without a switch here does not compile. */
const SWITCHES: Record<Feature, { group: Group; label: string; title?: string }> = {
  lidar: { group: "Sensors", label: "LiDAR", title: "Simulated" },
  radar: { group: "Sensors", label: "Radar", title: "Simulated" },
  cameras: { group: "Sensors", label: "Cameras" },
  frontVision: { group: "Sensors", label: "Front perception", title: "Road paint contours and projected 3D tracks" },
  ultrasonic: { group: "Sensors", label: "Ultrasonic", title: "Simulated" },
  path: { group: "Driving", label: "Planned path" },
  steering: { group: "Driving", label: "Steering path", title: "Where the wheel would take the car" },
  collision: { group: "Driving", label: "Predicted impact" },
  braking: { group: "Driving", label: "Stopping distance" },
  risk: { group: "Driving", label: "Risk colours" },
  boxes: { group: "Driving", label: "Object boxes" },
  parking: { group: "Driving", label: "Parking spaces" },
  lanes: { group: "Driving", label: "Lane changes" },
  signals: { group: "Scene", label: "Traffic signals", title: "Phases inferred from the car's own stops" },
  traffic: { group: "Scene", label: "Other traffic" },
  people: { group: "Scene", label: "Pedestrians" },
  buildings: { group: "Scene", label: "Buildings" },
  street: { group: "Scene", label: "Trees and street" },
  satellite: { group: "Scene", label: "Satellite-estimated buildings" },
  lights: { group: "Effects", label: "Headlights" },
  reflections: { group: "Effects", label: "Reflections" },
  occlusion: { group: "Effects", label: "Ambient occlusion" },
  motionBlur: { group: "Effects", label: "Motion blur" },
};

const WEATHER: Record<WeatherMode, { label: string; title: string }> = {
  live: { label: "Live", title: "Follows the weather service" },
  clear: { label: "Clear", title: "Dry road" },
  rain: { label: "Rain", title: "Wet road" },
  snow: { label: "Snow", title: "Winter, with tyre tracks" },
};

function FeatureSwitch({ name }: { name: Feature }) {
  const on = useDrivingStore((s) => s.features[name]);
  const { label, title } = SWITCHES[name];
  return <Switch label={label} title={title} checked={on} onToggle={() => toggleFeature(name)} />;
}

function Switches({ group }: { group: Group }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-0.5 text-xs font-semibold">{group}</legend>
      {FEATURES.filter((name) => SWITCHES[name].group === group).map((name) => (
        <FeatureSwitch key={name} name={name} />
      ))}
    </fieldset>
  );
}

function Weather() {
  const weather = useDrivingStore((s) => s.weather);
  return (
    <div className="space-y-1">
      <p className="text-xs font-semibold">Weather</p>
      <Segmented
        ariaLabel="Weather"
        value={weather}
        options={WEATHER_MODES.map((value) => ({ value, ...WEATHER[value] }))}
        onChange={(next) => useDrivingStore.setState({ weather: next })}
      />
    </div>
  );
}

export function Console() {
  return (
    <section
      aria-label="Console"
      className="grid grid-cols-2 gap-x-6 gap-y-3 px-4 py-2.5 sm:grid-cols-3 lg:max-xl:grid-cols-2"
    >
      <div className="space-y-2">
        <Switches group="Sensors" />
        <Switches group="Effects" />
      </div>
      <Switches group="Driving" />
      <div className="space-y-2">
        <Switches group="Scene" />
        <Weather />
      </div>
    </section>
  );
}
