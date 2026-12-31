/**
 * The bridge: the one thing the page cannot know, which is the port the sidecar got.
 * The web build runs the same bundle without it.
 */

import { contextBridge } from "electron";

const flag = "--api-url=";
const apiUrl = process.argv.find((arg) => arg.startsWith(flag))?.slice(flag.length) ?? "";

contextBridge.exposeInMainWorld("visionsr", { apiUrl });
