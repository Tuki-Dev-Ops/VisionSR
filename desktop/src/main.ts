/**
 * VisionSR desktop shell.
 *
 * Electron's job here is narrow and it should stay that way: start the Python engine,
 * serve the same web frontend the browser build uses, and — above all — make sure the
 * engine dies when the app does.
 *
 * There is deliberately no second implementation of anything. The desktop app and the
 * web app run identical UI code against an identical HTTP API; the only difference is
 * that here the API happens to be a child process.
 */

import path from "node:path";
import {
  BrowserWindow,
  Menu,
  app,
  dialog,
  shell,
  type MenuItemConstructorOptions,
} from "electron";

import { startSidecar, type Sidecar } from "./sidecar";
import { serveStatic, type StaticServer } from "./static-server";

/** …/desktop/dist/main.js -> the repo root. */
const REPO_ROOT = app.isPackaged
  ? process.resourcesPath
  : path.resolve(__dirname, "..", "..");

const FRONTEND_EXPORT = app.isPackaged
  ? path.join(process.resourcesPath, "frontend")
  : path.join(REPO_ROOT, "frontend", "out");

let window: BrowserWindow | null = null;
let sidecar: Sidecar | null = null;
let statics: StaticServer | null = null;

// A second instance would only spawn a second engine.
if (!app.requestSingleInstanceLock()) {
  app.quit();
}

app.on("second-instance", () => {
  if (window === null) return;
  if (window.isMinimized()) window.restore();
  window.focus();
});

async function createWindow(apiUrl: string, pageUrl: string): Promise<BrowserWindow> {
  const created = new BrowserWindow({
    width: 1500,
    height: 950,
    minWidth: 1000,
    minHeight: 700,
    backgroundColor: "#0a0a0b", // matches the app's dark canvas, so no white flash
    show: false, // revealed once the page has painted, not when it starts loading
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false, // the preload reads process.argv; it exposes nothing else
      additionalArguments: [`--api-url=${apiUrl}`],
    },
  });

  created.once("ready-to-show", () => created.show());

  // A link to an external site must not replace the app with a browser page.
  created.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: "deny" };
  });

  await created.loadURL(pageUrl);
  return created;
}

function buildMenu(): void {
  const template: MenuItemConstructorOptions[] = [
    {
      label: "File",
      submenu: [
        { role: "quit" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function shutdown(): Promise<void> {
  await sidecar?.stop();
  await statics?.stop();

  sidecar = null;
  statics = null;
}

app.on("window-all-closed", () => {
  // No macOS exception. Leaving a hidden engine running is not "staying
  // resident", it is a leak the user cannot see.
  app.quit();
});

app.on("before-quit", (event) => {
  if (sidecar === null && statics === null) return;

  event.preventDefault();
  void shutdown().finally(() => app.quit());
});

// Last resort. If the app is killed hard, at least try not to orphan the engine.
process.on("exit", () => {
  void sidecar?.stop();
});

void app.whenReady().then(async () => {
  try {
    // Serve the page first: it is fast and cannot fail in interesting ways, so if the
    // sidecar then dies we still have somewhere to show the error.
    statics = await serveStatic(FRONTEND_EXPORT);
    sidecar = await startSidecar(REPO_ROOT);

    buildMenu();

    window = await createWindow(sidecar.url, statics.url);
    window.on("closed", () => {
      window = null;
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    dialog.showErrorBox(
      "VisionSR could not start",
      `${message}\n\n` +
        `Backend: ${REPO_ROOT}\n` +
        `Frontend: ${FRONTEND_EXPORT}\n\n` +
        "In development, check that the virtualenv exists and that the frontend has " +
        "been exported (npm run build in frontend/).",
    );

    await shutdown();
    app.quit();
  }
});
