import { entropy, gradients, harris, toGray } from "./features";

/**
 * 1–5 star trackability from corner density, edge energy and tonal entropy.
 * Mirrors what makes MindAR lock fast: many well-spread corners, strong texture, contrast.
 */
export function trackabilityScore(img: ImageData): { stars: number; corners: number; edges: number; entropy: number } {
  const g = toGray(img);
  const corners = harris(g, 400).length;
  const edges = gradients(g).meanMag;
  const ent = entropy(g);
  // Normalise each signal to 0..1 (calibrated on a 320px longest side).
  const c = Math.min(1, corners / 220);
  const e = Math.min(1, edges / 90);
  const h = Math.min(1, Math.max(0, (ent - 3) / 1.8));
  const score = 0.5 * c + 0.3 * e + 0.2 * h;
  const stars = Math.max(1, Math.min(5, Math.round(score * 5 + 0.25)));
  return { stars, corners, edges: Math.round(edges), entropy: Math.round(ent * 100) / 100 };
}
