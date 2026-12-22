// Logic tests for the parts that have no database: plans & pricing, camera catalog,
// AR pose stabiliser, AR video rules and the MP4 header reader. Runs in CI next to check-migrations.
//   npm run test:logic
import assert from "node:assert/strict";

const billing = await import("../lib/billing.ts");
const catalog = await import("../lib/camera/catalog.ts");
const pose = await import("../lib/ar/stabilized-pose.ts");
const rules = await import("../lib/ar-video-rules.ts");
const mp4 = await import("../lib/mp4-info.ts");
const THREE = await import("three");

const { GB, slabById: plan } = billing;
const test = (name, fn) => {
  fn();
  console.log("✓", name);
};

// ---------- plans ----------
test("three plans, every feature in each", () => {
  const want = {
    essential_12m: { priceInr: 19999, baseGb: 500, mode: "all_in_one", cameras: 2, arAlbumsPerYear: 30, customDomain: false, whiteLabelPwa: false, teamLogins: 3 },
    professional_12m: { priceInr: 36999, baseGb: 1000, mode: "all_in_one", cameras: 4, arAlbumsPerYear: 100, customDomain: false, whiteLabelPwa: false, teamLogins: 8 },
    signature_12m: { priceInr: 69999, baseGb: 2000, mode: "all_in_one", cameras: 10, arAlbumsPerYear: null, customDomain: false, whiteLabelPwa: false, teamLogins: 20 },
  };
  for (const [id, fields] of Object.entries(want)) {
    const p = plan(id);
    assert.ok(p && !p.legacy, `${id} is a current plan`);
    for (const [k, v] of Object.entries(fields)) assert.equal(p[k], v, `${id}.${k}`);
    const e = billing.entitlements(id);
    assert.ok(e.liveEvents && e.arAlbums, `${id} has live + AR`);
  }
  assert.equal(billing.CURRENT_PLANS.length, 3, "exactly three plans on sale");
  assert.deepEqual(billing.CURRENT_PLANS.map((p) => p.id).sort(), Object.keys(want).sort());
  for (const old of ["basic_live_12m", "basic_ar_12m", "studio_pro_12m", "luxury_12m", "studio_12m", "lab_12m", "starter_6m"]) {
    assert.ok(plan(old)?.legacy, `${old} still known (existing studios) but not sold`);
  }
  assert.equal(GB, 1e9, "decimal GB");
});

test("storage is never sold below its cost floor, even after the multi-year discount", () => {
  const afterMultiYear = 1 - billing.DEFAULT_TERMS.multiYearPercent / 100;
  for (const p of billing.CURRENT_PLANS) {
    const m = billing.storageMargin(p.priceInr * afterMultiYear, p.baseGb, p.months);
    assert.ok(m >= billing.STORAGE_MARGIN, `${p.id} covers ${m.toFixed(2)}× its full-storage cost`);
  }
  for (const pk of billing.RECHARGE_PACKS) {
    const m = billing.storageMargin(pk.priceInr * afterMultiYear, pk.gb);
    assert.ok(m >= billing.STORAGE_MARGIN, `+${pk.gb} GB covers ${m.toFixed(2)}×`);
    assert.equal(pk.credits * billing.BYTES_PER_CREDIT, pk.gb * GB, `+${pk.gb} GB credits`);
  }
  for (const gb of [10, 50, 99, 100, 249, 250, 499, 500, 999, 1000, 2000]) {
    const m = billing.storageMargin(billing.addonYearlyInr(gb) * afterMultiYear, gb);
    assert.ok(m >= billing.STORAGE_MARGIN, `extra ${gb} GB covers ${m.toFixed(2)}×`);
  }
  // Bigger plans cost less per GB, so growing studios move up a plan.
  const perGb = billing.CURRENT_PLANS.map((p) => p.priceInr / p.baseGb);
  assert.ok(perGb.every((v, i) => i === 0 || v < perGb[i - 1]), `per-GB ${perGb.map((v) => v.toFixed(1)).join(" > ")}`);
});

test("entitlements follow the plan", () => {
  assert.equal(billing.cameraLimit("signature_12m"), 10);
  assert.equal(billing.cameraLimit("luxury_12m"), 6, "old plan keeps its cameras");
  assert.equal(billing.entitlements("basic_ar_12m").liveEvents, false, "old AR-only plan unchanged");
  assert.equal(billing.cameraLimit(null), 0, "no plan, no cameras");
  assert.equal(billing.entitlements("signature_12m").teamLogins, 20);
  assert.equal(billing.entitlements("essential_12m").teamLogins, 3);
  assert.equal(billing.entitlements("luxury_12m").teamLogins, 25, "old plans keep 25 logins");
  assert.equal(billing.entitlements(null).teamLogins, 1, "no plan: the owner only");
  for (const id of ["signature_12m", "luxury_12m", "studio_pro_12m"]) {
    assert.equal(billing.entitlements(id).customDomain, false, `${id}: no own domain`);
    assert.equal(billing.entitlements(id).whiteLabelPwa, false, `${id}: no own app`);
  }
});

test("upgrades keep everything the studio has", () => {
  const up = (from, to, bytes = plan(from)?.baseGb * GB) => billing.canUpgrade(plan(from), plan(to), bytes);
  assert.ok(up("essential_12m", "professional_12m"));
  assert.ok(up("professional_12m", "signature_12m"));
  assert.ok(!up("signature_12m", "professional_12m"));
  // old plans move up to a current plan that keeps all they had
  assert.ok(up("basic_live_12m", "professional_12m"));
  assert.ok(up("basic_ar_12m", "professional_12m"));
  assert.ok(up("studio_pro_12m", "signature_12m"));
  assert.ok(up("luxury_12m", "signature_12m"));
  assert.ok(!up("studio_12m", "professional_12m", 100 * 1024 ** 3), "old unlimited AR → 60 a year is a loss");
  assert.ok(up("studio_12m", "signature_12m", 100 * 1024 ** 3));
  assert.ok(up("lab_12m", "signature_12m", 500 * 1024 ** 3));
  assert.ok(!up("luxury_12m", "professional_12m"), "fewer cameras, no white-label");
  assert.deepEqual(billing.upgradeOptions(plan("essential_12m"), 500 * GB).map((p) => p.id), ["professional_12m", "signature_12m"]);
});

test("every allowed upgrade costs something mid-plan", () => {
  const end = new Date(Date.now() + 200 * 86_400_000);
  for (const from of billing.PLAN_SLABS) {
    for (const to of billing.upgradeOptions(from, from.baseGb * GB)) {
      const q = billing.upgradeQuote(from, to, end);
      assert.ok(q.amountInr >= 1, `${from.id} → ${to.id} priced ${q.amountInr}`);
      assert.ok(q.amountInr <= Math.round((to.priceInr / to.months) * q.months), `${from.id} → ${to.id} not above the new plan for those months`);
    }
  }
  const pro = plan("professional_12m"), sig = plan("signature_12m");
  const yearLeft = billing.upgradeQuote(pro, sig, new Date(Date.now() + 360 * 86_400_000));
  assert.equal(yearLeft.amountInr, 33000, "Professional → Signature with a year left costs the ₹33,000 price gap");
});

test("storage top-ups: +100 GB ₹3,499, +250 GB ₹8,499, +500 GB ₹15,999, +1 TB ₹31,499 a year", () => {
  const yearAhead = new Date(Date.now() + 366 * 86_400_000);
  assert.equal(billing.addonQuote(100, yearAhead).amountInr, 3499);
  assert.equal(billing.addonQuote(250, yearAhead).amountInr, 8499);
  assert.equal(billing.addonQuote(500, yearAhead).amountInr, 15999);
  assert.equal(billing.addonQuote(1000, yearAhead).amountInr, 31499);
  const perGb = billing.RECHARGE_PACKS.map((pk) => pk.priceInr / pk.gb);
  assert.ok(perGb.every((v, i) => i === 0 || v < perGb[i - 1]), "bigger packs cost less per GB");
  const half = billing.addonQuote(100, new Date(Date.now() + 182 * 86_400_000));
  assert.ok(half.amountInr < 3499 && half.amountInr > 1400, `half-year price ${half.amountInr}`);
  assert.equal(billing.monthsLeft(new Date(Date.now() - 1000)), 0);
  assert.equal(billing.monthsLeft(new Date(Date.now() + 365 * 86_400_000)), 12, "a fresh 1-year plan is 12 months");
  assert.equal(billing.monthsLeft(new Date(Date.now() + 3 * 86_400_000)), 1, "a few days left still counts as 1 month");
  const twoYears = billing.addonQuote(100, new Date(Date.now() + 729 * 86_400_000));
  assert.equal(twoYears.amountInr, 6998, "after an early renewal (24 months left) +100 GB costs 2 years");
});

test("renewal adds kept extra storage", () => {
  const r = billing.renewalQuote(plan("professional_12m"), 100);
  assert.equal(r.planInr, 36999);
  assert.equal(r.addonInr, 3499);
  assert.equal(r.totalGb, 1100);
  assert.equal(r.totalInr, 40498);
});

test("multi-year terms: discount from 2 years, applied to the whole amount", () => {
  const T = billing.DEFAULT_TERMS;
  assert.deepEqual(billing.termChoices(T), [1, 2, 3, 4, 5]);
  assert.deepEqual(billing.termChoices(T, T.customMinYears), [1, 2, 3, 4, 5], "custom plans from 1 year");
  assert.equal(billing.termQuote(24999, 1, T).offInr, 0, "no discount for one year");
  const r = billing.renewalQuote(plan("professional_12m"), 0, 3, T);
  assert.equal(r.listInr, 36999 * 3);
  assert.equal(r.offInr, Math.round(36999 * 3 * 0.2));
  assert.equal(r.totalInr, r.listInr - r.offInr);
  assert.equal(billing.termQuote(1000, 2, { ...T, multiYearPercent: 0 }).totalInr, 1000, "0% switches the discount off");
});

test("custom plans: priced from rates, never below storage cost, AR-only possible, cheaper plan suggested", () => {
  const T = billing.DEFAULT_TERMS;
  const spec = { gb: 500, cameras: 3, arAlbumsPerYear: 30, teamLogins: 5 };
  assert.equal(billing.customSpecError(spec), null);
  assert.ok(billing.customSpecError({ ...spec, gb: 150 }), "storage in steps of 100 GB");
  assert.ok(billing.customSpecError({ ...spec, cameras: 0 }));
  const q2 = billing.customQuote(spec, 2, T), q4 = billing.customQuote(spec, 4, T);
  assert.equal(q4.listInr, q2.listInr * 2);
  assert.ok(q2.offInr > 0 && q2.totalInr < q2.listInr);
  assert.ok(billing.customQuote({ ...spec, arAlbumsPerYear: null }, 2, T).totalInr > billing.customQuote({ ...spec, arAlbumsPerYear: 0 }, 2, T).totalInr, "unlimited AR costs more than none");
  for (const gb of [100, 1000, 5000, 10000]) {
    const q = billing.customQuote({ cameras: 1, arAlbumsPerYear: 0, teamLogins: 1, gb }, 5, { ...T, customBaseInr: 0, customPer100GbInr: 1, customPerCameraInr: 0, customPerLoginInr: 0, multiYearPercent: 50 });
    assert.ok(q.totalInr / 1.18 >= billing.r2YearlyCostInr(gb) * 5 * billing.STORAGE_MARGIN, `${gb} GB custom covers storage cost even at silly rates`);
    assert.ok(q.offInr >= 0, "the floor never shows as a negative saving");
  }
  // Storage above 500 GB is priced at the bulk rate.
  assert.equal(billing.customStorageInr(500, T), 5 * T.customPer100GbInr);
  assert.equal(billing.customStorageInr(800, T), 5 * T.customPer100GbInr + 3 * T.customPer100GbBulkInr);
  // AR-only: no cameras, and at least one of live / AR.
  const arOnly = { gb: 100, cameras: 0, arAlbumsPerYear: 60, teamLogins: 2, live: false };
  assert.equal(billing.customSpecError(arOnly), null);
  assert.equal(billing.customMode(arOnly), "ar_only");
  assert.ok(billing.customSpecError({ ...arOnly, arAlbumsPerYear: 0 }), "neither live nor AR is refused");
  assert.ok(billing.customSpecError({ ...arOnly, cameras: 2 }), "cameras need live galleries");
  assert.equal(billing.customMode({ live: true, arAlbumsPerYear: 0 }), "live_only");
  assert.ok(billing.customYearlyInr(arOnly, T) < billing.customYearlyInr({ ...arOnly, live: true, cameras: 2 }, T), "AR-only skips camera charges");
  // A small plan costs less than the smallest ready plan; a plan-sized one points to the ready plan.
  assert.ok(billing.customQuote({ gb: 200, cameras: 1, arAlbumsPerYear: 0, teamLogins: 1 }, 1, T).totalInr < plan("essential_12m").priceInr, "small studios pay less with a custom plan");
  const like = billing.cheaperPlanFor({ gb: 500, cameras: 2, arAlbumsPerYear: 30, teamLogins: 3 }, 1, T);
  assert.equal(like?.plan.id, "essential_12m", "Essential covers an Essential-sized custom plan for less");
  assert.ok(like.savesInr > 0);
  assert.equal(billing.cheaperPlanFor(arOnly, 1, T), null, "no ready plan undercuts a small AR-only plan");
});

test("downgrade: photos that won't fit are counted", () => {
  const ess = plan("essential_12m"), pro = plan("professional_12m");
  assert.equal(billing.renewalShortfall(700 * GB, ess, 0, 0), 200 * GB, "700 GB used on a 500 GB plan → 200 GB to delete");
  assert.equal(billing.renewalShortfall(700 * GB, ess, 250 * GB, 0), 0, "kept extra storage covers it");
  assert.equal(billing.renewalShortfall(510 * GB, ess, 0, 10 * GB), 0, "bonus storage counts");
  assert.equal(billing.renewalShortfall(100 * GB, pro, 0, 0), 0, "plenty of room");
});

// ---------- camera catalog ----------
test("camera catalog: every model has setup steps and search works", () => {
  for (const c of catalog.CAMERAS) {
    const f = catalog.familyOf(c);
    assert.ok(f && f.steps.length >= 3, `${c.id} has steps`);
    assert.ok(/^[a-z0-9-]{2,60}$/.test(c.id), `${c.id} id format`);
  }
  assert.equal(new Set(catalog.CAMERAS.map((c) => c.id)).size, catalog.CAMERAS.length, "ids unique");
  assert.equal(catalog.searchCameras("a7 iv")[0]?.id, "sony-a7-iv");
  assert.equal(catalog.searchCameras("α7 IV")[0]?.id, "sony-a7-iv");
  const values = { host: "h", port: 2121, user: "u", password: "p", code: "123456", secure: "Off", secureNikon: "Off", app: "App" };
  for (const f of Object.values(catalog.FAMILIES)) {
    for (const s of f.steps) assert.ok(!/\{[a-zA-Z]+\}/.test(catalog.fillStep(s.body, values)), `${f.id}: no unfilled {placeholder}`);
  }
});

// ---------- AR pose stabiliser ----------
test("AR: still page barely moves, moving page follows", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const run = (motion, glide) => {
    const tr = new pose.StabilizedPoseTracker();
    const gl = new pose.PoseGlide();
    const goal = new THREE.Matrix4(), shown = new THREE.Matrix4(), raw = new THREE.Matrix4();
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    let next = 0, first = true, prev = null;
    const jerk = [], err = [];
    for (let f = 0; f < 600; f++) {
      const t = f * (1000 / 60);
      const m = motion(t / 1000);
      if (t >= next) {
        next += 1000 / 15;
        raw.compose(new THREE.Vector3(m + rnd() * 6, 300 + rnd() * 6, -2000), new THREE.Quaternion(), new THREE.Vector3(1000, 1000, 1000));
        tr.update(raw, t, goal);
        if (first) (gl.snap(goal, shown), (first = false));
      }
      if (glide) gl.step(goal, 1 / 60, shown);
      else shown.copy(goal);
      if (f < 120) continue;
      shown.decompose(p, q, s);
      err.push(Math.abs(p.x - m));
      if (prev !== null) jerk.push(Math.abs(p.x - prev));
      prev = p.x;
    }
    const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    return { jerk: avg(jerk), err: avg(err) };
  };
  const still = (t) => 0 * t;
  const before = run(still, false), after = run(still, true);
  assert.ok(after.jerk < before.jerk / 3, `still jerk ${after.jerk.toFixed(3)} vs ${before.jerk.toFixed(3)}`);
  const moving = run((t) => 150 * Math.sin(t * 2), true);
  assert.ok(moving.err < 30, `moving page within 3% of its width (${moving.err.toFixed(1)})`);
  const h = new pose.Hysteresis();
  assert.equal(h.update(1, 0), true);
  assert.equal(h.update(0, 100), true, "brief loss keeps the video on");
  assert.equal(h.update(0, 600), false, "a real loss hides it");
});

// ---------- AR video rules + MP4 reader ----------
test("AR videos: HD 720p by default, Full HD 1080p when chosen, lighter for long clips", () => {
  assert.equal(rules.videoTargetFor(120).maxShortSide, 720);
  assert.equal(rules.videoTargetFor(181).maxShortSide, 720);
  assert.ok(rules.videoTargetFor(400).bitrate < rules.videoTargetFor(60).bitrate);
  assert.equal(rules.videoTargetFor(120, "full_hd").maxShortSide, 1080);
  assert.equal(rules.videoTargetFor(400, "full_hd").maxShortSide, 1080);
  assert.ok(rules.videoTargetFor(400, "full_hd").bitrate < rules.videoTargetFor(60, "full_hd").bitrate);
  assert.ok(rules.videoTargetFor(60, "full_hd").bitrate <= rules.AR_VIDEO.maxBitrate);
});

test("MP4 header reader: size, length, codec; header at start or end", () => {
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
  const box = (type, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([u32(body.length + 8), Buffer.from(type, "latin1"), body]); };
  const full = () => Buffer.alloc(4);
  const moov = (w, h, codec, secs) =>
    box("moov",
      box("mvhd", full(), u32(0), u32(0), u32(1000), u32(secs * 1000), Buffer.alloc(80)),
      box("trak", box("mdia", box("hdlr", full(), u32(0), Buffer.from("soun"), Buffer.alloc(12)))),
      box("trak",
        box("tkhd", full(), u32(0), u32(0), u32(1), u32(0), u32(0), Buffer.alloc(16), Buffer.alloc(36), u32(w * 65536), u32(h * 65536)),
        box("mdia", box("hdlr", full(), u32(0), Buffer.from("vide"), Buffer.alloc(12)), box("minf", box("stbl", box("stsd", full(), u32(1), box(codec, Buffer.alloc(78))))))));
  const mdat = box("mdat", Buffer.alloc(100_000));
  const start = mp4.mp4InfoFromChunk(new Uint8Array(Buffer.concat([moov(1920, 1080, "avc1", 90), mdat])));
  assert.deepEqual(start, { width: 1920, height: 1080, durationSec: 90, codec: "avc1" });
  const endFile = Buffer.concat([mdat, moov(1080, 1920, "hvc1", 30)]);
  const end = mp4.mp4InfoFromChunk(new Uint8Array(endFile.subarray(50_000)));
  assert.deepEqual(end, { width: 1080, height: 1920, durationSec: 30, codec: "hvc1" });
  assert.equal(mp4.mp4InfoFromChunk(new Uint8Array(Buffer.from("no video here"))), null);
});

test("super admin plan edits apply everywhere and reset cleanly", () => {
  const base = { ...plan("essential_12m") };
  billing.applyPlanCatalog([
    { id: "essential_12m", label: "Starter", priceInr: 19999, baseGb: 250, cameras: 3, arAlbumsPerYear: null, customDomain: true, whiteLabelPwa: false, bestFor: "New studios", active: true },
    { id: "signature_12m", label: "Signature", priceInr: 89999, baseGb: 2000, cameras: 10, arAlbumsPerYear: null, customDomain: true, whiteLabelPwa: true, bestFor: "", active: false },
    { id: "luxury_12m", label: "Relaunched", priceInr: 59990, baseGb: 1000, cameras: 6, arAlbumsPerYear: null, customDomain: true, whiteLabelPwa: true, bestFor: "", active: true },
  ]);
  assert.equal(plan("essential_12m").priceInr, 19999);
  assert.equal(billing.cameraLimit("essential_12m"), 3, "limits follow the edit");
  assert.equal(billing.entitlements("essential_12m").customDomain, false, "own domains stay off even if a saved edit says otherwise");
  assert.equal(billing.entitlements("essential_12m").teamLogins, 3, "an edit without logins keeps the built-in number");
  assert.deepEqual(billing.CURRENT_PLANS.map((p) => p.id), ["essential_12m", "professional_12m", "luxury_12m"], "off-sale plans leave the list and explicitly reactivated plans return");
  assert.ok(plan("signature_12m").legacy, "off-sale plan still known for studios on it");
  assert.equal(plan("luxury_12m").priceInr, 59990, "catalog supports relaunching an older plan; paid versions are preserved on the server");
  billing.applyPlanCatalog([]);
  assert.deepEqual({ ...plan("essential_12m") }, base, "empty catalog restores built-ins");
  assert.equal(billing.CURRENT_PLANS.length, 3);
});

test("discounts: best saving wins, scope respected, never free", () => {
  const d = (id, o) => ({ id, label: id, percentOff: null, amountOffInr: null, appliesTo: "all", tenantId: null, endsAt: null, ...o });
  const list = [d("pct", { percentOff: 10 }), d("flat", { amountOffInr: 3000 }), d("storage", { percentOff: 50, appliesTo: "storage" })];
  assert.equal(billing.bestDiscount(24999, list, "plans").discount.id, "flat", "₹3,000 beats 10% of ₹24,999");
  assert.equal(billing.bestDiscount(44999, list, "plans").discount.id, "pct", "10% of ₹44,999 beats ₹3,000");
  assert.equal(billing.bestDiscount(44999, list, "plans").offInr, 4500);
  assert.equal(billing.bestDiscount(11249, list, "storage").discount.id, "storage", "storage-only offer applies to storage");
  assert.equal(billing.bestDiscount(2000, [d("big", { amountOffInr: 5000 })], "plans").offInr, 1999, "the order never drops below ₹1");
  assert.equal(billing.bestDiscount(5000, [d("s", { percentOff: 50, appliesTo: "storage" })], "plans"), null);
  assert.equal(billing.purchaseScope("addon"), "storage");
  assert.equal(billing.purchaseScope("renewal"), "plans");
  assert.equal(billing.discountText({ percentOff: 12.5, amountOffInr: null }), "12.5% off");
});

const qr = await import("../lib/qr-links.ts");
test("QR scans: every ShotHut code opens here, anything else is refused", () => {
  const id = "3f2b8c1e-9a4d-4e7b-8c21-5d6e7f809a1b";
  assert.equal(qr.ourQrPath(`https://shothut.in/v/${id}`), `/v/${id}`);
  assert.equal(qr.ourQrPath(id), `/v/${id}`, "bare album id");
  assert.equal(qr.ourQrPath("https://photos.mehtastudio.in/gallery/ananya-rohan-8f3a2b9c1d/"), "/gallery/ananya-rohan-8f3a2b9c1d", "studio's own domain, trailing slash");
  assert.equal(qr.ourQrPath(`https://mehta.shothut.in/gallery/ananya-rohan-8f3a2b?p=${id}`), `/gallery/ananya-rohan-8f3a2b?p=${id}`, "deep link to one photo");
  assert.equal(qr.ourQrPath("https://shothut.in/gallery/x-1a2b3c?p=javascript:alert(1)"), "/gallery/x-1a2b3c", "bad photo param dropped");
  assert.equal(qr.ourQrPath("https://shothut.in/s/ab12cd34"), "/s/ab12cd34");
  assert.equal(qr.ourQrPath("https://shothut.in/s/mehta-studio/e/ananya-rohan-8f3a2b"), "/s/mehta-studio/e/ananya-rohan-8f3a2b");
  assert.equal(qr.ourQrPath(`https://shothut.in/d/${id}`), `/d/${id}`);
  assert.equal(qr.ourQrPath("https://shothut.in/e/ananya-rohan-8f3a2b"), "/e/ananya-rohan-8f3a2b");
  for (const bad of ["https://evil.example/login", "javascript:alert(1)", "https://shothut.in/studio", "https://shothut.in/gallery/../studio", "WIFI:S:venue;T:WPA;P:x;;", "hello"]) {
    assert.equal(qr.ourQrPath(bad), null, bad);
  }
});

console.log("\nAll logic checks passed.");
