/** Types shared by the API client: the health payload and the two ways a call can fail. */

export interface HealthResponse {
  status: "ok" | "degraded";
  version: string;
  backends: string[];
  device: string;
  models_loaded: string[];
}

export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;

  constructor(message: string, status: number, detail: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

/** Backend could not be reached at all (DNS, connection refused, CORS, offline). */
export class NetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NetworkError";
  }
}
