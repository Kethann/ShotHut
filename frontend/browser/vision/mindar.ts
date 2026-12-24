/** Loads MindAR's image engine (Controller + Compiler) once, from a self-hostable URL. */
export interface MindController {
  addImageTargetsFromBuffer(buffer: ArrayBuffer): { dimensions: [number, number][] };
  getProjectionMatrix(): number[];
  dummyRun(input: HTMLVideoElement): void;
  processVideo(input: HTMLVideoElement): void;
  stopProcessVideo(): void;
  dispose?(): void;
}
export interface MindUpdate {
  type: "updateMatrix" | "processDone";
  targetIndex?: number;
  worldMatrix?: number[] | null;
}
export interface MindCompiler {
  compileImageTargets(images: HTMLImageElement[], progress: (p: number) => void): Promise<unknown>;
  exportData(): ArrayBuffer | Uint8Array;
}
export interface MindImageLib {
  Controller: new (opts: {
    inputWidth: number;
    inputHeight: number;
    maxTrack: number;
    filterMinCF?: number;
    filterBeta?: number;
    warmupTolerance?: number;
    missTolerance?: number;
    onUpdate: (d: MindUpdate) => void;
  }) => MindController;
  Compiler: new () => MindCompiler;
}

declare global {
  interface Window {
    MINDAR?: { IMAGE?: MindImageLib };
  }
}

const URL_ = process.env.NEXT_PUBLIC_MINDAR_URL || "https://cdn.jsdelivr.net/npm/mind-ar@1.2.5/dist/mindar-image.prod.js";
let loading: Promise<MindImageLib> | null = null;

export function loadMindAR(): Promise<MindImageLib> {
  if (typeof window !== "undefined" && window.MINDAR?.IMAGE) return Promise.resolve(window.MINDAR.IMAGE);
  if (!loading) {
    loading = new Promise<MindImageLib>((resolve, reject) => {
      const s = document.createElement("script");
      s.src = URL_;
      s.type = "module";
      s.crossOrigin = "anonymous";
      s.onerror = () => {
        loading = null;
        reject(new Error("Could not load the AR engine. Check your connection."));
      };
      document.head.appendChild(s);
      const started = Date.now();
      const poll = () => {
        if (window.MINDAR?.IMAGE) resolve(window.MINDAR.IMAGE);
        else if (Date.now() - started > 30_000) {
          loading = null;
          reject(new Error("AR engine took too long to load."));
        } else setTimeout(poll, 50);
      };
      poll();
    });
  }
  return loading;
}
