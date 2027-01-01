import { apiUrl, requestJson } from "@/lib/api";
import type { Drive } from "@/lib/driving/world";

export interface DriveSummary {
  id: string;
  title: string;
}

export type PrecipitationType = "none" | "rain" | "sleet" | "snow";

export interface WeatherValues {
  temperature_c: number;
  precipitation_mm: number;
  precipitation_type: PrecipitationType | null;
  wind_mps: number | null;
  wind_from_deg: number | null;
  humidity: number | null;
}

export interface SignalState {
  /** SAE J2735 name, such as "stop-And-Remain". */
  state: string;
  remaining_s: number | null;
}

/** Each feed is null when its source did not answer or has no key. */
export interface LiveFeeds {
  traffic_speed_kmh: number | null;
  incidents: { text: string; distance_km: number }[] | null;
  weather:
    | (WeatherValues & {
        visibility_m: number | null;
        source: "KMA" | "Open-Meteo";
        forecast: (WeatherValues & { time: string })[] | null;
      })
    | null;
  parking:
    | { name: string; address: string; capacity: number; free: number; updated_at: string }[]
    | null;
  air_quality: {
    station: string;
    pm10: number;
    pm2_5: number;
    grade: string | null;
    measured_at: string;
  } | null;
  signals:
    | {
        id: string;
        name: string;
        distance_m: number;
        updated_at: string;
        /** By approach ("north", ...), then movement ("straight", "left", "pedestrian", ...). */
        approaches: Record<string, Record<string, SignalState>>;
      }[]
    | null;
  /** x and y in the drive's local metres. */
  buses: { route: string; plate: string; x: number; y: number }[] | null;
  its_traffic: { speed_kmh: number; links: number } | null;
  road_events: { type: string; text: string; distance_km: number }[] | null;
  cctv: { name: string; url: string; distance_km: number }[] | null;
  sample_key: boolean;
}

export interface LiveService {
  id: string;
  name: string;
  purpose: string;
  env: string | null;
  signup_url: string;
  quota: string;
  status: "connected" | "sample" | "needs_key";
}

interface SlamPayload {
  times: number[];
  /** x, y and yaw of every keyframe. */
  estimate: [number, number, number][];
  odometry: [number, number, number][];
  error_m: number[];
  rmse_m: number;
  odometry_rmse_m: number;
  /** Map points that exist once each keyframe has been processed. */
  point_counts: number[];
  points: string;
}

export interface SlamMap extends Omit<SlamPayload, "points"> {
  /** xyz triplets, in the order they were mapped. */
  points: Float32Array;
}

const drivePath = (id: string) => apiUrl(`/driving/drives/${encodeURIComponent(id)}`);

export function getDrives(signal?: AbortSignal): Promise<DriveSummary[]> {
  return requestJson(apiUrl("/driving/drives"), { signal });
}

export async function getDrive(id: string, signal?: AbortSignal): Promise<Drive> {
  const base = `/driving/satellite/${encodeURIComponent(id)}`;
  const [drive, satellite, survey] = await Promise.all([
    requestJson<Drive>(drivePath(id), { signal }),
    requestJson<Drive["satellite"]>(base + ".json", { signal }).catch(() => undefined),
    requestJson<Drive["survey"]>(`/driving/survey/${encodeURIComponent(id)}.json`, { signal }).catch(() => undefined),
  ]);
  drive.survey = survey;
  if (!satellite || drive.imagery?.length) return drive;
  return { ...drive, satellite, imagery: [{ x: 0, y: 0, bounds: satellite.bounds, url: base + ".webp" }] };
}

export function getFeeds(id: string, signal?: AbortSignal): Promise<LiveFeeds> {
  return requestJson(`${drivePath(id)}/feeds`, { signal });
}

export function getServices(signal?: AbortSignal): Promise<LiveService[]> {
  return requestJson(apiUrl("/driving/services"), { signal });
}

export async function getSlam(id: string, signal?: AbortSignal): Promise<SlamMap> {
  const payload = await requestJson<SlamPayload>(`${drivePath(id)}/slam`, { signal });
  const bytes = Uint8Array.from(atob(payload.points), (c) => c.charCodeAt(0));
  return { ...payload, points: new Float32Array(bytes.buffer) };
}

export async function analyzeFrame(drive: string, time: number, kind: "detect" | "reason") {
  const reply = await requestJson<{
    time: number;
    model: string;
    objects?: { label: string; confidence: number }[];
    assessment?: { summary: string };
  }>(apiUrl(`/driving/nvidia/${kind}`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ drive, time }),
  });
  const labels = reply.objects?.slice(0, 8).map(
    (item) => `${item.label} ${Math.round(item.confidence * 100)}%`,
  );
  return {
    time: reply.time,
    model: reply.model,
    text: reply.assessment?.summary ?? (labels?.join(", ") || "No objects detected"),
  };
}
