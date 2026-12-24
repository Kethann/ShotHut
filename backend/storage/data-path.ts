import path from "node:path";

/**
 * A path under the app's working folder, for runtime data (local database, local media, face models).
 * Built from arguments on purpose: Next's build tracing follows constant paths like
 * path.join(process.cwd(), ".local-data") and would copy those folders into standalone builds.
 */
export function dataPath(...parts: string[]): string {
  return path.join(process.cwd(), ...parts);
}
