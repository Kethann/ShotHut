import * as THREE from "three";
import type { ShaderEffect } from "@/shared/types";

/** Video plane with cover-fit UVs and soft feathered edges. */
export function createVideoMaterial(texture: THREE.VideoTexture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      map: { value: texture },
      feather: { value: 0.06 },
      opacity: { value: 0 },
      uvScale: { value: new THREE.Vector2(1, 1) },
      uvOffset: { value: new THREE.Vector2(0, 0) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform float feather;
      uniform float opacity;
      uniform vec2 uvScale;
      uniform vec2 uvOffset;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(map, vUv * uvScale + uvOffset);
        float f = max(feather, 0.0005);
        float fx = smoothstep(0.0, f, vUv.x) * smoothstep(0.0, f, 1.0 - vUv.x);
        float fy = smoothstep(0.0, f, vUv.y) * smoothstep(0.0, f, 1.0 - vUv.y);
        gl_FragColor = vec4(c.rgb, c.a * fx * fy * opacity);
        #include <colorspace_fragment>
      }`,
  });
}

/** Cover-fits a video of aspect (w/h) `videoAspect` onto a photo of aspect `photoAspect`. */
export function setCoverUv(mat: THREE.ShaderMaterial, videoAspect: number, photoAspect: number) {
  const scale = mat.uniforms.uvScale!.value as THREE.Vector2;
  const offset = mat.uniforms.uvOffset!.value as THREE.Vector2;
  if (videoAspect > photoAspect) {
    scale.set(photoAspect / videoAspect, 1);
    offset.set((1 - scale.x) / 2, 0);
  } else {
    scale.set(1, videoAspect / photoAspect);
    offset.set(0, (1 - scale.y) / 2);
  }
}

const EFFECT: Record<Exclude<ShaderEffect, "none">, { count: number; colorA: THREE.Color; colorB: THREE.Color; size: number; speed: number; additive: boolean; shape: number }> = {
  petals: { count: 70, colorA: new THREE.Color("#ff6f91"), colorB: new THREE.Color("#ffc2d1"), size: 34, speed: 0.12, additive: false, shape: 0 },
  bokeh: { count: 45, colorA: new THREE.Color("#ffd6a5"), colorB: new THREE.Color("#bde0fe"), size: 60, speed: 0.04, additive: true, shape: 1 },
  gold_dust: { count: 140, colorA: new THREE.Color("#ffd700"), colorB: new THREE.Color("#fff3b0"), size: 12, speed: 0.08, additive: true, shape: 1 },
};

/**
 * GPU particle overlay (rose petals / bokeh / gold dust) in the photo's local space.
 * Fully animated in the vertex shader: one draw call, no per-frame CPU work.
 */
export function createParticles(effect: ShaderEffect, photoAspect: number): THREE.Points | null {
  if (effect === "none") return null;
  const cfg = EFFECT[effect];
  const geo = new THREE.BufferGeometry();
  const seeds = new Float32Array(cfg.count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(cfg.count * 3), 3));
  geo.setAttribute("seed", new THREE.BufferAttribute(seeds, 4));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: cfg.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      time: { value: 0 },
      aspect: { value: photoAspect },
      size: { value: cfg.size * Math.min(2, window.devicePixelRatio || 1) },
      speed: { value: cfg.speed },
      colorA: { value: cfg.colorA },
      colorB: { value: cfg.colorB },
      shape: { value: cfg.shape },
      fade: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 seed;
      uniform float time;
      uniform float aspect;
      uniform float size;
      uniform float speed;
      varying float vMix;
      varying float vAlpha;
      varying float vRot;
      void main() {
        float t = fract(seed.y + time * speed * (0.6 + seed.z));
        vec3 p;
        p.x = (seed.x - 0.5) * 1.15 + sin(time * (0.5 + seed.w) + seed.z * 6.28) * 0.04;
        p.y = (0.5 - t) * aspect * 1.2;
        p.z = 0.02 + seed.w * 0.25;
        vMix = seed.z;
        vRot = time * (seed.w - 0.5) * 3.0 + seed.x * 6.28;
        vAlpha = smoothstep(0.0, 0.15, t) * (1.0 - smoothstep(0.85, 1.0, t));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = size * (0.5 + seed.w) / max(0.2, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 colorA;
      uniform vec3 colorB;
      uniform float shape;
      uniform float fade;
      varying float vMix;
      varying float vAlpha;
      varying float vRot;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float a;
        if (shape < 0.5) {
          // petal: rotated soft ellipse with a notch
          float cs = cos(vRot), sn = sin(vRot);
          vec2 r = vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs);
          float e = length(vec2(r.x * 1.7, r.y));
          a = 1.0 - smoothstep(0.32, 0.5, e);
          a *= 1.0 - 0.6 * smoothstep(0.1, 0.0, abs(r.x)) * step(0.25, r.y);
        } else {
          float d = length(c);
          a = 1.0 - smoothstep(0.15, 0.5, d);
        }
        gl_FragColor = vec4(mix(colorA, colorB, vMix), a * vAlpha * fade);
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return points;
}

/** Glowing corner brackets that frame a detected photo. */
export function createCornerFrame(photoAspect: number): THREE.LineSegments {
  const w = 0.5, h = photoAspect / 2, l = 0.14;
  const v = [
    -w, h, 0, -w + l, h, 0, -w, h, 0, -w, h - l, 0,
    w, h, 0, w - l, h, 0, w, h, 0, w, h - l, 0,
    w, -h, 0, w - l, -h, 0, w, -h, 0, w, -h + l, 0,
    -w, -h, 0, -w + l, -h, 0, -w, -h, 0, -w, -h + l, 0,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(v), 3));
  const mat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false });
  return new THREE.LineSegments(geo, mat);
}

export function disposeObject(obj: THREE.Object3D | null | undefined) {
  if (!obj) return;
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else mat?.dispose();
  });
  obj.removeFromParent();
}
