import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
const transpile = (file) => ts.transpileModule(readFileSync(new URL(`../../${file}`, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText;
const code = transpile("frontend/components/home/live-demo.tsx");
const first = {
  title: "Fatima & Aarav", event: "Haldi morning, Chandigarh", total: 100, selfie: "#735260",
  photos: Array.from({ length: 6 }, (_, i) => ({ id: `photo-${i}`, t: `8:0${i} pm`, paint: "#362048", you: i % 2 === 0, arrive: i })),
};
const next = () => ({ ...first, title: "Meera & Rohan", photos: first.photos.map((p) => ({ ...p, id: `${p.id}-next` })) });
const styles = new Proxy({}, { get: (_, key) => key });
function load(react, globals = {}) {
  const exports = {};
  vm.runInNewContext(code, {
    exports, ...globals,
    require(name) {
      if (name === "react") return react;
      if (name === "@/shared/home-demo") return { newEvening: next };
      if (name === "@/frontend/browser/scroll-lock") return { lockScroll: () => () => {} };
      if (name.endsWith(".module.css")) return { __esModule: true, default: styles };
      return require(name);
    },
  });
  return exports.LiveDemo;
}
function events(target = {}) {
  const listeners = new Map();
  return Object.assign(target, {
    addEventListener(key, fn) { if (!listeners.has(key)) listeners.set(key, new Set()); listeners.get(key).add(fn); },
    removeEventListener(key, fn) { listeners.get(key)?.delete(fn); },
    emit(key) { for (const fn of listeners.get(key) ?? []) fn(); },
  });
}
function setup({ reduced = false } = {}) {
  const hooks = [], pending = [], timers = new Map(), observers = [];
  const preference = events({ matches: reduced });
  const document = events({ hidden: false });
  let cursor = 0, dirty = false, tree, now = 0, timerId = 0;
  const react = {
    useId: () => ":demo:",
    useState(initial) {
      const i = cursor++;
      hooks[i] ??= { value: typeof initial === "function" ? initial() : initial };
      return [hooks[i].value, (value) => {
        const updated = typeof value === "function" ? value(hooks[i].value) : value;
        if (!Object.is(hooks[i].value, updated)) { hooks[i].value = updated; dirty = true; }
      }];
    },
    useRef(value) { const i = cursor++; return (hooks[i] ??= { current: value }); },
    useMemo(fn, deps) {
      const i = cursor++;
      if (!hooks[i] || deps.some((v, j) => !Object.is(v, hooks[i].deps[j]))) hooks[i] = { value: fn(), deps };
      return hooks[i].value;
    },
    useEffect(fn, deps) {
      const i = cursor++;
      if (!hooks[i] || deps.some((v, j) => !Object.is(v, hooks[i].deps[j]))) {
        const old = hooks[i];
        hooks[i] = { deps };
        pending.push(() => { old?.cleanup?.(); hooks[i].cleanup = fn(); });
      }
    },
  };
  react.useLayoutEffect = react.useEffect;
  const window = {
    matchMedia: () => preference,
    setTimeout(fn, delay) { timers.set(++timerId, { fn, at: now + delay }); return timerId; },
    clearTimeout(id) { timers.delete(id); },
  };
  const Element = load(react, {
    window, document, DOMRect: class {},
    IntersectionObserver: class {
      constructor(callback) { this.callback = callback; observers.push(this); }
      observe() { this.callback([{ isIntersecting: true }]); }
      disconnect() {}
    },
    ResizeObserver: class { observe() {} disconnect() {} },
  });
  const nodes = (element) => {
    if (!element || typeof element !== "object") return [];
    if (Array.isArray(element)) return element.flatMap(nodes);
    return [element, ...nodes(element.props?.children)];
  };
  const flush = () => {
    let limit = 20;
    do {
      assert.ok(limit-- > 0, "render settles");
      dirty = false; cursor = 0; tree = Element({ first });
      for (const element of nodes(tree)) {
        const ref = element.props?.ref;
        if (!ref) continue;
        const mock = { offsetWidth: 400, offsetHeight: 520, open: false,
          getBoundingClientRect: () => ({ top: 0, left: 0 }), animate: () => ({ cancel() {} }),
          showModal() { this.open = true; }, close() { this.open = false; element.props.onClose?.(); },
        };
        if (typeof ref === "function") ref(mock); else if (!ref.current) ref.current = mock;
      }
      pending.splice(0).forEach((effect) => effect());
    } while (dirty);
  };
  flush();
  const advance = (ms) => {
    const until = now + ms;
    for (;;) {
      const pending = [...timers].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
      if (!pending) break;
      const [id, timer] = pending;
      now = timer.at; timers.delete(id); timer.fn(); flush();
    }
    now = until;
  };
  const find = (predicate) => nodes(tree).find(predicate);
  const click = (label) => {
    const text = (n) => typeof n === "string" ? n : Array.isArray(n) ? n.map(text).join("") : n?.props ? text(n.props.children) : "";
    const button = find((n) => n.type === "button" && (n.props["aria-label"] === label || text(n.props.children) === label));
    assert.ok(button, `button exists: ${label}`); button.props.onClick(); flush();
  };
  return {
    advance, click, flush, find, timers, document, preference,
    get step() { return find((n) => n.props?.["data-step"] !== undefined).props["data-step"]; },
    get caption() { return find((n) => n.props?.className === "demo-caption caption").props.children; },
    get count() { return find((n) => n.props?.className === "liveStatus").props.children[1].props.children[0]; },
    get title() { return find((n) => n.props?.className?.split(/\s+/).includes("plaque-names")).props.children; },
    visible(value) { observers[0].callback([{ isIntersecting: value }]); flush(); },
    dispose() { hooks.forEach((hook) => hook?.cleanup?.()); },
  };
}

let passed = 0;
function test(name, run) { run(); console.log(`PASS ${name}`); passed++; }
test("the full irregular resin border, pearls, and flowers exist before JavaScript", () => {
  const Component = load(React);
  const html = renderToStaticMarkup(React.createElement(Component, { first }));
  assert.ok(html.includes('data-drawn="true"'));
  assert.equal((html.match(/viewBox="0 0 400 520"/g) ?? []).length, 2);
  assert.ok((html.match(/<circle/g) ?? []).length > 400, "pearls and flowers are server-rendered");
  assert.ok((html.match(/d="M[^\"]+L[^\"]+Z"/g) ?? []).length >= 3, "resin follows the wavy outline");
  const two = renderToStaticMarkup(React.createElement(React.Fragment, null, React.createElement(Component, { first }), React.createElement(Component, { first })));
  const ids = [...two.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, "multiple cards have independent SVG definitions");
});
test("SVG markup stays stable across tiny differences in server and browser math", () => {
  const browserMath = Object.create(Math);
  for (const method of ["sin", "cos", "hypot"]) {
    browserMath[method] = (...args) => Math[method](...args) + 1e-14;
  }
  const server = load(React);
  const browser = load(React, { Math: browserMath });
  assert.equal(
    renderToStaticMarkup(React.createElement(browser, { first })),
    renderToStaticMarkup(React.createElement(server, { first })),
    "subpixel geometry must not introduce hydration mismatches",
  );
});
test("all five steps play automatically, then a new celebration starts and repeats", () => {
  const h = setup();
  for (const [delay, step] of [[3000, 1], [2100, 2], [2200, 3], [2300, 4]]) { h.advance(delay); assert.equal(h.step, step); }
  assert.equal(h.count, "106", "each arrival is counted once");
  h.advance(4300); assert.equal(h.step, 0); assert.equal(h.title, "Meera & Rohan");
  h.advance(3000); assert.equal(h.step, 1); assert.equal(h.count, "106");
  h.dispose();
});
test("choosing a chapter keeps autoplay and selecting it again restarts its timer", () => {
  const h = setup();
  h.click("Selfie match"); assert.equal(h.step, 1);
  h.advance(2000); h.click("Selfie match"); h.advance(2000); assert.equal(h.step, 1);
  h.advance(100); assert.equal(h.step, 2, "the restarted timer runs its full 2.1 s");
  h.click("Your gallery"); assert.equal(h.step, 4);
  h.advance(4300); assert.equal(h.step, 0, "the story carries on into a new celebration");
  h.dispose();
});
test("opening a photo suspends playback and closing it resumes automatically", () => {
  const h = setup(); h.click("View demo photo taken at 8:00 pm");
  h.advance(15000); assert.equal(h.step, 0);
  h.click("Close photo preview"); h.advance(3000); assert.equal(h.step, 1);
  h.dispose();
});
test("offscreen and hidden cards pause without skipping steps or counting arrivals twice", () => {
  const h = setup(); h.advance(1500); assert.equal(h.count, "106");
  h.visible(false); h.advance(15000); assert.equal(h.step, 0);
  h.visible(true); h.document.hidden = true; h.document.emit("visibilitychange"); h.flush();
  h.advance(15000); assert.equal(h.step, 0);
  h.document.hidden = false; h.document.emit("visibilitychange"); h.flush();
  h.advance(3000); assert.equal(h.step, 1); assert.equal(h.count, "106");
  h.dispose();
});
test("reduced motion stays still, a chosen chapter plays once to its end, and unmount clears every timer", () => {
  const h = setup({ reduced: true });
  h.advance(20000); assert.equal(h.step, 0);
  h.click("Selfie match"); assert.equal(h.step, 1);
  h.advance(2100); assert.equal(h.step, 2);
  h.advance(2200); assert.equal(h.step, 3, "the whole chapter can be seen, including the found photos");
  h.advance(20000); assert.equal(h.step, 3, "and then it rests instead of looping");
  h.click("Your gallery"); h.advance(20000); assert.equal(h.step, 4);
  h.preference.matches = false; h.preference.emit("change"); h.flush();
  h.advance(4300); assert.equal(h.step, 0, "turning reduced motion off lets the story play again");
  h.dispose(); assert.equal(h.timers.size, 0);
});
test("randomized sample times never display minute 60", () => {
  const exports = {};
  vm.runInNewContext(transpile("shared/home-demo.ts"), { exports });
  for (let i = 0; i < 1000; i++) {
    for (const photo of exports.newEvening().photos) assert.match(photo.t, /^(?:[1-9]|1[0-2]):[0-5][0-9] (?:am|pm)$/);
  }
});
console.log(`${passed} home demo checks passed.`);
