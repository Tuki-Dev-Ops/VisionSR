/**
 * Typed client for the VisionSR backend (API v1).
 *
 * Base URL comes from NEXT_PUBLIC_API_URL and defaults to http://127.0.0.1:8000.
 * Every function throws either `ApiError` (backend responded with a non-2xx)
 * or `NetworkError` (backend unreachable) so callers can always render
 * something meaningful instead of a silent failure.
 */

import { ApiError, NetworkError, type HealthResponse } from "./types";

/**
 * Where the backend lives.
 *
 * In the browser this is baked in at build time from NEXT_PUBLIC_API_URL. The desktop
 * shell cannot work that way: it starts the Python sidecar on whatever port happens to
 * be free, so the address is not known until the app is already running. Electron's
 * preload injects it on `window`, and that wins when present.
 *
 * Resolved once, at module load — the preload script runs before any bundle code, so
 * the value is always there by the time this executes.
 */
function resolveBaseUrl(): string {
  const injected =
    typeof window !== "undefined" ? window.visionsr?.apiUrl : undefined;

  const raw = injected ?? process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
  return raw.replace(/\/+$/, "");
}

export const API_BASE_URL = resolveBaseUrl();

const V1 = `${API_BASE_URL}/api/v1`;

/** Absolute URL for an API path, e.g. apiUrl("/driving/drives"). */
export function apiUrl(path: string): string {
  return `${V1}${path}`;
}

/* --------------------------------------------------------------- internals */

interface ErrorBody {
  detail?: unknown;
  message?: unknown;
  error?: unknown;
}

function extractDetail(body: unknown, fallback: string): string {
  if (typeof body === "string" && body.trim().length > 0) return body.trim();
  if (typeof body !== "object" || body === null) return fallback;

  const { detail, message, error } = body as ErrorBody;
  for (const candidate of [detail, message, error]) {
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      return candidate.trim();
    }
    // FastAPI validation errors: detail is a list of {loc, msg, type}
    if (Array.isArray(candidate)) {
      const msgs = candidate
        .map((item) =>
          typeof item === "object" && item !== null && "msg" in item
            ? String((item as { msg: unknown }).msg)
            : null,
        )
        .filter((m): m is string => m !== null);
      if (msgs.length > 0) return msgs.join("; ");
    }
  }
  return fallback;
}

async function readError(res: Response): Promise<never> {
  let body: unknown = null;
  try {
    const text = await res.text();
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      body = text;
    }
  } catch {
    body = null;
  }
  const detail = extractDetail(body, `${res.status} ${res.statusText}`);
  throw new ApiError(detail, res.status, detail);
}

/** fetch() that converts connection failures into a typed NetworkError. */
async function request(url: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new NetworkError(
      `Cannot reach the VisionSR backend at ${API_BASE_URL}. Is it running?`,
    );
  }
  if (!res.ok) await readError(res);
  return res;
}

export async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await request(url, init);
  return (await res.json()) as T;
}

/* ----------------------------------------------------------------- queries */

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return requestJson<HealthResponse>(apiUrl("/health"), {
    signal,
    cache: "no-store",
  });
}
