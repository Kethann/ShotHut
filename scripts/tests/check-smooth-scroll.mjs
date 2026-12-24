import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

// Exercise the actual scroll component with a deterministic animation clock.
// No browser or application data is needed for these input/animation regressions.
const code = ts.transpileModule(readFileSync(new URL("../../frontend/components/layout/smooth-scroll.tsx", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function events(target = {}) {
  const listeners = new Map();
  return Object.assign(target, {
    listeners,
    addEventListener(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); },
    removeEventListener(name, fn) { listeners.get(name)?.delete(fn); },
    emit(name, value = {}) { for (const fn of listeners.get(name) ?? []) fn(value); },
  });
}

function setup({ reduced = false, fine = true } = {}) {
  class Element {
    constructor(props = {}) { Object.assign(this, { parentElement: null, overflowY: "visible", scrollHeight: 0, clientHeight: 0, scrollTop: 0, native: false }, props); }
    matches() { return this.native; }
  }
  const root = new Element({ scrollHeight: 2200 });
  const body = new Element();
  const document = events({ documentElement: root, body, hidden: false });
  const motion = events({ matches: reduced });
  const pointer = events({ matches: fine });
  const frames = new Map();
  const positions = [];
  let time = 0, nextId = 0, cleanup;
  const window = events({
    innerHeight: 800,
    scrollY: 0,
    matchMedia: (query) => query.includes("reduced-motion") ? motion : pointer,
    scrollTo({ top }) { this.scrollY = top; positions.push(top); this.emit("scroll"); },
  });
  const exports = {};
  vm.runInNewContext(code, {
    exports, window, document, Element,
    require: (name) => {
      if (name === "react") return { useEffect: (effect) => { cleanup = effect(); } };
      if (name === "next/navigation") return { usePathname: () => "/" };
      throw new Error(`Unexpected dependency: ${name}`);
    },
    performance: { now: () => time },
    requestAnimationFrame: (fn) => { const id = ++nextId; frames.set(id, fn); return id; },
    cancelAnimationFrame: (id) => frames.delete(id),
    getComputedStyle: (el) => ({ overflowY: el.overflowY }),
  });
  exports.SmoothScroll();
  const frame = () => {
    time += 16;
    const pending = [...frames.values()];
    frames.clear();
    pending.forEach((fn) => fn(time));
  };
  const flush = () => {
    let remaining = 400;
    while (frames.size && remaining-- > 0) frame();
    assert.equal(frames.size, 0, "animation settles and stops requesting frames");
  };
  const wheel = (changes = {}) => {
    const e = { deltaY: 120, deltaX: 0, deltaMode: 0, cancelable: true, defaultPrevented: false, target: body, preventDefault() { this.defaultPrevented = true; }, ...changes };
    window.emit("wheel", e);
    return e;
  };
  return { window, document, root, body, motion, pointer, frames, positions, frame, flush, wheel, cleanup, Element };
}

const tests = [];
function test(name, fn) { fn(); tests.push(name); console.log(`✓ ${name}`); }

test("wheel glides monotonically to its target and settles without overshoot", () => {
  const h = setup();
  assert.equal(h.wheel().defaultPrevented, true);
  assert.equal(h.window.scrollY, 0);
  h.frame();
  assert.ok(h.window.scrollY > 0 && h.window.scrollY < 120);
  h.flush();
  assert.equal(h.window.scrollY, 120);
  assert.ok(h.positions.every((value, i) => value <= 120 && (i === 0 || value >= h.positions[i - 1])));
  h.cleanup();
});
test("successive wheel input accumulates and clamps to the page bounds", () => {
  const h = setup();
  h.wheel(); h.wheel(); h.flush();
  assert.equal(h.window.scrollY, 240);
  h.wheel({ deltaY: 10000 }); h.flush();
  assert.equal(h.window.scrollY, 1400);
  assert.equal(h.wheel().defaultPrevented, false, "native edge behavior is preserved");
  h.wheel({ deltaY: -10000 }); h.flush();
  assert.equal(h.window.scrollY, 0);
  h.cleanup();
});
test("reduced motion and touch-first devices retain native scrolling", () => {
  for (const options of [{ reduced: true }, { fine: false }]) {
    const h = setup(options);
    assert.equal(h.wheel().defaultPrevented, false);
    assert.equal(h.frames.size, 0);
    h.cleanup();
  }
});
test("zoom, horizontal scrolling, and non-cancelable events stay native", () => {
  for (const change of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { deltaX: 140 }, { cancelable: false }]) {
    const h = setup();
    assert.equal(h.wheel(change).defaultPrevented, false);
    assert.equal(h.frames.size, 0);
    h.cleanup();
  }
});
test("nested scrollers and form inputs do not move the page", () => {
  const h = setup();
  const nested = new h.Element({ parentElement: h.body, overflowY: "auto", scrollHeight: 800, clientHeight: 200 });
  const input = new h.Element({ parentElement: h.body, native: true });
  assert.equal(h.wheel({ target: nested }).defaultPrevented, false);
  assert.equal(h.wheel({ target: input }).defaultPrevented, false);
  assert.equal(h.frames.size, 0);
  h.cleanup();
});
test("opening an overlay stops a running glide before another scroll write", () => {
  const h = setup();
  h.wheel(); h.frame();
  const position = h.window.scrollY;
  h.root.overflowY = "hidden";
  h.frame();
  assert.equal(h.window.scrollY, position);
  assert.equal(h.frames.size, 0);
  assert.equal(h.wheel().defaultPrevented, false);
  h.cleanup();
});
test("keyboard and pointer input release the animation before native navigation", () => {
  for (const [event, detail] of [["pointerdown", {}], ["keydown", { key: "PageDown" }]]) {
    const h = setup();
    h.wheel(); h.frame();
    h.window.emit(event, detail);
    assert.equal(h.frames.size, 0);
    h.window.scrollY = 800;
    h.wheel({ deltaY: 100 }); h.flush();
    assert.equal(h.window.scrollY, 900, "the next gesture starts from the new position");
    h.cleanup();
  }
});
test("hidden tabs and changed motion preferences cancel work immediately", () => {
  const h = setup();
  h.wheel();
  h.document.hidden = true; h.document.emit("visibilitychange");
  assert.equal(h.frames.size, 0);
  h.document.hidden = false;
  h.wheel();
  h.motion.matches = true; h.motion.emit("change");
  assert.equal(h.frames.size, 0);
  assert.equal(h.wheel().defaultPrevented, false);
  h.cleanup();
});
test("unmount and route changes remove every listener and animation", () => {
  const h = setup();
  h.wheel(); h.cleanup();
  assert.equal(h.frames.size, 0);
  for (const source of [h.window, h.document, h.motion, h.pointer]) {
    assert.ok([...source.listeners.values()].every((listeners) => listeners.size === 0));
  }
});
console.log(`${tests.length} scroll checks passed.`);
