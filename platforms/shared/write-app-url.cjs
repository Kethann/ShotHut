// Writes offline/app-url.js so the offline page's "Try again" returns to the live site.
// Usage: node platforms/shared/write-app-url.cjs [--release]
const fs = require("node:fs");
const path = require("node:path");
const config = require("./config.cjs");

const url = config.appUrl({ release: process.argv.includes("--release") });
fs.writeFileSync(path.join(__dirname, "offline", "app-url.js"), `window.SHOTHUT_APP_URL = ${JSON.stringify(url)};\n`);
console.log(`offline page returns to ${url}`);
module.exports = url;
