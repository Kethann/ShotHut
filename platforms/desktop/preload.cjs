// Runs before the site's scripts, sandboxed. Exposes only what the site needs to know it's in the desktop app
// (frontend/browser/native/platform.ts reads window.shothutDesktop). No Node or Electron APIs reach the page.
const { contextBridge } = require("electron");

const version = (process.argv.find((a) => a.startsWith("--shothut-version=")) || "").split("=")[1] || "";
contextBridge.exposeInMainWorld("shothutDesktop", Object.freeze({ platform: process.platform, version }));
