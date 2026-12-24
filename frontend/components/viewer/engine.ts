"use client";
import * as THREE from "three";
import { Hysteresis, PoseGlide, StabilizedPoseTracker } from "@/frontend/browser/ar/stabilized-pose";
import { detectInAppBrowser } from "@/frontend/components/viewer/in-app-browser";
import { createCornerFrame, createParticles, createVideoMaterial, disposeObject, setCoverUv } from "@/frontend/components/viewer/shaders";
import { reportTelemetry } from "@/frontend/browser/telemetry";
import { cachedArrayBuffer, cachedJson, pruneCache } from "@/frontend/browser/viewer-cache";
import { rectify } from "@/frontend/browser/vision/image";
import { loadMindAR, type MindController, type MindImageLib, type MindUpdate } from "@/frontend/browser/vision/mindar";
import { prepareReference, RECT_SIDE, verifyExactPhoto, type Reference } from "@/frontend/browser/vision/verify";
import { loadVit, VIT_MODEL } from "@/frontend/browser/vision/vit";
import type { Pt } from "@/frontend/browser/vision/homography";
import type { SceneTarget, ViewerManifest, VitIndexFile } from "@/shared/types";

export type VerifyState = "checking" | "ok" | "retry";
export interface TargetView {
  index: number;
  /** badge anchor in container pixels */
  x: number;
  y: number;
  state: VerifyState;
  hasVideo: boolean;
}
export type PlayMode = "none" | "ar" | "pip";
export interface PlaybackState {
  index: number | null;
  mode: PlayMode;
  playing: boolean;
  muted: boolean;
  /** Pinned: the video stays docked on screen even when the page is in view (hands-free). */
  pinned: boolean;
}
export interface EngineCallbacks {
  onProgress: (fraction: number, label: string) => void;
  onTargets: (targets: TargetView[]) => void;
  onPlayback: (p: PlaybackState) => void;
  onTorch: (available: boolean, on: boolean) => void;
}

interface TargetRuntime {
  anchor: THREE.Group;
  frame: THREE.LineSegments;
  aspect: number; // h / w
  visible: boolean;
  lastSeen: number;
  state: VerifyState;
  verifiedAt: number;
  verifying: boolean;
  /** Smooths position / rotation / scale separately, then rebuilds a clean matrix. */
  pose: StabilizedPoseTracker;
  /** Newest smoothed pose from the tracker; the anchor glides toward it every frame. */
  goal: THREE.Matrix4;
  /** 60 fps glide + still-noise deadband between tracker updates. */
  glide: PoseGlide;
  /** Keeps a page "found" through brief glare or a shaky hand (450 ms below the bar before hiding). */
  lock: Hysteresis;
  /** MindAR reported the page lost; it hides once the hysteresis lets go. */
  missing: boolean;
}

const VERIFIED_STICKY_MS = 4000;

/**
 * Zero-login in-browser AR engine. Plain TS (no React state per frame).
 * Implements the 7 core viewer functions; the React layer only renders overlays.
 */
export class ArEngine {
  private manifest: ViewerManifest;
  private cb: EngineCallbacks;
  private container: HTMLDivElement;
  private camVideo: HTMLVideoElement;
  private player: HTMLVideoElement;

  private stream: MediaStream | null = null;
  private track: MediaStreamTrack | null = null;
  private torchOn = false;
  private controller: MindController | null = null;
  private mindBuffer: ArrayBuffer | null = null;
  private vitIndex: VitIndexFile | null = null;
  private vitReady = false;

  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera();
  private targets: TargetRuntime[] = [];
  private postMatrices: THREE.Matrix4[] = [];
  private references = new Map<number, Promise<Reference>>();

  // pooled playback objects (one for the whole album)
  private videoTexture: THREE.VideoTexture | null = null;
  private videoMaterial: THREE.ShaderMaterial | null = null;
  private videoMesh: THREE.Mesh | null = null;
  private particles: THREE.Points | null = null;
  private playing: PlaybackState = { index: null, mode: "none", playing: false, muted: false, pinned: false };
  private pinned = false;
  private rawPose = new THREE.Matrix4();

  private frameCanvas = document.createElement("canvas");
  private raf = 0;
  private lastEmit = 0;
  private emittedEmpty = true;
  /** Whether the last frame drew anything; an empty scene is drawn once (to clear) and then skipped. */
  private drewSomething = true;
  private disposed = false;
  private layout = { vw: 0, vh: 0, cw: 0, ch: 0 };
  private onResize = () => this.resize();
  private clock = new THREE.Clock();
  private lib: MindImageLib | null = null;
  private trackerGeneration = 0;
  private inputSize = { w: 0, h: 0 };
  private rotateTimer = 0;
  // The camera picture changes shape a moment after the phone turns; wait for it to settle before rebuilding.
  private onCameraResize = () => {
    window.clearTimeout(this.rotateTimer);
    this.rotateTimer = window.setTimeout(() => this.rebuildTrackerIfRotated(), 250);
  };

  constructor(manifest: ViewerManifest, container: HTMLDivElement, camVideo: HTMLVideoElement, player: HTMLVideoElement, cb: EngineCallbacks) {
    this.manifest = manifest;
    this.container = container;
    this.camVideo = camVideo;
    this.player = player;
    this.cb = cb;
  }

  private get sceneTargets(): SceneTarget[] {
    return this.manifest.project.scene.targets;
  }

  // ---------------------------------------------------------------------------
  // 1) Entry: zero login; detect in-app browsers that block the camera
  // ---------------------------------------------------------------------------
  static resolveEntryAndDeepLink(): { inAppBlocked: boolean; browserName: string | null } {
    const d = detectInAppBrowser();
    return { inAppBlocked: d.blocked, browserName: d.name };
  }

  // ---------------------------------------------------------------------------
  // 2) Preload only scene JSON (already in props), .mind bundle and ViT index → IndexedDB
  // ---------------------------------------------------------------------------
  async loadProjectManifestAndCache(): Promise<void> {
    const p = this.manifest.project;
    if (!p.mind_file_url) throw new Error("This album isn't ready yet.");
    this.cb.onProgress(0.05, "Preparing album…");
    const [mind, vit] = await Promise.all([
      cachedArrayBuffer(p.mind_file_url, (l, t) => t && this.cb.onProgress(0.05 + 0.55 * (l / t), "Downloading album…")),
      p.vit_embeddings_url ? cachedJson<VitIndexFile>(p.vit_embeddings_url).catch(() => null) : Promise.resolve(null),
      loadMindAR(),
    ]);
    this.mindBuffer = mind;
    this.vitIndex = vit;
    void pruneCache([p.mind_file_url, p.vit_embeddings_url ?? ""]);
    this.cb.onProgress(0.65, "Starting camera…");
  }

  // ---------------------------------------------------------------------------
  // 3) Camera at 1280x720 @ 30fps (no thermal throttling) + torch
  // ---------------------------------------------------------------------------
  async initLowCpuCameraStream(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) throw new CameraError("unsupported");
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 30 },
        },
      });
    } catch (e) {
      const name = e instanceof DOMException ? e.name : "";
      throw new CameraError(name === "NotAllowedError" || name === "SecurityError" ? "denied" : "unavailable");
    }
    this.camVideo.srcObject = this.stream;
    this.camVideo.muted = true;
    this.camVideo.playsInline = true;
    await new Promise<void>((resolve) => {
      if (this.camVideo.readyState >= 1) resolve();
      else this.camVideo.onloadedmetadata = () => resolve();
    });
    await this.camVideo.play().catch(() => undefined);
    this.track = this.stream.getVideoTracks()[0] ?? null;
    const caps = (this.track?.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean };
    this.cb.onTorch(!!caps.torch, false);
  }

  async setTorch(on: boolean): Promise<void> {
    if (!this.track) return;
    try {
      await this.track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
      this.torchOn = on;
      this.cb.onTorch(true, on);
    } catch {
      this.cb.onTorch(false, false);
    }
  }

  /** Unlock unmuted playback on iOS: must run inside the user's tap. */
  unlockAudio(): void {
    const first = this.sceneTargets.find((t) => t.video_url)?.video_url;
    if (!first) return;
    this.player.muted = false;
    this.player.src = first;
    this.player.preload = "metadata";
    void this.player.play().then(() => this.player.pause()).catch(() => undefined);
  }

  // ---------------------------------------------------------------------------
  // Start: MindAR controller (maxTrack 3) + Three.js scene
  // ---------------------------------------------------------------------------
  /**
   * Builds the tracker for the camera picture's current size. MindAR reads frames at a fixed input size, so when the
   * phone turns and the picture's width and height swap, it is rebuilt (see rebuildTrackerIfRotated).
   */
  private createController(lib: MindImageLib): [number, number][] {
    const generation = ++this.trackerGeneration;
    this.inputSize = { w: this.camVideo.videoWidth, h: this.camVideo.videoHeight };
    this.controller = new lib.Controller({
      inputWidth: this.inputSize.w,
      inputHeight: this.inputSize.h,
      maxTrack: 3,
      // MindAR's own filter smooths the 16 matrix numbers one by one (skews the rotation):
      // a huge cutoff turns it into a pass-through and StabilizedPoseTracker does the smoothing.
      filterMinCF: 1000,
      filterBeta: 0,
      warmupTolerance: 5,
      // Lost quickly here; the 450 ms hysteresis hold decides when the page really hides.
      missTolerance: 3,
      // Updates still in flight from a tracker that was replaced are ignored.
      onUpdate: (d) => {
        if (generation === this.trackerGeneration) this.onMindUpdate(d);
      },
    });
    // A copy each time: the tracker may hand the buffer to its worker, and a rebuild needs it again.
    return this.controller.addImageTargetsFromBuffer(this.mindBuffer!.slice(0)).dimensions;
  }

  /** The phone turned: the camera picture changed shape, so the tracker starts again at the new size. */
  private rebuildTrackerIfRotated(): void {
    if (this.disposed || !this.controller || !this.lib) return;
    const { videoWidth: w, videoHeight: h } = this.camVideo;
    if (!w || !h || (w === this.inputSize.w && h === this.inputSize.h)) return;
    try {
      this.controller.stopProcessVideo();
      this.controller.dispose?.();
    } catch {
      /* already stopped */
    }
    this.targets.forEach((t, i) => {
      if (!t.visible) return;
      t.visible = false;
      t.missing = false;
      t.anchor.visible = false;
      t.pose.reset();
      t.glide.reset();
      t.lock.reset();
      this.onTargetLost(i); // a playing video docks on screen and keeps playing while the page is found again
    });
    this.createController(this.lib);
    this.resize();
    this.controller?.processVideo(this.camVideo);
  }

  async start(): Promise<void> {
    const lib = await loadMindAR();
    this.lib = lib;
    const dimensions = this.createController(lib);
    this.camVideo.addEventListener("resize", this.onCameraResize);

    try {
      this.renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) > 4,
        powerPreference: "high-performance",
      });
    } catch (e) {
      reportTelemetry("webgl_init_failed", String(e), this.manifest.project.id);
      throw new Error("3D isn't available on this device. You can still watch all moments below.");
    }
    // Sharp on good phones; on budget phones (4 GB or less) a little lower, which keeps frames smooth and the phone cool.
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, memory > 4 ? 2 : 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    const canvas = this.renderer.domElement;
    canvas.style.position = "absolute";
    canvas.style.inset = "0";
    canvas.addEventListener("webglcontextlost", (ev) => {
      ev.preventDefault();
      reportTelemetry("webgl_context_lost", "context lost", this.manifest.project.id);
    });
    this.container.appendChild(canvas);

    this.postMatrices = dimensions.map(([w, h]) =>
      new THREE.Matrix4().compose(new THREE.Vector3(w / 2, w / 2 + (h - w) / 2, 0), new THREE.Quaternion(), new THREE.Vector3(w, w, w)),
    );
    this.targets = dimensions.map(([w, h]) => {
      const anchor = new THREE.Group();
      anchor.matrixAutoUpdate = false;
      anchor.visible = false;
      const aspect = h / w;
      const frame = createCornerFrame(aspect);
      anchor.add(frame);
      this.scene.add(anchor);
      return {
        anchor,
        frame,
        aspect,
        visible: false,
        lastSeen: 0,
        state: "checking" as VerifyState,
        verifiedAt: 0,
        verifying: false,
        pose: new StabilizedPoseTracker(),
        goal: new THREE.Matrix4(),
        glide: new PoseGlide(),
        lock: new Hysteresis(),
        missing: false,
      };
    });

    this.resize();
    window.addEventListener("resize", this.onResize);
    this.cb.onProgress(0.85, "Warming up AR…");
    this.controller?.dummyRun(this.camVideo);
    this.controller?.processVideo(this.camVideo);
    this.cb.onProgress(1, "Ready");

    // Load the ViT in the background; verification waits for it briefly when needed.
    if (this.vitIndex && this.vitIndex.model === VIT_MODEL) {
      loadVit()
        .then(() => (this.vitReady = true))
        .catch((e: unknown) => reportTelemetry("vit_load_failed", String(e), this.manifest.project.id));
    }
    this.loop();
  }

  private resize(): void {
    if (!this.renderer || !this.controller) return;
    const cw = this.container.clientWidth;
    const ch = this.container.clientHeight;
    const ratio = this.camVideo.videoWidth / this.camVideo.videoHeight;
    let vw: number, vh: number;
    if (ratio > cw / ch) {
      vh = ch;
      vw = vh * ratio;
    } else {
      vw = cw;
      vh = vw / ratio;
    }
    Object.assign(this.camVideo.style, {
      position: "absolute",
      top: `${-(vh - ch) / 2}px`,
      left: `${-(vw - cw) / 2}px`,
      width: `${vw}px`,
      height: `${vh}px`,
      objectFit: "fill",
    });
    const proj = this.controller.getProjectionMatrix();
    this.camera.fov = (2 * Math.atan((1 / proj[5]!) * (ch / vh)) * 180) / Math.PI;
    this.camera.near = proj[14]! / (proj[10]! - 1);
    this.camera.far = proj[14]! / (proj[10]! + 1);
    this.camera.aspect = cw / ch;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(cw, ch, false);
    this.renderer.domElement.style.width = `${cw}px`;
    this.renderer.domElement.style.height = `${ch}px`;
    this.layout = { vw, vh, cw, ch };
  }

  private onMindUpdate(d: MindUpdate): void {
    if (d.type !== "updateMatrix" || d.targetIndex === undefined || this.disposed) return;
    const t = this.targets[d.targetIndex];
    if (!t) return;
    const now = performance.now();
    if (d.worldMatrix) {
      this.rawPose.fromArray(d.worldMatrix).multiply(this.postMatrices[d.targetIndex]!);
      t.pose.update(this.rawPose, now, t.goal);
      t.lock.update(1, now);
      t.missing = false;
      const wasVisible = t.visible;
      if (!wasVisible) {
        t.glide.snap(t.goal, t.anchor.matrix); // just found: show it where it is, no glide in from elsewhere
        t.anchor.updateMatrixWorld(true);
      }
      t.visible = true;
      t.anchor.visible = true;
      t.lastSeen = now;
      if (!wasVisible) this.onTargetFound(d.targetIndex);
    } else if (t.visible) {
      // Don't hide yet: the anchor holds its last smoothed pose until the hold runs out (see loop).
      t.missing = true;
      t.lock.update(0, now);
    }
  }

  /** Hides pages that have stayed lost past the hysteresis hold. Runs every frame. */
  private settleLostTargets(now: number): void {
    this.targets.forEach((t, i) => {
      if (!t.visible || !t.missing || t.lock.update(0, now)) return;
      t.visible = false;
      t.missing = false;
      t.anchor.visible = false;
      t.pose.reset();
      t.glide.reset();
      this.onTargetLost(i);
    });
  }

  private onTargetFound(i: number): void {
    const t = this.targets[i]!;
    this.preloadVideo(i);
    if (t.state === "ok" && performance.now() - t.verifiedAt < VERIFIED_STICKY_MS) {
      if (this.playing.index === i && this.playing.mode === "pip" && !this.pinned) this.attachToAnchor(i, "ar");
      return;
    }
    t.state = "checking";
    void this.verifyExactPhotoWithViTAndHomography(i);
  }

  private onTargetLost(i: number): void {
    if (this.playing.index === i && this.playing.mode === "ar") this.handlePiPDockAndFallbackDrawer(i);
    if (this.particles && this.playing.index === i) {
      disposeObject(this.particles); // free GPU/RAM on budget phones
      this.particles = null;
    }
  }

  // ---------------------------------------------------------------------------
  // 4) Hybrid ViT + RANSAC homography verification (silent retries, never a wrong video)
  // ---------------------------------------------------------------------------
  async verifyExactPhotoWithViTAndHomography(i: number): Promise<void> {
    const t = this.targets[i];
    if (!t || t.verifying) return;
    t.verifying = true;
    try {
      // Wait up to 6s for the ViT on first use (geometry-only fallback afterwards).
      const wantVit = !!this.vitIndex && this.vitIndex.model === VIT_MODEL;
      if (wantVit && !this.vitReady) {
        const until = performance.now() + 6000;
        while (!this.vitReady && performance.now() < until && t.visible && !this.disposed) await sleep(150);
      }
      let attempt = 0;
      while (t.visible && !this.disposed && t.state !== "ok") {
        const rect = this.captureRectified(i);
        if (rect) {
          const result = await verifyExactPhoto({
            targetIndex: i,
            rectified: rect,
            getReference: (k) => this.reference(k),
            vitVectors: this.vitReady ? (this.vitIndex?.vectors ?? null) : null,
            useVit: this.vitReady,
            knownLookalikes: this.vitIndex?.lookalikes?.[i] ?? [],
          });
          if (result.pass) {
            t.state = "ok";
            t.verifiedAt = performance.now();
            navigator.vibrate?.(20);
            this.autoPlayIfSingle();
            break;
          }
        }
        attempt++;
        t.state = attempt >= 4 ? "retry" : "checking";
        await sleep(attempt < 6 ? 280 : 900);
      }
    } catch (e) {
      reportTelemetry("verify_error", String(e), this.manifest.project.id);
      t.state = "retry";
    } finally {
      t.verifying = false;
    }
  }

  private reference(k: number): Promise<Reference> {
    let r = this.references.get(k);
    if (!r) {
      const url = this.sceneTargets[k]?.crop_url;
      r = url ? prepareReference(url) : Promise.reject(new Error("missing reference"));
      r.catch(() => this.references.delete(k));
      this.references.set(k, r);
    }
    return r;
  }

  /** Grabs the current camera frame and rectifies the tracked photo to a front-facing crop. */
  private captureRectified(i: number): ImageData | null {
    const t = this.targets[i]!;
    const v = this.camVideo;
    if (v.readyState < 2) return null;
    const scale = Math.min(1, 720 / v.videoWidth);
    const fw = Math.round(v.videoWidth * scale);
    const fh = Math.round(v.videoHeight * scale);
    this.frameCanvas.width = fw;
    this.frameCanvas.height = fh;
    const ctx = this.frameCanvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(v, 0, 0, fw, fh);
    const frame = ctx.getImageData(0, 0, fw, fh);

    const a = t.aspect / 2;
    const local: Pt[] = [[-0.5, a], [0.5, a], [0.5, -a], [-0.5, -a]]; // TL, TR, BR, BL
    const { vw, vh, cw, ch } = this.layout;
    const corners: Pt[] = local.map(([x, y]) => {
      const p = new THREE.Vector3(x, y, 0).applyMatrix4(t.anchor.matrixWorld).project(this.camera);
      const sx = ((p.x + 1) / 2) * cw + (vw - cw) / 2;
      const sy = ((1 - p.y) / 2) * ch + (vh - ch) / 2;
      return [sx * (v.videoWidth / vw) * scale, sy * (v.videoHeight / vh) * scale];
    });
    // Same scale as the reference (longest side = RECT_SIDE): patch descriptors aren't scale-invariant.
    const outW = t.aspect >= 1 ? Math.max(32, Math.round(RECT_SIDE / t.aspect)) : RECT_SIDE;
    const outH = t.aspect >= 1 ? RECT_SIDE : Math.max(32, Math.round(RECT_SIDE * t.aspect));
    return rectify(frame, corners, outW, outH);
  }

  // ---------------------------------------------------------------------------
  // 5) Multi-photo spread selector: badges over every verified photo (maxTrack 3)
  // ---------------------------------------------------------------------------
  renderMultiPhotoSpreadSelector(): void {
    const now = performance.now();
    if (now - this.lastEmit < 66) return; // ~15 fps is plenty for overlays
    this.lastEmit = now;
    // Nothing in view, and the overlay already knows it: skip, so the page doesn't re-render 15 times a second
    // while the guest is still pointing the camera around.
    if (!this.targets.some((t) => t.visible)) {
      if (this.emittedEmpty) return;
      this.emittedEmpty = true;
      this.cb.onTargets([]);
      return;
    }
    this.emittedEmpty = false;
    const { cw, ch } = this.layout;
    const out: TargetView[] = [];
    this.targets.forEach((t, i) => {
      if (!t.visible) return;
      const ok = t.state === "ok";
      const mat = t.frame.material as THREE.LineBasicMaterial;
      mat.color.set(ok ? this.manifest.brand.primary_color : "#ffffff");
      mat.opacity = ok ? 1 : 0.55 + 0.35 * Math.sin(now / 220);
      const p = new THREE.Vector3(0, 0, 0).applyMatrix4(t.anchor.matrixWorld).project(this.camera);
      out.push({
        index: i,
        x: ((p.x + 1) / 2) * cw,
        y: ((1 - p.y) / 2) * ch,
        state: t.state,
        hasVideo: !!this.sceneTargets[i]?.video_url,
      });
    });
    this.cb.onTargets(out);
  }

  /**
   * A page was just found: start fetching its video while the photo is still being checked, so playback begins the
   * moment it is confirmed instead of waiting for the network then. Never interrupts a video that is playing.
   */
  private preloadVideo(i: number): void {
    const url = this.sceneTargets[i]?.video_url;
    if (!url || this.playing.playing || this.player.currentSrc.endsWith(url)) return;
    this.player.preload = "auto";
    this.player.src = url;
    this.player.load();
  }

  private autoPlayIfSingle(): void {
    if (this.playing.playing && (this.playing.mode === "ar" || this.pinned)) return;
    const ready = this.targets
      .map((t, i) => ({ t, i }))
      .filter(({ t, i }) => t.visible && t.state === "ok" && this.sceneTargets[i]?.video_url);
    if (ready.length === 1) this.poolAndStreamVideoTexture(ready[0]!.i);
  }

  // ---------------------------------------------------------------------------
  // 6) One <video> + one VideoTexture for the whole album; swap src on selection
  // ---------------------------------------------------------------------------
  poolAndStreamVideoTexture(i: number): void {
    const target = this.sceneTargets[i];
    if (!target?.video_url) return;
    if (!this.videoTexture) {
      this.videoTexture = new THREE.VideoTexture(this.player);
      this.videoTexture.colorSpace = THREE.SRGBColorSpace;
      this.videoTexture.minFilter = THREE.LinearFilter;
      this.videoTexture.generateMipmaps = false;
      this.videoMaterial = createVideoMaterial(this.videoTexture);
      this.videoMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.videoMaterial);
      this.videoMesh.renderOrder = 1;
    }
    // Already loading or loaded (preloaded when the page was found): keep it, so playback starts at once.
    if (!this.player.currentSrc.endsWith(target.video_url)) {
      this.player.preload = "auto";
      this.player.src = target.video_url;
      this.player.load();
    }
    this.player.loop = true;
    const tr = this.targets[i];
    const mode: PlayMode = tr?.visible && tr.state === "ok" && !this.pinned ? "ar" : "pip";
    this.attachToAnchor(i, mode);
    void this.player.play().catch(() => {
      // Autoplay with sound refused → play muted, user can unmute.
      this.player.muted = true;
      void this.player.play().catch(() => undefined);
      this.emitPlayback();
    });
  }

  private attachToAnchor(i: number, mode: PlayMode): void {
    const target = this.sceneTargets[i]!;
    const t = this.targets[i];
    if (this.particles) {
      disposeObject(this.particles);
      this.particles = null;
    }
    if (mode === "ar" && t && this.videoMesh && this.videoMaterial) {
      this.videoMesh.scale.set(1, t.aspect, 1);
      this.videoMaterial.uniforms.feather!.value = target.feather;
      this.videoMaterial.uniforms.opacity!.value = 0;
      const fit = () => {
        if (this.player.videoWidth && this.videoMaterial)
          setCoverUv(this.videoMaterial, this.player.videoWidth / this.player.videoHeight, 1 / t.aspect);
      };
      fit();
      this.player.onloadedmetadata = fit;
      t.anchor.add(this.videoMesh);
      if (this.manifest.features.enable_3d_shaders) {
        this.particles = createParticles(target.effect, t.aspect);
        if (this.particles) t.anchor.add(this.particles);
      }
    } else {
      this.videoMesh?.removeFromParent();
    }
    this.playing = { index: i, mode, playing: true, muted: this.player.muted, pinned: this.pinned };
    this.emitPlayback();
  }

  /**
   * "Pin video": dock the playing video on screen so the guest can put the album down.
   * Unpinning puts it back on the page if the page is in view.
   */
  setPinned(on: boolean): void {
    this.pinned = on;
    const i = this.playing.index;
    if (i !== null && this.playing.playing) {
      const t = this.targets[i];
      const onPage = !on && !!t?.visible && t.state === "ok" && !!this.videoMesh;
      if (on && this.playing.mode === "ar") this.attachToAnchor(i, "pip");
      else if (onPage && this.player.loop) this.attachToAnchor(i, "ar");
    }
    this.emitPlayback();
  }

  // ---------------------------------------------------------------------------
  // 7) Picture-in-picture dock when tracking is lost + "Watch all moments" fallback
  // ---------------------------------------------------------------------------
  handlePiPDockAndFallbackDrawer(i: number): void {
    if (!this.player.paused) this.attachToAnchor(i, "pip");
    else this.stopPlayback();
  }

  /** From the drawer (works with no camera at all). */
  playFromDrawer(i: number): void {
    const target = this.sceneTargets[i];
    if (!target?.video_url) return;
    this.player.src = target.video_url;
    this.player.loop = false;
    this.player.muted = false;
    this.player.load();
    this.videoMesh?.removeFromParent();
    this.playing = { index: i, mode: "pip", playing: true, muted: false, pinned: this.pinned };
    void this.player.play().catch(() => undefined);
    this.emitPlayback();
  }

  stopPlayback(): void {
    this.player.pause();
    this.videoMesh?.removeFromParent();
    if (this.particles) {
      disposeObject(this.particles);
      this.particles = null;
    }
    this.pinned = false; // a closed video leaves the next one free to play on the page
    this.playing = { index: null, mode: "none", playing: false, muted: this.player.muted, pinned: false };
    this.emitPlayback();
  }

  toggleMute(): void {
    this.player.muted = !this.player.muted;
    this.emitPlayback();
  }

  private emitPlayback(): void {
    this.cb.onPlayback({ ...this.playing, muted: this.player.muted, pinned: this.pinned });
  }

  private loop = (): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = this.clock.getDelta();
    this.settleLostTargets(performance.now());
    for (const t of this.targets) {
      if (!t.visible) continue;
      t.glide.step(t.goal, dt, t.anchor.matrix);
      t.anchor.updateMatrixWorld(true);
    }
    if (this.videoMaterial && this.playing.mode === "ar") {
      const u = this.videoMaterial.uniforms.opacity!;
      u.value = Math.min(1, (u.value as number) + dt * 3);
    }
    if (this.particles) {
      const m = this.particles.material as THREE.ShaderMaterial;
      m.uniforms.time!.value = (m.uniforms.time!.value as number) + dt;
      m.uniforms.fade!.value = Math.min(1, (m.uniforms.fade!.value as number) + dt * 1.5);
    }
    this.renderMultiPhotoSpreadSelector();
    // While no page is in view the 3D layer is empty: clear it once, then leave the GPU free (cooler phone, steadier
    // tracking) until a page is found again.
    const anything = this.targets.some((t) => t.visible);
    if (anything || this.drewSomething) this.renderer?.render(this.scene, this.camera);
    this.drewSomething = anything;
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.clearTimeout(this.rotateTimer);
    window.removeEventListener("resize", this.onResize);
    this.camVideo.removeEventListener("resize", this.onCameraResize);
    this.mindBuffer = null;
    try {
      this.controller?.stopProcessVideo();
      this.controller?.dispose?.();
    } catch {
      /* already stopped */
    }
    if (this.torchOn) void this.track?.applyConstraints({ advanced: [{ torch: false } as MediaTrackConstraintSet] }).catch(() => undefined);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.player.pause();
    this.player.removeAttribute("src");
    this.player.load();
    for (const t of this.targets) disposeObject(t.anchor);
    disposeObject(this.particles);
    this.videoMesh?.geometry.dispose();
    this.videoMaterial?.dispose();
    this.videoTexture?.dispose();
    this.renderer?.dispose();
    this.renderer?.domElement.remove();
  }
}

export class CameraError extends Error {
  constructor(public kind: "denied" | "unavailable" | "unsupported") {
    super(kind);
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
