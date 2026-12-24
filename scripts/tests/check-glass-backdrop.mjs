import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const compileFile = (file) => ts.transpileModule(readFileSync(new URL(`../../${file}`, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const compile = (name) => compileFile(`frontend/components/home/${name}.ts`);
const shaderExports = {};
vm.runInNewContext(compile("glass-shaders"), { exports: shaderExports });
const tierCode = compileFile("frontend/browser/device-tier.ts");
const code = compile("glass-renderer");
// A fast laptop, unless a test says otherwise.
const LAPTOP = { hardwareConcurrency: 8, deviceMemory: 8, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130", platform: "Win32", maxTouchPoints: 0 };

function events(target = {}) {
  const listeners = new Map();
  return Object.assign(target, {
    listeners,
    addEventListener(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); },
    removeEventListener(name, fn) { listeners.get(name)?.delete(fn); },
    emit(name, value = {}) { for (const fn of listeners.get(name) ?? []) fn(value); },
  });
}

function setup({ reduced = false, supported = true, compileOK = true, width = 1440, height = 900, dpr = 2, navigator = LAPTOP, tier } = {}) {
  const frames = new Map();
  const draws = [];
  const deleted = [];
  const uniforms = {};
  let time = 0, id = 0, observer, randomCalls = 0;
  const math = Object.create(Math);
  math.random = () => { randomCalls++; return 0.75; };
  const root = events({ scrollHeight: 4800, dataset: tier ? { perf: tier } : {} });
  const document = events({ documentElement: root, hidden: false });
  const motion = events({ matches: reduced });
  const pointer = events({ matches: true });
  const window = events({ scrollY: 0, innerHeight: height, devicePixelRatio: dpr,
    matchMedia: (query) => query.includes("reduced-motion") ? motion : pointer });
  const gl = {
    createShader: () => ({}), createProgram: () => ({}), createBuffer: () => ({}),
    shaderSource() {}, compileShader() {}, attachShader() {}, linkProgram() {}, useProgram() {},
    bindBuffer() {}, bufferData() {}, enableVertexAttribArray() {}, vertexAttribPointer() {}, viewport() {},
    getShaderParameter: () => compileOK, getProgramParameter: () => true, getAttribLocation: () => 0,
    getUniformLocation: (_, name) => name,
    uniform1f: (name, value) => { uniforms[name] = value; },
    uniform2f: (name, x, y) => { uniforms[name] = [x, y]; },
    drawArrays: () => draws.push(structuredClone(uniforms)),
    deleteShader: () => deleted.push("shader"), deleteProgram: () => deleted.push("program"), deleteBuffer: () => deleted.push("buffer"),
  };
  const canvas = events({ clientWidth: width, clientHeight: height, dataset: {}, getContext: () => supported ? gl : null });
  const exports = {};
  const tierExports = {};
  vm.runInNewContext(tierCode, { exports: tierExports, document, navigator });
  vm.runInNewContext(code, {
    exports, window, document, navigator, Float32Array, Math: math,
    require: (name) => name.endsWith("device-tier") ? tierExports : shaderExports,
    performance: { now: () => time },
    requestAnimationFrame: (fn) => { frames.set(++id, fn); return id; },
    cancelAnimationFrame: (frame) => frames.delete(frame),
    ResizeObserver: class {
      constructor(fn) { observer = this; this.fn = fn; this.active = true; }
      observe() {}
      disconnect() { this.active = false; }
    },
  });
  const controller = exports.mountGlassBackdrop(canvas);
  const frame = () => {
    time += 16.67;
    const pending = [...frames.values()]; frames.clear(); pending.forEach((fn) => fn(time));
  };
  const advance = (count = 120) => { for (let i = 0; i < count; i++) frame(); };
  const scrollTo = (value) => { window.scrollY = value; window.emit("scroll"); };
  return { controller, canvas, window, document, root, motion, pointer, frames, draws, deleted, uniforms, observer, frame, advance, scrollTo, get randomCalls() { return randomCalls; } };
}

let passed = 0;
function test(name, run) { run(); console.log(`PASS ${name}`); passed++; }

test("scroll rotation eases forward and backward, without moving the document", () => {
  const h = setup();
  h.scrollTo(1800); h.frame();
  assert.ok(h.uniforms.uScroll > 0 && h.uniforms.uScroll < 2);
  h.advance();
  assert.ok(Math.abs(h.uniforms.uScroll - 2) < 0.001);
  assert.equal(h.window.scrollY, 1800);
  h.scrollTo(0); h.advance();
  assert.ok(Math.abs(h.uniforms.uScroll) < 0.001);
  h.controller.dispose();
});
test("overscroll is clamped and resize keeps the render budget bounded", () => {
  for (const [width, height, budget] of [[3840, 2160, 1_650_000], [390, 844, 750_000]]) {
    const h = setup({ width, height, dpr: 3 });
    assert.ok(h.canvas.width * h.canvas.height <= budget * 1.003);
    h.scrollTo(-500); h.advance(); assert.equal(h.uniforms.uScroll, 0);
    h.scrollTo(50000); h.advance(240);
    assert.ok(Math.abs(h.uniforms.uScroll - (4800 - height) / height) < 0.001);
    h.canvas.clientWidth = 700; h.canvas.clientHeight = 500; h.window.innerHeight = 500;
    h.window.emit("resize"); h.advance(240);
    assert.ok(Math.abs(h.uniforms.uScroll - 8.6) < 0.001);
    h.controller.dispose();
  }
});
test("scrolling leans the glass into the motion, faster leans further, and it settles back onto the path", () => {
  const fast = setup(), slow = setup();
  for (let i = 1; i <= 10; i++) {
    fast.scrollTo(i * 60); fast.frame();
    slow.scrollTo(i * 6); slow.frame();
  }
  const fastLean = Math.abs(fast.uniforms.uRotation[0]), slowLean = Math.abs(slow.uniforms.uRotation[0]);
  assert.ok(fastLean > 0, "the glass turns while the page moves");
  assert.ok(fastLean > slowLean * 1.5, "faster scrolling leans further");
  assert.ok(fastLean < 0.72, "the lean stays inside the designed composition");
  fast.scrollTo(0); fast.advance(3);
  assert.ok(Math.sign(fast.uniforms.uRotation[0]) !== Math.sign(fastLean) || fast.uniforms.uRotation[0] === 0, "scrolling back leans the other way");
  fast.advance(240);
  assert.deepEqual(fast.uniforms.uRotation, [0, 0], "at rest the glass is exactly back on its path");
  fast.controller.dispose(); slow.controller.dispose();
});
test("the same scroll position always looks the same: no randomness, nothing builds up", () => {
  const a = setup(), b = setup();
  for (let i = 1; i <= 20; i++) { a.scrollTo(i * 90); a.frame(); }
  a.scrollTo(300); a.frame(); a.scrollTo(900); a.advance(240);
  b.scrollTo(900); b.advance(240);
  assert.equal(a.randomCalls + b.randomCalls, 0, "nothing is left to chance");
  assert.equal(a.uniforms.uScroll, b.uniforms.uScroll);
  assert.deepEqual(a.uniforms.uRotation, b.uniforms.uRotation);
  a.controller.dispose(); b.controller.dispose();
});
test("idle motion uses fewer draws and a manual pause freezes everything", () => {
  const h = setup();
  const start = h.draws.length;
  h.advance(60);
  assert.ok(h.draws.length - start <= 31);
  assert.ok(h.uniforms.uTime > 0);
  h.controller.pause(true);
  const count = h.draws.length;
  h.scrollTo(900); h.advance();
  assert.equal(h.draws.length, count); assert.equal(h.frames.size, 0);
  h.controller.pause(false); h.advance();
  assert.ok(Math.abs(h.uniforms.uScroll - 1) < 0.001);
  h.controller.dispose();
});
test("reduced motion follows the scroll calmly, moves nothing on its own, and rests when the page stops", () => {
  const h = setup({ reduced: true });
  assert.equal(h.frames.size <= 1, true);
  h.advance(5); assert.equal(h.frames.size, 0, "nothing runs on a still page");
  h.scrollTo(900); h.frame();
  assert.ok(h.uniforms.uScroll > 0 && h.uniforms.uScroll < 1, "eases toward the scroll");
  assert.deepEqual(h.uniforms.uRotation, [0, 0], "no lean");
  h.advance(240);
  assert.ok(Math.abs(h.uniforms.uScroll - 1) < 0.001, "lands on the scroll position");
  assert.equal(h.uniforms.uTime, 0, "no idle drift");
  assert.equal(h.frames.size, 0, "the loop ends once it rests");
  h.window.emit("pointermove", { clientX: 10, clientY: 10, pointerType: "mouse" }); h.advance(30);
  assert.deepEqual(h.uniforms.uPointer, [0, 0], "no pointer light");
  h.motion.matches = false; h.motion.emit("change"); h.advance(30);
  assert.ok(h.uniforms.uTime > 0, "full motion resumes when the setting changes");
  h.motion.matches = true; h.motion.emit("change"); h.advance(240);
  assert.equal(h.frames.size, 0);
  h.controller.dispose();
});
test("resize events that don't change the canvas size don't reset it", () => {
  const h = setup();
  let writes = 0;
  const { width } = h.canvas;
  Object.defineProperty(h.canvas, "width", { get: () => width, set: () => { writes++; }, configurable: true });
  h.window.innerHeight -= 60; h.window.emit("resize"); h.window.emit("resize");
  assert.equal(writes, 0);
  h.controller.dispose();
});
test("hidden tabs stop rendering and resume without a large time jump", () => {
  const h = setup(); h.advance(10);
  h.document.hidden = true; h.document.emit("visibilitychange");
  const count = h.draws.length, elapsed = h.uniforms.uTime;
  h.advance(300);
  assert.equal(h.draws.length, count); assert.equal(h.frames.size, 0);
  h.document.hidden = false; h.document.emit("visibilitychange"); h.advance(3);
  assert.ok(h.uniforms.uTime - elapsed < 0.1);
  h.controller.dispose();
});
test("no WebGL or failed shader compilation retains the still fallback", () => {
  for (const options of [{ supported: false }, { compileOK: false }]) {
    const h = setup(options);
    assert.equal(h.canvas.dataset.ready, undefined); assert.equal(h.frames.size, 0);
    h.controller.dispose();
  }
});
test("context loss falls back and restores a fresh scene", () => {
  const h = setup();
  let prevented = false;
  h.canvas.emit("webglcontextlost", { preventDefault() { prevented = true; } });
  assert.ok(prevented); assert.equal(h.frames.size, 0); assert.equal(h.canvas.dataset.ready, undefined);
  h.canvas.emit("webglcontextrestored");
  assert.equal(h.canvas.dataset.ready, "true"); assert.equal(h.frames.size, 1);
  h.controller.dispose();
});
test("unmount releases every listener, GPU allocation, observer, and frame", () => {
  const h = setup(); h.controller.dispose();
  assert.equal(h.frames.size, 0); assert.equal(h.observer.active, false);
  assert.deepEqual(h.deleted.sort(), ["buffer", "program", "shader", "shader"]);
  for (const target of [h.window, h.document, h.root, h.canvas, h.motion]) {
    assert.equal([...target.listeners.values()].reduce((sum, set) => sum + set.size, 0), 0);
  }
});
test("device tier: small devices start lite, Apple's under-reported cores are not trusted, the page tier wins", () => {
  const tiers = {};
  vm.runInNewContext(tierCode, { exports: tiers });
  const iphone = { hardwareConcurrency: 4, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1", platform: "iPhone", maxTouchPoints: 5 };
  const ipad = { hardwareConcurrency: 4, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15", platform: "MacIntel", maxTouchPoints: 5 };
  const budgetAndroid = { hardwareConcurrency: 8, deviceMemory: 4, userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile", platform: "Linux armv8l", maxTouchPoints: 5 };
  const oldAndroid = { hardwareConcurrency: 4, userAgent: "Mozilla/5.0 (Linux; Android 11) Firefox/130", platform: "Linux armv8l", maxTouchPoints: 5 };
  assert.equal(tiers.deviceTier(LAPTOP), "full");
  assert.equal(tiers.deviceTier(iphone), "full", "iPhones report 2-4 cores whatever the chip; frame times decide instead");
  assert.equal(tiers.deviceTier(ipad), "full");
  assert.equal(tiers.deviceTier(budgetAndroid), "lite");
  assert.equal(tiers.deviceTier(oldAndroid), "lite");
  assert.equal(tiers.deviceTier({ ...LAPTOP, connection: { saveData: true } }), "lite");
  assert.equal(tiers.deviceTier({ ...LAPTOP, connection: { effectiveType: "slow-2g" } }), "lite");
  assert.equal(tiers.deviceTier({ ...LAPTOP, connection: { effectiveType: "4g" } }), "full");
  assert.equal(tiers.deviceTier({}), "full", "a browser that says nothing gets the full page; frame times still guard it");
  // the head script is self-contained and sets the tier on <html>
  const html = { dataset: {} };
  vm.runInNewContext(tiers.DEVICE_TIER_SCRIPT, { document: { documentElement: html }, navigator: budgetAndroid });
  assert.equal(html.dataset.perf, "lite");
  vm.runInNewContext(tiers.DEVICE_TIER_SCRIPT, { document: { get documentElement() { throw new Error("no DOM"); } }, navigator: LAPTOP });
  // the renderer follows the tier set before paint, and a lite device draws fewer pixels
  const full = setup(), lite = setup({ tier: "lite" });
  assert.equal(full.root.dataset.perf, "full"); assert.equal(lite.root.dataset.perf, "lite");
  assert.ok(lite.canvas.width * lite.canvas.height < full.canvas.width * full.canvas.height * 0.6);
  full.controller.dispose(); lite.controller.dispose();
});
test("slow frames step a full device down to lite, and the measured tier stays for later pages", () => {
  const h = setup();
  const before = h.canvas.width;
  let t = 0;
  for (let i = 0; i < 400; i++) {
    h.scrollTo((i % 2 ? 0 : 2000)); // keep it moving so frames are judged
    t += 40;
    const pending = [...h.frames.values()]; h.frames.clear(); pending.forEach((fn) => fn(t));
  }
  assert.equal(h.root.dataset.perf, "lite");
  assert.ok(h.canvas.width < before, "resolution steps down");
  h.controller.dispose();
  assert.equal(h.root.dataset.perf, "lite", "leaving the page keeps what was measured");
});
console.log(`${passed} glass background checks passed.`);
