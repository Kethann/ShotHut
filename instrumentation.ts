/** Starts the background photo indexer (People, timeline, bursts) on Node.js servers that are allowed to run it. */
export async function register() {
  // NEXT_RUNTIME is inlined per bundle, so the Edge build drops this import (and the native ONNX module) entirely.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("@/backend/startup");
  }
}
