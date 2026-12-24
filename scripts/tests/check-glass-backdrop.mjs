import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const compile = (name) => ts.transpileModule(readFileSync(new URL(`../../frontend/components/home/${name}.ts`, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const shaderExports = {};
vm.runInNewContext(compile("glass-shaders"), { exports: shaderExports });
const code = compile("glass-renderer");

function events(target = {}) {
  const listeners = new Map();
  return Object.assign(target, {
    listeners,
    addEventListener(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); },
    removeEventListener(name, fn) { listeners.get(name)?.delete(fn); },
    emit(name, value = {}) { for (const fn of listeners.get(name) ?? []) fn(value); },
  });
}

function setup({ reduced = false, supported = true, compileOK = true, width = 1440, height = 900, dpr = 2 } = {}) {
  const frames = new Map();
  const draws = [];
  const deleted = [];
  const uniforms = {};
  let time = 0, id = 0, observer, randomCalls = 0;
  const math = Object.create(Math);
  math.random = () => { randomCalls++; return 0.75; };
  const root = events({ scrollHeight: 4800 });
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
  vm.runInNewContext(code, {
    exports, window, document, Float32Array, Math: math,
    require: () => shaderExports,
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
console.log(`${passed} glass background checks passed.`);
