import { GLASS_FRAGMENT_SHADER, GLASS_VERTEX_SHADER } from "./glass-shaders";

type Scene = {
  resize: (width: number, height: number, quality: number) => void;
  draw: (scroll: number, time: number, x: number, y: number, spin: number, tilt: number, press: number) => void;
  dispose: () => void;
};

function createScene(canvas: HTMLCanvasElement): Scene | null {
  const gl = (() => {
    try {
      return canvas.getContext("webgl", {
        alpha: false, antialias: false, depth: false, stencil: false,
        powerPreference: "low-power", preserveDrawingBuffer: false,
      });
    } catch { return null; }
  })();
  if (!gl) return null;
  const shaders: WebGLShader[] = [];
  let program: WebGLProgram | null = null;
  let buffer: WebGLBuffer | null = null;
  const dispose = () => {
    if (buffer) gl.deleteBuffer(buffer);
    if (program) gl.deleteProgram(program);
    shaders.forEach((shader) => gl.deleteShader(shader));
  };
  try {
    const compile = (kind: number, source: string) => {
      const shader = gl.createShader(kind);
      if (!shader) throw new Error("Shader unavailable");
      shaders.push(shader);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error("Shader compilation failed");
      return shader;
    };
    program = gl.createProgram();
    if (!program) throw new Error("WebGL program unavailable");
    gl.attachShader(program, compile(gl.VERTEX_SHADER, GLASS_VERTEX_SHADER));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, GLASS_FRAGMENT_SHADER));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("Shader linking failed");
    gl.useProgram(program);
    buffer = gl.createBuffer();
    if (!buffer) throw new Error("WebGL buffer unavailable");
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    // A single oversized triangle covers the viewport without an internal seam.
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, "aPosition");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    const resolution = gl.getUniformLocation(program, "uResolution");
    const scroll = gl.getUniformLocation(program, "uScroll");
    const time = gl.getUniformLocation(program, "uTime");
    const pointer = gl.getUniformLocation(program, "uPointer");
    const rotation = gl.getUniformLocation(program, "uRotation");
    const pressure = gl.getUniformLocation(program, "uPress");
    return {
      resize(width, height, quality) {
        // Bound GPU work even on Retina/4K displays. The analytic edges remain smooth. `quality` scales the pixel
        // budget down on slower devices (the image is soft glass, so a lower resolution barely shows).
        const budget = (width / height < 0.9 ? 750_000 : 1_650_000) * quality * quality;
        const ratio = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(budget / (width * height)));
        const w = Math.max(1, Math.round(width * ratio));
        const h = Math.max(1, Math.round(height * ratio));
        // Phones fire resize events as the address bar slides during a swipe while the canvas keeps its size.
        // Resetting it anyway would clear it and reallocate it mid-scroll (a visible hitch); skip when unchanged.
        if (canvas.width === w && canvas.height === h) return;
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(resolution, canvas.width, canvas.height);
      },
      draw(at, elapsed, x, y, spin, tilt, press) {
        gl.uniform1f(scroll, at);
        gl.uniform1f(time, elapsed);
        gl.uniform2f(pointer, x, y);
        gl.uniform2f(rotation, spin, tilt);
        gl.uniform1f(pressure, press);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
      dispose,
    };
  } catch {
    dispose();
    return null;
  }
}

/** Owns the background's animation and resources; never writes to page scroll. */
export function mountGlassBackdrop(canvas: HTMLCanvasElement) {
  let scene: Scene | null = null;
  let raf = 0;
  let stopped = false;
  let lost = false;
  let manualPause = false;
  let elapsed = 0;
  let last = 0;
  let lastDraw = -Infinity;
  let at = 0;
  // Device-aware quality. Start from what the device says about itself (few cores, little memory, Data Saver), then
  // keep watching real frame times: if drawing runs slow, step the resolution down (at most three times) and mark the
  // page "lite" so CSS drops its heavier effects too. Fast devices keep everything; slow ones stay smooth.
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const modest = (nav.hardwareConcurrency || 8) <= 4 || (nav.deviceMemory || 8) <= 4 || !!nav.connection?.saveData;
  let quality = modest ? 0.7 : 1;
  let slowFrames = 0, sampledFrames = 0, steps = 0;
  const root = document.documentElement;
  root.dataset.perf = modest ? "lite" : "full";
  const judge = (dt: number) => {
    // a frame is "slow" when it misses ~40 fps; judge in windows of 90 drawn frames
    sampledFrames++;
    if (dt > 0.025) slowFrames++;
    if (sampledFrames < 90) return;
    if (slowFrames / sampledFrames > 0.3 && steps < 3) {
      steps++;
      quality = Math.max(0.45, quality * 0.78);
      root.dataset.perf = "lite";
      scene?.resize(width, height, quality);
    }
    slowFrames = 0;
    sampledFrames = 0;
  };
  let target = 0;
  let px = 0, py = 0, tx = 0, ty = 0;
  // How strongly the dot field is being pressed: 1 while the mouse moves over the page or a finger touches it,
  // easing back to 0 once the mouse leaves or the finger lifts.
  let press = 0, tpress = 0;
  let width = 1, height = 1, maxScroll = 0;
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const pointer = window.matchMedia("(pointer: fine)");
  // Reduced motion (an accessibility setting, also switched on by many phones' and laptops' power-saving modes):
  // the glass still follows the scroll, since the visitor moves it themselves, but calmly. Nothing moves on its own
  // (no idle drift, no lean, no pointer light), and once the page stops it rests and nothing runs.
  const calm = () => motion.matches;
  const paused = () => manualPause;
  const readScroll = () => {
    target = Math.max(0, Math.min(maxScroll, window.scrollY)) / height;
  };
  // The glass always follows one fixed path: every scroll position has exactly one look, the same on every visit.
  // While the page moves, the glass leans into the motion by how far the eased scroll trails the real one, and it
  // settles back onto the path as soon as the page stops, so nothing builds up and nothing depends on chance.
  const draw = () => {
    const lag = calm() ? 0 : target - at;
    scene?.draw(at, elapsed, px, py, Math.tanh(lag * 1.6) * 0.72, Math.tanh(lag * 1.1) * 0.48, press);
  };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  const tick = (now: number) => {
    raf = 0;
    if (stopped || lost || !scene || document.hidden || paused()) return;
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    const still = calm();
    if (!still) elapsed += dt;
    const ease = 1 - Math.exp(-dt / (still ? 0.3 : 0.18));
    const moving = Math.abs(target - at) > 0.0005 || Math.abs(tx - px) + Math.abs(ty - py) > 0.005 || Math.abs(tpress - press) > 0.004;
    at += (target - at) * ease;
    if (Math.abs(target - at) < 0.0002) at = target;
    px += (tx - px) * ease;
    py += (ty - py) * ease;
    // the lens settles in quickly and lets go slowly, like a fingertip lifting off a soft surface
    press += (tpress - press) * (1 - Math.exp(-dt / (tpress > press ? 0.12 : 0.5)));
    if (Math.abs(tpress - press) < 0.002) press = tpress;
    if (still) {
      // Follows the scroll, then rests: the last frame lands exactly on the scroll position and the loop ends.
      draw();
      lastDraw = now;
      if (moving) raf = requestAnimationFrame(tick);
      return;
    }
    // Scroll runs at display speed; the subtle idle movement needs only 30 fps (24 on a lite device).
    if (moving || now - lastDraw >= (root.dataset.perf === "lite" ? 42 : 32)) { draw(); lastDraw = now; if (moving) judge(dt); }
    raf = requestAnimationFrame(tick);
  };
  const wake = () => {
    if (raf || stopped || lost || !scene || document.hidden || paused()) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  };
  const measure = () => {
    // The fixed canvas uses the large viewport, so mobile browser chrome doesn't
    // stretch the glass whenever the address bar collapses during a swipe.
    width = Math.max(1, canvas.clientWidth);
    height = Math.max(1, canvas.clientHeight);
    maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    readScroll();
    scene?.resize(width, height, quality);
    if (calm()) { px = 0; py = 0; tx = 0; ty = 0; press = 0; tpress = 0; }
    draw();
    wake();
  };
  const init = () => {
    scene = createScene(canvas);
    if (!scene) return;
    measure();
    at = target;
    draw();
    canvas.dataset.ready = "true";
    wake();
  };
  const onScroll = () => {
    readScroll();
    wake();
  };
  const aim = (x: number, y: number) => {
    tx = Math.max(-1, Math.min(1, x / width * 2 - 1));
    ty = Math.max(-1, Math.min(1, 1 - y / height * 2));
    tpress = 1;
    wake();
  };
  // A mouse lights and presses the dots wherever it moves.
  const onPointer = (e: PointerEvent) => {
    if (e.pointerType === "touch" || !pointer.matches || paused() || calm()) return;
    aim(e.clientX, e.clientY);
  };
  // A finger presses while it is down, and the lens follows it as it swipes the page. Touch events (unlike pointer
  // events, which the browser cancels once a swipe becomes a scroll) keep coming during the scroll. Passive: they
  // never hold the scroll up.
  const onTouch = (e: TouchEvent) => {
    const t = e.touches[0];
    if (!t || paused() || calm()) return;
    aim(t.clientX, t.clientY);
  };
  const onTouchEnd = (e: TouchEvent) => { if (e.touches.length === 0) { tpress = 0; wake(); } };
  const resetPointer = () => { tx = 0; ty = 0; tpress = 0; wake(); };
  const onVisibility = () => { if (document.hidden) stop(); else { readScroll(); wake(); } };
  const onMotion = () => {
    stop();
    if (calm()) { px = 0; py = 0; resetPointer(); }
    readScroll();
    draw();
    wake();
  };
  const onLost = (e: Event) => {
    e.preventDefault();
    lost = true;
    stop();
    delete canvas.dataset.ready;
    scene?.dispose();
    scene = null;
  };
  const onRestored = () => { if (!stopped) { lost = false; init(); } };
  const sizes = new ResizeObserver(measure);
  sizes.observe(canvas);
  sizes.observe(document.documentElement);
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", measure, { passive: true });
  window.addEventListener("pointermove", onPointer, { passive: true });
  window.addEventListener("touchstart", onTouch, { passive: true });
  window.addEventListener("touchmove", onTouch, { passive: true });
  window.addEventListener("touchend", onTouchEnd, { passive: true });
  window.addEventListener("touchcancel", onTouchEnd, { passive: true });
  window.addEventListener("blur", resetPointer);
  document.documentElement.addEventListener("pointerleave", resetPointer);
  document.addEventListener("visibilitychange", onVisibility);
  motion.addEventListener("change", onMotion);
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);
  init();
  return {
    pause(value: boolean) {
      manualPause = value;
      if (value) stop(); else { readScroll(); wake(); }
    },
    dispose() {
      stopped = true;
      stop();
      sizes.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", measure);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("touchstart", onTouch);
      window.removeEventListener("touchmove", onTouch);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
      window.removeEventListener("blur", resetPointer);
      document.documentElement.removeEventListener("pointerleave", resetPointer);
      document.removeEventListener("visibilitychange", onVisibility);
      motion.removeEventListener("change", onMotion);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      scene?.dispose();
      scene = null;
      delete canvas.dataset.ready;
      delete root.dataset.perf;
    },
  };
}
