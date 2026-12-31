/**
 * What the Electron preload exposes on `window` that this bundle uses. Optional: the
 * same bundle runs in a plain browser, where it does not exist.
 */
declare global {
  interface Window {
    visionsr?: {
      /** Base URL of the Python sidecar. The port is chosen at launch, so it is not static. */
      readonly apiUrl: string;
    };
  }
}

export {};
