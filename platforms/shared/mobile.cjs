// Mobile helpers that work the same on Windows, macOS and Linux.
//   node platforms/shared/mobile.cjs sync [--release]            write the offline page's URL, then cap sync
//   node platforms/shared/mobile.cjs android <task> [--release]  sync, then run a Gradle task
//                                                                (assembleDebug, bundleRelease, assembleRelease)
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const config = require("./config.cjs");

const [cmd, task] = process.argv.slice(2);
const release = process.argv.includes("--release");
const root = path.join(__dirname, "..", "..");
const env = { ...process.env, SHOTHUT_RELEASE: release ? "1" : "" };
const url = config.appUrl({ release });
env.SHOTHUT_APP_URL = url; // Gradle reads it for the App Links host.

function run(bin, args, cwd = root) {
  const win = process.platform === "win32";
  // The Windows shell needs quotes around a path with spaces.
  const cmdBin = win && bin.includes(" ") ? `"${bin}"` : bin;
  const r = spawnSync(cmdBin, args, { cwd, env, stdio: "inherit", shell: win });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

require("./write-app-url.cjs");
if (cmd === "sync") {
  run("npx", ["cap", "sync", ...(task && !task.startsWith("--") ? [task] : [])]);
} else if (cmd === "android") {
  if (!task || task.startsWith("--")) throw new Error("Give a Gradle task, e.g. assembleDebug or bundleRelease");
  run("npx", ["cap", "sync", "android"]);
  // Full path: some Windows shells (NoDefaultCurrentDirectoryInExePath) don't run programs from the current folder.
  const androidDir = path.join(root, "platforms", "android");
  const gradlew = path.join(androidDir, process.platform === "win32" ? "gradlew.bat" : "gradlew");
  // Anything after "--" goes to Gradle, e.g. -- --max-workers=1 -Dorg.gradle.jvmargs=-Xmx768m on a low-memory PC.
  const dash = process.argv.indexOf("--");
  const extra = dash === -1 ? [] : process.argv.slice(dash + 1);
  run(gradlew, [task, ...extra], androidDir);
  console.log(`\nAndroid ${task} done for ${url}. Output: platforms/android/app/build/outputs/`);
} else {
  console.error("Usage: mobile.cjs sync [android|ios] [--release] | android <gradleTask> [--release]");
  process.exit(1);
}
