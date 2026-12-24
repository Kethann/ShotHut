"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Glasses, Home, Move3d } from "lucide-react";
import { Button } from "@/frontend/components/ui/button";
import { brandStyle, themeClass } from "@/shared/branding";
import { reportTelemetry } from "@/frontend/browser/telemetry";
import { cn } from "@/shared/utils";
import type { ViewerManifest } from "@/shared/types";

/** 360° venue walkthrough: drag / gyro on phones, "Enter VR" (WebXR immersive-vr) on headsets. */
export function Pano360({ manifest }: { manifest: ViewerManifest }) {
  const { project, brand, features } = manifest;
  const mount = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<XRSession | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const [vrSupported, setVrSupported] = useState(false);
  const [gyro, setGyro] = useState(false);
  const gyroRef = useRef<{ alpha: number; beta: number; gamma: number } | null>(null);
  const url = project.scene.panorama_url;

  useEffect(() => {
    const el = mount.current;
    if (!el || !url) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.xr.enabled = features.enable_360_webxr;
    el.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(75, el.clientWidth / el.clientHeight, 0.1, 1100);
    const geo = new THREE.SphereGeometry(500, 64, 32);
    geo.scale(-1, 1, 1);
    const tex = new THREE.TextureLoader().setCrossOrigin("anonymous").load(url, undefined, undefined, (e) =>
      reportTelemetry("pano_load_failed", String(e), project.id),
    );
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex });
    scene.add(new THREE.Mesh(geo, mat));

    let lon = 0, lat = 0, down = false, sx = 0, sy = 0, slon = 0, slat = 0;
    const onDown = (e: PointerEvent) => { down = true; sx = e.clientX; sy = e.clientY; slon = lon; slat = lat; };
    const onMove = (e: PointerEvent) => {
      if (!down) return;
      lon = slon - (e.clientX - sx) * 0.15;
      lat = Math.max(-85, Math.min(85, slat + (e.clientY - sy) * 0.15));
    };
    const onUp = () => { down = false; };
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    const onResize = () => {
      camera.aspect = el.clientWidth / el.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(el.clientWidth, el.clientHeight);
    };
    window.addEventListener("resize", onResize);

    const euler = new THREE.Euler();
    const q0 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));
    renderer.setAnimationLoop(() => {
      if (renderer.xr.isPresenting) {
        renderer.render(scene, camera);
        return;
      }
      const g = gyroRef.current;
      if (g) {
        euler.set(THREE.MathUtils.degToRad(g.beta), THREE.MathUtils.degToRad(g.alpha + lon), -THREE.MathUtils.degToRad(g.gamma), "YXZ");
        camera.quaternion.setFromEuler(euler).multiply(q0);
      } else {
        const phi = THREE.MathUtils.degToRad(90 - lat);
        const theta = THREE.MathUtils.degToRad(lon);
        camera.lookAt(500 * Math.sin(phi) * Math.cos(theta), 500 * Math.cos(phi), 500 * Math.sin(phi) * Math.sin(theta));
      }
      renderer.render(scene, camera);
    });

    if (features.enable_360_webxr && navigator.xr) {
      void navigator.xr.isSessionSupported("immersive-vr").then(setVrSupported).catch(() => setVrSupported(false));
    }

    return () => {
      renderer.setAnimationLoop(null);
      void sessionRef.current?.end().catch(() => undefined);
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("resize", onResize);
      geo.dispose();
      mat.dispose();
      tex.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [url, features.enable_360_webxr, project.id]);

  async function enableGyro() {
    const DOE = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<"granted" | "denied"> };
    if (DOE.requestPermission && (await DOE.requestPermission().catch(() => "denied")) !== "granted") return;
    window.addEventListener("deviceorientation", (e) => {
      if (e.alpha === null) return;
      gyroRef.current = { alpha: e.alpha, beta: e.beta ?? 0, gamma: e.gamma ?? 0 };
    });
    setGyro(true);
  }

  async function enterVr() {
    const r = rendererRef.current;
    if (!r || !navigator.xr) return;
    try {
      const session = await navigator.xr.requestSession("immersive-vr", { optionalFeatures: ["local-floor"] });
      sessionRef.current = session;
      await r.xr.setSession(session);
      session.addEventListener("end", () => (sessionRef.current = null));
    } catch (e) {
      reportTelemetry("webxr_failed", String(e), project.id);
    }
  }

  return (
    <div className={cn(themeClass(brand.theme_preset), "fixed inset-0 bg-black text-white")} style={brandStyle(brand)}>
      <div ref={mount} className="absolute inset-0 touch-none" />
      <header className="absolute inset-x-0 top-0 flex items-center gap-3 p-4 safe-top">
        <Link href="/" className="glass grid h-11 w-11 place-items-center rounded-full" aria-label="Home"><Home className="h-5 w-5" /></Link>
        <div className="glass min-w-0 rounded-full px-4 py-2">
          <p className="truncate text-sm font-bold">{project.title}</p>
          <p className="truncate text-xs text-white/60">{brand.name} · 360° tour</p>
        </div>
      </header>
      {!url ? <p className="absolute inset-0 grid place-items-center text-white/70">This tour isn&apos;t ready yet.</p> : null}
      <div className="absolute inset-x-0 bottom-0 flex justify-center gap-2 p-4 safe-bottom">
        {!gyro ? <Button variant="glass" onClick={() => void enableGyro()}><Move3d className="h-4 w-4" /> Look around</Button> : null}
        {vrSupported ? <Button onClick={() => void enterVr()}><Glasses className="h-4 w-4" /> Enter VR</Button> : null}
      </div>
    </div>
  );
}
