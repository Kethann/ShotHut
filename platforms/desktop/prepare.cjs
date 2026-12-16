// Writes app.json (the site URL and name the app opens) and copies the shared offline page.
//   node prepare.cjs            development (SHOTHUT_APP_URL or http://localhost:3123)
//   node prepare.cjs --release  store builds: requires an https SHOTHUT_APP_URL (or appUrl in app.config.json)
const fs = require("node:fs");
const path = require("node:path");
const shared = require("../shared/config.cjs");

const release = process.argv.includes("--release");
const url = shared.appUrl({ release });
fs.writeFileSync(
  path.join(__dirname, "app.json"),
  JSON.stringify({ url, name: shared.name, scheme: shared.urlScheme, background: shared.colors.background }, null, 2) + "\n",
);
const offline = path.join(__dirname, "offline");
fs.mkdirSync(offline, { recursive: true });
fs.copyFileSync(path.join(__dirname, "../shared/offline/index.html"), path.join(offline, "index.html"));
fs.writeFileSync(path.join(offline, "app-url.js"), `window.SHOTHUT_APP_URL = ${JSON.stringify(url)};\n`);
console.log(`desktop app opens ${url}${release ? " (release)" : ""}`);
