// Four analytically intersected glass ellipsoids at different depths. No textures, ray-marching loops,
// post-processing passes, or geometry allocations are needed while scrolling.

// Where every piece of glass is for the current scroll, shared by both shaders: the vertex shader uses it once per
// frame to decide how visible the small pieces may be, the fragment shader to draw them all.
const SCENE = `
uniform vec2 uResolution;
uniform float uScroll;
uniform float uTime;
uniform vec2 uRotation;

mat3 rotation(vec3 a) {
  vec3 c = cos(a), s = sin(a);
  mat3 rx = mat3(1.0, 0.0, 0.0, 0.0, c.x, s.x, 0.0, -s.x, c.x);
  mat3 ry = mat3(c.y, 0.0, -s.y, 0.0, 1.0, 0.0, s.y, 0.0, c.y);
  mat3 rz = mat3(c.z, s.z, 0.0, -s.z, c.z, 0.0, 0.0, 0.0, 1.0);
  return rz * ry * rx;
}

mat3 inverseRotation(mat3 r) {
  return mat3(r[0][0], r[1][0], r[2][0], r[0][1], r[1][1], r[2][1], r[0][2], r[1][2], r[2][2]);
}

// 0 on a narrow (portrait) screen, 1 on a wide one.
float sceneWide() { return smoothstep(0.65, 1.45, uResolution.x / uResolution.y); }
float sceneBreath() { return sin(uTime * 0.16) * 0.065; }

// The two large pieces travel with the page: every screen scrolled carries them along a slow path, the far one
// against the near one, so the depth between them shows. The paths loop, so neither ever leaves the view on a long
// page; on a narrow screen they keep closer to the middle and travel less from side to side.
vec3 farTurn(float s) { return vec3(-0.10 + s * 0.26 - uRotation.y * 0.55, 0.16 - s * 0.36, 0.16 - s * 0.46 - sceneBreath() - uRotation.x * 0.75); }
vec3 farCenter(float s, float w) { return vec3(mix(-0.5, -1.9, w) - sin(s * 0.75 + 0.4) * mix(0.45, 1.1, w), -2.35 + sin(s * 0.9) * 0.85, -1.3); }
vec3 farRadii(float w) { return mix(vec3(2.2, 1.95, 0.9), vec3(3.3, 2.6, 1.1), w); }
vec3 nearTurn(float s) { return vec3(0.13 + s * 0.30 + sceneBreath(), -0.18 + s * 0.48 + uRotation.y, -0.24 + s * 0.54 + sceneBreath() + uRotation.x); }
vec3 nearCenter(float s, float w) { return vec3(mix(2.5, 3.05, w) + sin(s * 0.85) * mix(0.45, 0.95, w), mix(3.8, 3.25, w) - sin(s * 1.05) * mix(0.6, 0.95, w), 1.0); }
vec3 nearRadii(float w) { return vec3(mix(3.6, 4.45, w), 4.4, 2.05); }

// Two smaller pieces further back. Depth reads the way it does through a lens: the farther a piece is, the smaller
// it looks and the slower it rises with the scroll. Each comes into focus as the page reaches the empty space it
// fills: the first around the second screen, the second (the smallest and farthest) around the fourth. On a narrow
// screen they keep to opposite sides.
vec2 midAt(float s, float w) { return vec2(mix(0.55, 0.9, w) + sin(s * 0.7) * mix(0.1, 0.35, w), -1.55 + (s - 2.0) * 0.9); }
float midRadius(float w) { return mix(0.65, 1.05, w); }
float midShow(float s) { return smoothstep(1.6, 2.4, s); }
vec2 smallAt(float s, float w) { return vec2(mix(-0.9, -2.6, w) + sin(s * 0.5) * mix(0.08, 0.2, w), 1.0 + (s - 4.0) * 0.45); }
float smallRadius(float w) { return mix(0.42, 0.55, w); }
float smallShow(float s) { return smoothstep(3.6, 4.4, s); }
`;

export const GLASS_VERTEX_SHADER = `
precision highp float;
attribute vec2 aPosition;
${SCENE}
// How visible each small piece may be (x: the first, y: the second). The same for every pixel, so it is worked out
// here, once per frame, instead of for every pixel.
varying vec2 vShow;
// How far the far piece is moved aside so it never touches the near one.
varying vec2 vFarShift;

// How far a screen point lies inside a piece's outline: above 0 inside, below 0 outside, and close to the edge it
// changes in step with the distance to it.
float cover(vec2 q, vec3 center, vec3 radii, mat3 inverse) {
  vec3 o = (inverse * (vec3(q, 9.0) - center)) / radii;
  vec3 d = (inverse * vec3(0.0, 0.0, -1.0)) / radii;
  float a = dot(d, d);
  float b = dot(o, d);
  float c = dot(o, o) - 1.0;
  return (b * b - a * c) / a;
}

// How far a piece's outline reaches from its centre in a screen direction. Along a line through the centre the cover
// falls off exactly with the square of the distance, so two samples give the edge.
float outlineReach(vec2 dir, vec3 c, vec3 r, mat3 inverse) {
  float h0 = cover(c.xy, c, r, inverse);
  float h1 = cover(c.xy + dir, c, r, inverse);
  return sqrt(max(h0, 0.0) / max(h0 - h1, 0.0001));
}

// The deepest any point of the far piece's outline, moved by shift, comes into the near piece (below 0: outside).
float farIntoNear(vec2 shift, vec3 fc, vec3 fr, mat3 fi, vec3 nc, vec3 nr, mat3 ni) {
  float worst = -1000.0;
  for (int k = 0; k < 24; k++) {
    float angle = float(k) * 0.2617994;
    vec2 dir = vec2(cos(angle), sin(angle));
    vec2 q = fc.xy + shift + dir * outlineReach(dir, fc, fr, fi);
    worst = max(worst, cover(q, nc, nr, ni));
  }
  return worst;
}

// The large pieces never touch: when their paths bring them together, the far piece gives way, moved straight away
// from the near one just far enough to keep a clear band of dark between the two outlines and their glow. The amount
// is found by halving, so it changes smoothly as the page scrolls.
vec2 farShift(vec3 fc, vec3 fr, mat3 fi, vec3 nc, vec3 nr, mat3 ni) {
  const float clear = -1.1;
  if (farIntoNear(vec2(0.0), fc, fr, fi, nc, nr, ni) < clear) return vec2(0.0);
  vec2 away = normalize(fc.xy - nc.xy + vec2(0.0001, 0.0));
  float lo = 0.0, hi = 4.0;
  for (int k = 0; k < 14; k++) {
    float m = (lo + hi) * 0.5;
    if (farIntoNear(away * m, fc, fr, fi, nc, nr, ni) < clear) hi = m; else lo = m;
  }
  return away * hi;
}

// 1 while a small piece, with its glow, stands clear of both large pieces; it fades to 0 before it would touch
// either, so the small glass is only ever seen in open space and never overlapping another piece.
float clearOfLarge(vec2 at, float radius, vec3 fc, vec3 fr, mat3 fi, vec3 nc, vec3 nr, mat3 ni) {
  float reach = radius * 1.15 + 0.12;
  float worst = max(cover(at, fc, fr, fi), cover(at, nc, nr, ni));
  for (int k = 0; k < 12; k++) {
    float angle = float(k) * 0.5235988;
    vec2 q = at + vec2(cos(angle), sin(angle)) * reach;
    worst = max(worst, max(cover(q, fc, fr, fi), cover(q, nc, nr, ni)));
  }
  return 1.0 - smoothstep(-1.2, 0.0, worst);
}

void main() {
  float s = uScroll, w = sceneWide();
  vec3 fc = farCenter(s, w), fr = farRadii(w);
  vec3 nc = nearCenter(s, w), nr = nearRadii(w);
  mat3 fi = inverseRotation(rotation(farTurn(s)));
  mat3 ni = inverseRotation(rotation(nearTurn(s)));
  vFarShift = farShift(fc, fr, fi, nc, nr, ni);
  fc.xy += vFarShift;

  vec2 mid = midAt(s, w), small = smallAt(s, w);
  float midR = midRadius(w), smallR = smallRadius(w);
  float showMid = midShow(s) * clearOfLarge(mid, midR, fc, fr, fi, nc, nr, ni);
  float showSmall = smallShow(s) * clearOfLarge(small, smallR, fc, fr, fi, nc, nr, ni);
  // The two small pieces never cross either: as they near each other the farther one gives way.
  float gap = length(mid - small) - (midR + smallR) * 1.15 - 0.25;
  showSmall *= smoothstep(0.0, 0.35, gap);
  vShow = vec2(showMid, showSmall);
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

export const GLASS_FRAGMENT_SHADER = `
precision highp float;
${SCENE}
uniform vec2 uPointer;
// 0..1: how strongly a finger or the mouse is pressing into the dot field (eased in and out by the renderer).
uniform float uPress;
varying vec2 vShow;
varying vec2 vFarShift;

const vec3 AMETHYST = vec3(0.30, 0.095, 0.52);
const vec3 LILAC = vec3(0.52, 0.34, 0.65);
const vec3 GOLD = vec3(1.0, 0.59, 0.24);
const vec3 IVORY = vec3(1.0, 0.89, 0.70);

float lobe(vec3 direction, vec3 light, float sharpness) {
  return pow(max(dot(direction, normalize(light)), 0.0), sharpness);
}

// Broad studio softboxes reflected in a curved, polished surface.
vec3 studio(vec3 r) {
  float silk = exp(-pow((r.y + 0.12) * 4.2, 2.0)) * smoothstep(-0.9, 0.8, r.x);
  float lavender = lobe(r, vec3(-0.8, 0.6, 0.7), 7.0);
  float strip = lobe(r, vec3(-0.75, -0.65, 0.35), 38.0);
  return AMETHYST * silk * 0.62 + LILAC * lavender * 0.23 + GOLD * strip * 0.48;
}

vec3 glass(vec3 ro, vec3 center, vec3 radii, mat3 turn, vec3 behind, float front) {
  mat3 inverse = inverseRotation(turn);
  vec3 rd = vec3(0.0, 0.0, -1.0);
  vec3 o = (inverse * (ro - center)) / radii;
  vec3 d = (inverse * rd) / radii;
  float a = dot(d, d);
  float b = dot(o, d);
  float c = dot(o, o) - 1.0;
  float h = b * b - a * c;
  float edgeDistance = h / a;
  vec3 tangentVector = turn * ((o - d * b / a) / radii);
  vec3 tangent = tangentVector / max(length(tangentVector), 0.0001);
  // The warm lamp hangs at a fixed place in the room (lower left, a little in front), not infinitely far away, so the
  // light it throws on a piece, and its reflection, slide across the glass as the piece moves and turns.
  vec3 lampAt = vec3(-13.0 + uPointer.x * 2.2, -12.4 + uPointer.y * 1.6, 2.9);
  vec3 lamp = normalize(lampAt - vec3(ro.xy, center.z));
  float lampEdge = lobe(tangent, lamp, 12.0);
  vec3 edgeTint = mix(AMETHYST, GOLD, smoothstep(-0.15, 0.85, -tangent.y));
  // A soft halo extends beyond the silhouette; the bright seam stays fine.
  vec3 halo = edgeTint * exp(-abs(edgeDistance) * 23.0) * (0.025 + lampEdge * 0.58);
  if (h < 0.0) return behind + halo;

  float t = (-b - sqrt(h)) / a;
  vec3 hit = ro + rd * t;
  vec3 local = inverse * (hit - center);
  vec3 n = normalize(turn * (local / (radii * radii)));
  lamp = normalize(lampAt - hit);
  // Shading sees the glass from an eye at a real distance in front of the screen, so what each piece reflects
  // depends on where it is in the view as well as how it is turned: as a piece travels, its reflections travel too.
  vec3 view = normalize(hit - vec3(0.0, 0.0, 18.0));
  float facing = max(dot(n, -view), 0.0);
  float fresnel = pow(1.0 - facing, 4.0);
  vec3 reflected = reflect(view, n);
  float warm = lobe(n, lamp, 9.0);
  float seam = exp(-edgeDistance * 150.0);
  vec3 tint = mix(vec3(0.008, 0.002, 0.016), vec3(0.002, 0.0008, 0.005), front);
  vec3 surface = behind * vec3(0.28, 0.19, 0.35) + tint;
  surface += studio(reflected) * (mix(0.42, 0.19, front) + fresnel * 0.7);
  surface += AMETHYST * lobe(n, vec3(0.35, -0.7, 0.8), 7.0) * mix(0.15, 0.055, front);
  surface += edgeTint * fresnel * (0.09 + warm * 1.65);
  surface += mix(LILAC, IVORY, warm) * seam * (0.10 + warm * 1.85);
  surface += halo * 0.55;
  // A subpixel coverage ramp keeps the large silhouette smooth on smaller GPUs.
  float coverage = smoothstep(0.0, 5.0 / uResolution.y, edgeDistance);
  return mix(behind + halo, surface, coverage);
}

// A small, distant piece of the same glass, softened by the haze between it and us (amount), turning slowly as the
// page moves.
vec3 droplet(vec3 ro, vec3 behind, vec2 at, float radius, float phase, float amount) {
  if (amount < 0.002) return behind;
  vec3 turn = vec3(0.35 + phase * 0.5, -0.4 + phase * 0.7, 0.2 + phase * 0.4);
  vec3 piece = glass(ro, vec3(at, -2.6), vec3(radius * 1.15, radius, radius * 0.6), rotation(turn), behind, 0.0);
  return mix(behind, piece, amount);
}

// A halftone ribbon, like a printed screen of dots bent into a wave: each dot sits on a fine grid, and its size
// follows a double wave that rolls with the scroll, so dots swell to full size along the crest and shrink to nothing
// away from it. The grid itself flows a little, like cloth. Where a finger or the mouse rests, the dots bulge as if
// under a lens and warm to gold. Fast scrolling (the lean in uRotation) stretches them along the motion. It is laid
// on the background before the glass, so the glass pieces dim and tint the dots behind them.
vec2 halftone(vec2 p, float s) {
  float unit = 6.0 / uResolution.y;
  float cell = max(14.0 * unit, 0.07);
  vec2 pointerAt = uPointer * vec2(uResolution.x / uResolution.y, 1.0) * 3.0;
  vec2 toPointer = p - pointerAt;
  float lens = exp(-dot(toPointer, toPointer) * 0.8) * uPress;
  vec2 q = p - toPointer * 0.24 * lens;
  q.y += sin(q.x * 0.9 + s * 1.4 + uTime * 0.12) * 0.2;
  q.x += sin(q.y * 0.7 - s * 0.9 + uTime * 0.07) * 0.1;
  vec2 grid = q / cell;
  vec2 id = floor(grid) + 0.5;
  vec2 f = grid - id;
  vec2 c = id * cell;
  float crest = sin(c.x * 0.5 + s * 1.1 + uTime * 0.04) * 1.05 + sin(c.x * 1.25 - s * 0.65) * 0.36 + sin(s * 0.55 + 0.6) * 1.3;
  float d = c.y - crest;
  float band = exp(-d * d * 0.32) * (0.6 + 0.4 * sin(c.x * 0.33 + s * 0.8 + 1.0));
  float r = 0.46 * clamp(band, 0.0, 1.0) * (1.0 + 0.45 * lens);
  f.y *= 1.0 + min(abs(uRotation.x), 0.7) * 0.9;
  float edge = unit / cell * 1.3;
  float dotv = (1.0 - smoothstep(r - edge, r + edge, length(f))) * smoothstep(0.05, 0.12, r);
  return vec2(dotv * (0.45 + 0.55 * band), lens);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  float aspect = uResolution.x / uResolution.y;
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0) * 6.0;
  float w = sceneWide();
  float s = uScroll;
  vec3 ro = vec3(p, 9.0);

  vec3 color = vec3(0.0022, 0.0007, 0.0045);
  color += vec3(0.022, 0.0035, 0.038) * exp(-length(p - vec2(2.4, -0.2)) * 0.58);
  color += vec3(0.012, 0.002, 0.017) * exp(-length(p - vec2(-2.0, -3.1)) * 0.6);
  vec2 dots = halftone(p, s);
  vec3 ink = mix(LILAC * 0.55, GOLD * 0.8, smoothstep(0.0, 0.9, dots.y + smoothstep(1.0, 4.0, p.x - p.y) * 0.35));
  color += ink * dots.x * (0.024 + 0.04 * dots.y);

  // Farthest first: the two small pieces, then the large far piece, then the near one with the glare.
  color = droplet(ro, color, midAt(s, w), midRadius(w), s, 0.82 * vShow.x);
  color = droplet(ro, color, smallAt(s, w), smallRadius(w), s * 0.7 + 1.3, 0.62 * vShow.y);
  color = glass(ro, farCenter(s, w) + vec3(vFarShift, 0.0), farRadii(w), rotation(farTurn(s)), color, 0.0);
  color = glass(ro, nearCenter(s, w), nearRadii(w), rotation(nearTurn(s)), color, 1.0);

  // Filmic roll-off and fixed, very fine grain prevent gradient banding.
  color = pow(1.0 - exp(-color * 1.25), vec3(1.0 / 2.2));
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  color += (grain - 0.5) / 255.0;
  gl_FragColor = vec4(color, 1.0);
}
`;
