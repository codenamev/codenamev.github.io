// Turn on the eyes. A corner bot that, once woken, lets you browse the page by looking:
// a pool of light follows your gaze, links open when you hold your gaze on them, and the
// page scrolls when you look toward an edge. Face tracking runs in the browser; no video
// or gaze data leaves the device. Without a camera, the pointer stands in for gaze.

const VENDOR = "/assets/eyes/vendor/";
const root = document.documentElement;
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const hero = () => window.codenamevHero;

const LINES = Object.fromEntries(["hello", "askCamera", "blocked", "follow", "retry", "ready", "noCamera", "broken", "readyPointer", "welcomeBack", "off", "goodnight", "peek"].map((k) => [k, k]));

const DWELL_MS = { camera: 1500, pointer: 1600 }; // after the gaze settles
const SETTLE_MS = 300;
const CORNER_MS = 600; // calibration: how long the light rests at each corner of the bolt
const SNAP_PX = { camera: 80, pointer: 14 };
const SCROLL_MAX = 900; // px per second

// ---------- The bot ----------

const BOLT = "125,0 40,300 95,285 75,600 165,240 110,258 185,0";
const BOT_SVG = `
<svg viewBox="0 0 200 200" aria-hidden="true">
  <defs>
    <linearGradient id="eb-head" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c2c2c"/><stop offset="1" stop-color="#060606"/></linearGradient>
    <filter id="eb-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>
  <g class="bot">
    <g class="antenna" transform="translate(92.5 9) scale(.1 .075)">
      <polygon class="glow-off" points="${BOLT}" fill="#5a5a52"/>
      <g class="glow-on" filter="url(#eb-glow)"><polygon points="${BOLT}" fill="#ffe11a"/><polygon points="110,258 95,285 75,600 165,240" fill="#f2c200"/></g>
    </g>
    <circle cx="100" cy="114" r="68" fill="url(#eb-head)" stroke="#3a3a3a" stroke-width="1.5"/>
    <rect x="48" y="77" width="104" height="66" rx="28" fill="#000" stroke="#1f1f1f" stroke-width="2"/>
    <path class="lid" d="M66 108 Q78 116 90 108 M110 108 Q122 116 134 108" fill="none" stroke="#6a6a64" stroke-width="3" stroke-linecap="round"/>
    <g class="eye" filter="url(#eb-glow)">
      <rect x="65" y="93" width="26" height="30" rx="12" fill="#ffe11a"/>
      <rect x="109" y="93" width="26" height="30" rx="12" fill="#ffe11a"/>
    </g>
    <g class="eye"><g class="pupil"><circle cx="78" cy="108" r="6" fill="#000"/><circle cx="122" cy="108" r="6" fill="#000"/></g></g>
    <ellipse class="glow-off" cx="100" cy="133" rx="3.5" ry="3" fill="none" stroke="#4a4a44" stroke-width="2"/>
    <ellipse class="glow-on mouth" filter="url(#eb-glow)" cx="100" cy="133" rx="5" ry="6" fill="#000" stroke="#ffe11a" stroke-width="2.2"/>
  </g>
</svg>`;

function el(tag, attrs = {}, html = "") {
  const node = document.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
  node.innerHTML = html;
  return node;
}

const bot = el("button", { class: "eyes-bot", type: "button", "aria-label": "Turn on the eyes: browse this page by looking" }, BOT_SVG);
const controls = el("div", { class: "eyes-controls" }, `
  <button type="button" class="eyes-recal">Recalibrate</button>
  <button type="button" class="eyes-mute">Mute</button>
  <button type="button" class="eyes-off">Turn off</button>`);
const light = el("div", { class: "eyes-light", "aria-hidden": "true" });
const fx = el("canvas", { class: "eyes-fx", "aria-hidden": "true" });
const waveTop = el("div", { class: "eyes-wave top", "aria-hidden": "true" });
const waveBottom = el("div", { class: "eyes-wave bottom", "aria-hidden": "true" });
const cone = document.createElementNS("http://www.w3.org/2000/svg", "svg");
cone.setAttribute("class", "eyes-cone");
cone.setAttribute("aria-hidden", "true");
cone.innerHTML = `<defs><radialGradient id="eb-beam" gradientUnits="userSpaceOnUse" r="1"><stop offset="0" stop-color="#ffe11a" stop-opacity=".22"/><stop offset="1" stop-color="#ffe11a" stop-opacity="0"/></radialGradient><filter id="eb-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="14"/></filter></defs><polygon fill="url(#eb-beam)" filter="url(#eb-soft)"/>`;
const caption = el("p", { class: "eyes-caption", "aria-live": "polite" });
const choices = el("div", { class: "eyes-choices" });
const video = el("video", { class: "eyes-video", playsinline: "", muted: "", "aria-hidden": "true" });
video.muted = true;
document.body.append(light, fx, waveTop, waveBottom, cone, caption, choices, controls, bot, video);
const pupil = bot.querySelector(".pupil");

// ---------- Speech: pre-recorded clips, with the words lit as they're spoken ----------
// The clips and their word timings come from tools/voice.py (see src/eyes-lines.json).

const VOICE = "/assets/eyes/voice/";
let voice = null;
fetch(VOICE + "voice.json").then((r) => r.json()).then((v) => { voice = v; }).catch(() => {});
const clip = new Audio();
clip.preload = "auto";
let muted = localStorage.getItem("eyes-muted") === "1";
let speechToken = 0;
const muteButton = controls.querySelector(".eyes-mute");
muteButton.textContent = muted ? "Unmute" : "Mute";

function placeCone() {
  const c = caption.getBoundingClientRect(), b = bot.getBoundingClientRect();
  const apex = [b.left + b.width * 0.5, b.top + b.height * 0.52];
  const pad = 14;
  const L = c.left - pad, T = c.top - pad, R = c.right + pad, B = c.bottom + pad;
  cone.querySelector("polygon").setAttribute("points", `${apex} ${R},${T} ${L},${T} ${L},${B}`);
  const g = cone.querySelector("radialGradient");
  g.setAttribute("cx", apex[0]); g.setAttribute("cy", apex[1]);
  g.setAttribute("r", Math.hypot(apex[0] - L, apex[1] - T));
}

function say(key) {
  const token = ++speechToken;
  const line = voice?.lines?.[key];
  clip.pause();
  if (!line) return Promise.resolve();
  const words = line.words.length ? line.words : line.text.split(" ").map((text, i) => ({ text, start: i * 0.3 }));
  const duration = line.duration || words.length * 0.3 + 0.3;
  caption.innerHTML = words.map((w) => `<span>${w.text}</span>`).join(" ");
  const spans = [...caption.children];
  root.classList.add("eyes-speaking");
  bot.classList.add("talking");
  placeCone();

  // The clip's own clock drives the words. Muted, or if the clip can't play, a timer keeps the same beat.
  let audible = !muted;
  if (audible) {
    clip.src = VOICE + line.src;
    clip.currentTime = 0;
    clip.play().catch(() => { audible = false; });
  }
  const began = performance.now();
  return new Promise((resolve) => {
    const step = () => {
      if (token !== speechToken) return resolve();
      const t = audible && !clip.paused ? clip.currentTime : (performance.now() - began) / 1000;
      spans.forEach((s, i) => s.classList.toggle("on", words[i].start <= t + 0.05));
      if (t < duration && (performance.now() - began) / 1000 < duration + 2) return requestAnimationFrame(step);
      spans.forEach((s) => s.classList.add("on"));
      bot.classList.remove("talking");
      setTimeout(() => { if (token === speechToken) root.classList.remove("eyes-speaking"); }, 1600);
      resolve();
    };
    requestAnimationFrame(step);
  });
}

// A quiet caption, no voice: for nudges that shouldn't make a sound.
const QUIET = { peek: "Click me to pick up where you left off." };
function showCaption(key, ms) {
  const token = ++speechToken;
  caption.innerHTML = QUIET[key].split(" ").map((w) => `<span class="on">${w}</span>`).join(" ");
  root.classList.add("eyes-speaking");
  placeCone();
  setTimeout(() => { if (token === speechToken) root.classList.remove("eyes-speaking"); }, ms);
}

// ---------- Effects: sparks, crackle, strikes ----------

const fctx = fx.getContext("2d");
let sparks = [], bolts = [];
function sizeFx() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  fx.width = innerWidth * dpr; fx.height = innerHeight * dpr;
  fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
sizeFx();
addEventListener("resize", sizeFx);

function burst(x, y, count, spread = 1.6) {
  if (reduced) return;
  for (let i = 0; i < count; i++) {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * spread, v = 2 + Math.random() * 6;
    sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, decay: 0.012 + Math.random() * 0.02 });
  }
}

function jagged(x1, y1, x2, y2, segs = 9, jitter = 18) {
  const pts = [[x1, y1]], len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
  for (let i = 1; i < segs; i++) {
    const t = i / segs, off = (Math.random() - 0.5) * jitter * 2 * Math.sin(Math.PI * t);
    pts.push([x1 + (x2 - x1) * t + nx * off, y1 + (y2 - y1) * t + ny * off]);
  }
  pts.push([x2, y2]);
  return pts;
}

function strikeAt(x, y, fromY) {
  if (reduced) return;
  bolts.push({ pts: jagged(x + (Math.random() - 0.5) * 40, fromY, x, y, 10, 22), born: performance.now() });
  burst(x, y, 26, 1.2);
}

// The calibration target: a crisp dot to lock onto inside the soft light. Its ring tightens
// while the light pauses at a corner, as a cue to hold your gaze there.
function drawTarget(now) {
  const holding = !calib || now < calib.begin || pathHolding(calib.path, now - calib.begin);
  ringR += ((holding ? 9 : 17) - ringR) * 0.18;
  const pulse = reduced ? 0 : Math.sin(now / 140) * (holding ? 0.8 : 1.6);
  const { x, y } = view;
  // A dark backing and black outlines keep it readable on any background, yellow text included.
  const back = fctx.createRadialGradient(x, y, 0, x, y, ringR + 14);
  back.addColorStop(0, "rgba(0, 0, 0, 0.85)");
  back.addColorStop(0.7, "rgba(0, 0, 0, 0.6)");
  back.addColorStop(1, "rgba(0, 0, 0, 0)");
  fctx.fillStyle = back;
  fctx.beginPath(); fctx.arc(x, y, ringR + 14, 0, Math.PI * 2); fctx.fill();
  fctx.lineWidth = 4;
  fctx.strokeStyle = "rgba(0, 0, 0, 0.9)";
  fctx.beginPath(); fctx.arc(x, y, ringR + pulse, 0, Math.PI * 2); fctx.stroke();
  fctx.beginPath(); fctx.arc(x, y, 6.5, 0, Math.PI * 2); fctx.stroke();
  fctx.save();
  fctx.shadowColor = "rgba(255, 225, 26, 0.9)";
  fctx.shadowBlur = 14;
  fctx.lineWidth = 1.6;
  fctx.strokeStyle = `rgba(255, 225, 26, ${holding ? 0.95 : 0.6})`;
  fctx.beginPath(); fctx.arc(x, y, ringR + pulse, 0, Math.PI * 2); fctx.stroke();
  fctx.fillStyle = "#fffbe6";
  fctx.beginPath(); fctx.arc(x, y, 5, 0, Math.PI * 2); fctx.fill();
  fctx.restore();
  fctx.fillStyle = "#000";
  fctx.beginPath(); fctx.arc(x, y, 1.6, 0, Math.PI * 2); fctx.fill();
}
let ringR = 17;

function drawFx(dt, now) {
  fctx.clearRect(0, 0, innerWidth, innerHeight);
  if (state === "calibrating") drawTarget(now);
  if (!reduced && view.charge > 0.02 && state === "browsing") {
    // Static gathering around the rim of the light as the charge builds.
    const n = Math.ceil(view.charge * 6), rr = view.r * 0.36;
    fctx.lineWidth = 1.3;
    fctx.strokeStyle = `rgba(255, 236, 120, ${0.25 + 0.65 * view.charge})`;
    for (let i = 0; i < n; i++) {
      const a0 = Math.random() * Math.PI * 2, span = 0.35 + Math.random() * 0.5;
      fctx.beginPath();
      for (let k = 0; k <= 5; k++) {
        const a = a0 + (span * k) / 5, j = rr + (Math.random() - 0.5) * 10 * view.charge;
        const px = view.x + Math.cos(a) * j, py = view.y + Math.sin(a) * j;
        k ? fctx.lineTo(px, py) : fctx.moveTo(px, py);
      }
      fctx.stroke();
    }
  }
  bolts = bolts.filter((b) => now - b.born < 280);
  for (const b of bolts) {
    const t = (now - b.born) / 280;
    fctx.save();
    fctx.shadowColor = "rgba(255, 225, 26, 0.9)";
    fctx.shadowBlur = 18;
    [[3.2, `rgba(255, 225, 26, ${1 - t})`], [1.4, `rgba(255, 252, 230, ${1 - t})`]].forEach(([w, c]) => {
      fctx.lineWidth = w; fctx.strokeStyle = c; fctx.beginPath();
      b.pts.forEach(([px, py], i) => (i ? fctx.lineTo(px, py) : fctx.moveTo(px, py)));
      fctx.stroke();
    });
    fctx.restore();
  }
  sparks = sparks.filter((p) => p.life > 0);
  fctx.lineWidth = 1.6;
  for (const p of sparks) {
    const px = p.x, py = p.y, k = dt / 16.7;
    p.vy += 0.14 * k; p.vx *= 0.985; p.x += p.vx * k; p.y += p.vy * k; p.life -= p.decay * k;
    fctx.strokeStyle = `rgba(255, ${(200 + 40 * p.life) | 0}, ${(60 * p.life) | 0}, ${p.life})`;
    fctx.beginPath(); fctx.moveTo(px, py); fctx.lineTo(p.x, p.y); fctx.stroke();
  }
}

// ---------- Gaze from the camera ----------

let landmarker = null, stream = null, lastVideoTime = -1;

async function startCamera() {
  stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
  video.srcObject = stream;
  await video.play();
}

async function loadTracker() {
  if (landmarker) return landmarker;
  const { FaceLandmarker, FilesetResolver } = await import(VENDOR + "vision_bundle.mjs");
  const fileset = await FilesetResolver.forVisionTasks(VENDOR + "wasm");
  const options = (delegate) => ({
    baseOptions: { modelAssetPath: VENDOR + "face_landmarker.task", delegate },
    runningMode: "VIDEO", numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true,
  });
  try { landmarker = await FaceLandmarker.createFromOptions(fileset, options("GPU")); }
  catch { landmarker = await FaceLandmarker.createFromOptions(fileset, options("CPU")); }
  return landmarker;
}

function stopCamera() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  video.srcObject = null;
}

// Where the irises sit within each eye, plus head pose, as numbers a regression can map to the screen.
function readFace(now) {
  if (!landmarker || video.readyState < 2 || video.currentTime === lastVideoTime) return undefined;
  lastVideoTime = video.currentTime;
  const res = landmarker.detectForVideo(video, now);
  const lm = res.faceLandmarks?.[0];
  if (!lm) return null;
  const bs = {};
  res.faceBlendshapes?.[0]?.categories.forEach((c) => { bs[c.categoryName] = c.score; });

  // Corners given left-to-right in the image, so both eyes measure the same direction.
  const eye = (a, b, top, bottom, iris) => {
    const p = lm[a], q = lm[b], c = lm[iris];
    const ax = q.x - p.x, ay = q.y - p.y, w = Math.hypot(ax, ay) || 1e-6;
    const ux = ax / w, uy = ay / w;
    const mx = (lm[top].x + lm[bottom].x) / 2, my = (lm[top].y + lm[bottom].y) / 2;
    return [((c.x - p.x) * ux + (c.y - p.y) * uy) / w, ((c.x - mx) * -uy + (c.y - my) * ux) / w];
  };
  const [u1, v1] = eye(33, 133, 159, 145, 468);
  const [u2, v2] = eye(362, 263, 386, 374, 473);
  const u = (u1 + u2) / 2, v = (v1 + v2) / 2;
  const lookH = (bs.eyeLookOutLeft || 0) + (bs.eyeLookInRight || 0) - (bs.eyeLookInLeft || 0) - (bs.eyeLookOutRight || 0);
  const lookV = (bs.eyeLookUpLeft || 0) + (bs.eyeLookUpRight || 0) - (bs.eyeLookDownLeft || 0) - (bs.eyeLookDownRight || 0);
  const m = res.facialTransformationMatrixes?.[0]?.data;
  const pose = m ? [m[8], m[9], m[12] / 10, m[13] / 10, m[14] / 10] : [0, 0, lm[1].x, lm[1].y, 0];
  return {
    blink: Math.min(bs.eyeBlinkLeft || 0, bs.eyeBlinkRight || 0),
    f: [u, v, lookH, lookV, ...pose, u * u, v * v, u * v, u * pose[0], v * pose[1]],
  };
}

// Ridge regression from face features to a screen coordinate. Returns plain numbers so a
// calibration can be kept in localStorage and reused for a while.
function fitRidge(X, y, lambda = 0.5) {
  const n = X.length, d = X[0].length;
  const mean = Array(d).fill(0), sd = Array(d).fill(0);
  X.forEach((r) => r.forEach((v, j) => (mean[j] += v / n)));
  X.forEach((r) => r.forEach((v, j) => (sd[j] += (v - mean[j]) ** 2 / n)));
  sd.forEach((v, j) => (sd[j] = Math.sqrt(v) || 1));
  const Z = X.map((r) => r.map((v, j) => (v - mean[j]) / sd[j]));
  const ym = y.reduce((a, b) => a + b, 0) / n;
  const A = Array.from({ length: d }, (_, i) => Array.from({ length: d }, (_, j) => Z.reduce((s, r) => s + r[i] * r[j], 0) + (i === j ? lambda * n * 0.01 : 0)));
  const b = Array.from({ length: d }, (_, i) => Z.reduce((s, r, k) => s + r[i] * (y[k] - ym), 0));
  for (let i = 0; i < d; i++) { // Gaussian elimination with partial pivoting
    let p = i;
    for (let k = i + 1; k < d; k++) if (Math.abs(A[k][i]) > Math.abs(A[p][i])) p = k;
    [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
    for (let k = i + 1; k < d; k++) {
      const f = A[k][i] / A[i][i];
      for (let j = i; j < d; j++) A[k][j] -= f * A[i][j];
      b[k] -= f * b[i];
    }
  }
  const w = Array(d).fill(0);
  for (let i = d - 1; i >= 0; i--) w[i] = (b[i] - A[i].slice(i + 1).reduce((s, a, k) => s + a * w[i + 1 + k], 0)) / A[i][i];
  return { w, mean, sd, ym };
}

const predict = ({ w, mean, sd, ym }, f) => ym + f.reduce((s, v, j) => s + w[j] * (v - mean[j]) / sd[j], 0);

// One Euro filter: smooth when the gaze rests, responsive when it jumps.
function oneEuro(minCutoff, beta) {
  let x = null, dx = 0, t0 = 0;
  const alpha = (cutoff, dt) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
  return (value, t) => {
    if (x === null) { x = value; t0 = t; return x; }
    const dt = Math.max(1e-3, (t - t0) / 1000); t0 = t;
    const d = (value - x) / dt;
    dx += alpha(1, dt) * (d - dx);
    x += alpha(minCutoff + beta * Math.abs(dx), dt) * (value - x);
    return x;
  };
}

// ---------- Remembering a calibration ----------
// Only the fitted numbers are kept, on this device, for half an hour. Never video or gaze.

const CAL_KEY = "eyes-calibration";
const CAL_TTL = 30 * 60 * 1000;

function saveCalibration() {
  if (model) localStorage.setItem(CAL_KEY, JSON.stringify({ ...model, at: Date.now(), W: innerWidth, H: innerHeight }));
}

function loadCalibration() {
  try {
    const c = JSON.parse(localStorage.getItem(CAL_KEY));
    if (!c || Date.now() - c.at > CAL_TTL) return null;
    if (Math.abs(c.W - innerWidth) / c.W > 0.15 || Math.abs(c.H - innerHeight) / c.H > 0.15) return null;
    return c;
  } catch { return null; }
}

// ---------- State ----------

// off | waking | choosing | asking | calibrating | anchoring | browsing
let state = "off";
let mode = "camera"; // camera | pointer
let model = null; // { x, y: ridge fits, dx, dy: drift correction }
let filterX, filterY;
const gaze = { x: innerWidth / 2, y: innerHeight / 2, valid: false, lastSeen: 0, closedSince: 0, blinkUntil: 0 };
const view = { x: innerWidth / 2, y: innerHeight / 2, r: 260, dark: 0.9, tint: 0, charge: 0 };
const pointer = { x: innerWidth / 2, y: innerHeight / 2 };
let target = null, targetSince = 0, spent = null, cooldownUntil = 0, holdScrollUntil = 0;
let scroll = { v: 0, zone: 0, zoneTime: 0, carry: 0 };
let calib = null, anchor = null, spot = null;
let lastRipple = { t: 0, x: 0, y: 0 };
let neon = null;
let frame = null, lastFrame = 0;

addEventListener("pointermove", (e) => { pointer.x = e.clientX; pointer.y = e.clientY; });

function resetFilters() {
  const camera = mode === "camera";
  filterX = oneEuro(camera ? 0.45 : 3, camera ? 0.004 : 0.02);
  filterY = oneEuro(camera ? 0.45 : 3, camera ? 0.004 : 0.02);
}

// ---------- Calibration: follow the light along the bolt ----------

function calibrationPath() {
  const pts = BOLT.split(" ").map((p) => p.split(",").map(Number));
  pts.push(pts[0]);
  const W = innerWidth, H = innerHeight;
  const mapped = pts.map(([x, y]) => [W * (0.08 + ((x - 40) / 145) * 0.84), H * (0.1 + (y / 600) * 0.8)]);
  const legs = [];
  let total = 0;
  for (let i = 1; i < mapped.length; i++) {
    const len = Math.hypot(mapped[i][0] - mapped[i - 1][0], mapped[i][1] - mapped[i - 1][1]);
    const dur = CORNER_MS + (len / Math.hypot(W, H)) * 2600; // a pause at each corner, then the move
    legs.push({ a: mapped[i - 1], b: mapped[i], start: total, dur });
    total += dur;
  }
  return { legs, total, start: mapped[0] };
}

function pathHolding(path, t) {
  if (t <= 0 || t >= path.total) return true;
  const leg = path.legs.find((l) => t < l.start + l.dur);
  return t - leg.start < CORNER_MS;
}

function pathAt(path, t) {
  if (t <= 0) return path.start;
  const leg = path.legs.find((l) => t < l.start + l.dur) || path.legs[path.legs.length - 1];
  const k = Math.min(1, Math.max(0, (t - leg.start - CORNER_MS) / (leg.dur - CORNER_MS)));
  const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
  return [leg.a[0] + (leg.b[0] - leg.a[0]) * e, leg.a[1] + (leg.b[1] - leg.a[1]) * e];
}

function calibrate() {
  return new Promise((resolve) => {
    const path = calibrationPath();
    calib = { path, begin: performance.now() + 900, samples: [], done: resolve };
    view.x = path.start[0]; view.y = path.start[1];
  });
}

function finishCalibration() {
  const { samples, done } = calib;
  calib = null;
  if (samples.length < 40) return done(false);
  const X = samples.map((s) => s.f);
  const mx = fitRidge(X, samples.map((s) => s.x)), my = fitRidge(X, samples.map((s) => s.y));
  const err = Math.sqrt(samples.reduce((s, p) => s + (predict(mx, p.f) - p.x) ** 2 + (predict(my, p.f) - p.y) ** 2, 0) / samples.length);
  if (err > Math.hypot(innerWidth, innerHeight) * 0.3) return done(false);
  model = { x: mx, y: my, dx: 0, dy: 0 };
  saveCalibration();
  resetFilters();
  done(true);
}

// "Look at me": when coming back, one glance at the bot corrects any drift since calibrating.
function botCenter() {
  const r = bot.getBoundingClientRect();
  return [r.left + r.width / 2, r.top + r.height * 0.55];
}

function finishAnchor() {
  const { samples, done } = anchor;
  anchor = null;
  // Only a tight cluster counts as "looking at me"; otherwise leave the calibration alone.
  if (samples.length >= 10) {
    const median = (v) => [...v].sort((p, q) => p - q)[v.length >> 1];
    const xs = samples.map((p) => p[0]), ys = samples.map((p) => p[1]);
    const mx = median(xs), my = median(ys);
    const spread = median(samples.map(([x, y]) => Math.hypot(x - mx, y - my)));
    const diag = Math.hypot(innerWidth, innerHeight);
    const [bx, by] = botCenter();
    const shift = Math.hypot(bx - mx, by - my);
    if (spread < diag * 0.06 && shift < diag * 0.2) {
      model.dx += bx - mx;
      model.dy += by - my;
      saveCalibration();
    }
  }
  done();
}

// ---------- Targets, dwell and actions ----------

const TARGETS = "a[href], summary, .eyes-controls button, .hero-strike";

function nearestTarget(x, y) {
  const snap = SNAP_PX[mode];
  let best = null, bestD = Infinity;
  document.querySelectorAll(TARGETS).forEach((node) => {
    if (node.closest(".eyes-choices")) return; // those need a real click
    const r = node.getBoundingClientRect();
    if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) return;
    const cx = Math.max(r.left, Math.min(x, r.right)), cy = Math.max(r.top, Math.min(y, r.bottom));
    let d = Math.hypot(x - cx, y - cy);
    if (node === target) d -= 20; // stickiness, so a resting gaze doesn't flip between neighbors
    if (d < snap && d < bestD) { best = { node, x: cx, y: cy, rect: r }; bestD = d; }
  });
  return best;
}

function linkLabel(node) {
  return (node.querySelector(".post-title, h3, strong")?.textContent || node.textContent).trim().replace(/\s+/g, " ").slice(0, 40);
}

// Links open in this tab. Browsers only allow a new tab when a real click or keypress asks
// for one, and a gaze isn't either. So the eyes doze first (camera off, lights on), and when
// Back brings you here again, the bot is waiting with one-click "welcome back".
function openLink(node) {
  sessionStorage.setItem("eyes-left", "1");
  sleep(null);
  setTimeout(() => { location.href = node.href; }, reduced ? 0 : 260);
}

function activate(node) {
  if (node.matches(".hero-strike")) return hero()?.strike();
  if (node.matches(".eyes-controls button, summary")) return node.click();
  const href = node.getAttribute("href");
  if (href.startsWith("#")) {
    holdScrollUntil = performance.now() + 1500; // let the jump finish before edge scrolling resumes
    scroll.v = 0;
    document.querySelector(href)?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
    return;
  }
  openLink(node);
}

function setTarget(node) {
  if (target === node) return;
  target?.classList.remove("eyes-target");
  target = node;
  targetSince = performance.now();
  target?.classList.add("eyes-target");
  view.charge = 0;
}

// ---------- Choices, under the caption ----------

let choiceResolve = null;
function showChoices(items) {
  hideChoices();
  choices.innerHTML = items.map((c) => c.href
    ? `<a class="${c.primary ? "primary" : ""}" data-id="${c.id}" href="${c.href}" target="_blank" rel="noopener">${c.label}</a>`
    : `<button type="button" class="${c.primary ? "primary" : ""}" data-id="${c.id}">${c.label}</button>`).join("");
  root.classList.add("eyes-choosing");
  placeCone();
  return new Promise((resolve) => { choiceResolve = resolve; });
}

function hideChoices(id = null) {
  root.classList.remove("eyes-choosing");
  const resolve = choiceResolve;
  choiceResolve = null;
  resolve?.(id);
}

choices.addEventListener("click", (e) => {
  const pick = e.target.closest("[data-id]");
  if (pick) hideChoices(pick.dataset.id);
});

// Where the browser shows its camera prompt, so the light can point there.
function promptSpot() {
  if (matchMedia("(pointer: coarse)").matches) return [innerWidth / 2, innerHeight * 0.45];
  const ua = navigator.userAgent;
  const safari = /Safari/.test(ua) && !/Chrome|Chromium|Edg|Firefox/.test(ua);
  return safari ? [innerWidth / 2, 0] : [Math.min(230, innerWidth * 0.2), 0];
}

// ---------- The frame loop ----------

function tick(now) {
  const dt = Math.min(50, now - lastFrame);
  lastFrame = now;

  // 1. Read the gaze.
  if (mode === "camera" && landmarker && stream) {
    const face = readFace(now);
    if (face === null) gaze.valid = now - gaze.lastSeen < 800 && gaze.valid;
    else if (face) {
      gaze.lastSeen = now;
      if (face.blink > 0.55) gaze.closedSince ||= now;
      else gaze.closedSince = 0;
      if (face.blink > 0.3) gaze.blinkUntil = now + 220; // closing eyes reads as looking down: hold still
      const steady = now > gaze.blinkUntil;
      if (calib && now > calib.begin && steady) {
        const [tx, ty] = pathAt(calib.path, now - calib.begin - 120); // the eyes trail the light slightly
        calib.samples.push({ f: face.f, x: tx, y: ty });
      }
      if (model && steady) {
        const rx = predict(model.x, face.f) + model.dx, ry = predict(model.y, face.f) + model.dy;
        if (anchor && now > anchor.begin) anchor.samples.push([rx, ry]);
        gaze.x = filterX(rx, now);
        gaze.y = filterY(ry, now);
        gaze.valid = true;
      }
    }
    if (gaze.closedSince && now - gaze.closedSince > 2000 && state === "browsing") return sleep(LINES.goodnight);
  } else if (mode === "pointer" && state === "browsing") {
    gaze.x = filterX(pointer.x, now);
    gaze.y = filterY(pointer.y, now);
    gaze.valid = true;
    gaze.lastSeen = now;
  }
  const away = mode === "camera" && state === "browsing" && now - gaze.lastSeen > 900;
  bot.classList.toggle("away", away);

  // 2. Asking for the camera: the light shows where the browser's prompt is.
  if (state === "asking" && spot) {
    view.x = spot[0]; view.y = spot[1]; view.r = 340; view.dark = 0.8; view.tint = 0.18;
    lookAt(spot[0], spot[1]);
  }

  // 3. Calibration: the light leads, the eyes follow.
  if (calib) {
    const t = now - calib.begin;
    const [x, y] = pathAt(calib.path, t);
    view.x = x; view.y = y; view.r = 90; view.dark = 0.97; view.tint = 0.12;
    lookAt(x, y);
    if (t > calib.path.total) finishCalibration();
  }

  // 4. Anchoring: the light rests on the bot while you look at it.
  if (anchor) {
    const [bx, by] = botCenter();
    view.x = bx; view.y = by; view.r = 130; view.dark = 0.93; view.tint = 0.3;
    lookAt(null);
    if (anchor.samples.length >= 24 || now > anchor.end) finishAnchor();
  }

  // 5. Browsing: light, dwell, scroll, and the hero.
  if (state === "browsing") {
    const W = innerWidth, H = innerHeight;
    const baseR = Math.min(260, Math.max(170, W * 0.22));
    let fxp = gaze.x, fyp = gaze.y;
    const hit = gaze.valid && !away ? nearestTarget(gaze.x, gaze.y) : null;
    if (hit) { fxp += (hit.x - fxp) * 0.7; fyp += (hit.y - fyp) * 0.7; }
    if (spent && hit?.node !== spent) spent = null; // a link opens once until you look away from it
    setTarget(hit && hit.node !== spent && now > cooldownUntil && !scroll.zone ? hit.node : null); // the edges scroll; they never click

    // Dwell builds a charge once the gaze has settled; looking away drains it.
    if (target && now - targetSince > SETTLE_MS) view.charge = Math.min(1, view.charge + dt / DWELL_MS[mode]);
    if (target && view.charge >= 1) {
      const node = target, r = node.getBoundingClientRect();
      const tx = Math.max(r.left, Math.min(view.x, r.right)), ty = Math.max(r.top, Math.min(view.y, r.bottom));
      strikeAt(tx, ty, Math.max(0, ty - view.r * 1.1));
      view.tint = 0.55;
      spent = node;
      setTarget(null);
      cooldownUntil = now + 900;
      setTimeout(() => activate(node), reduced ? 0 : 170);
    }

    const ease = 1 - Math.exp(-dt / (mode === "camera" ? 90 : 40));
    view.x += (fxp - view.x) * ease;
    view.y += (fyp - view.y) * ease;
    const wantR = away ? baseR * 0.7 : baseR * (1 - 0.38 * view.charge);
    view.r += (wantR - view.r) * (1 - Math.exp(-dt / 120));
    view.dark += ((away ? 0.96 : 0.9) - view.dark) * (1 - Math.exp(-dt / 300));
    view.tint += (0.06 + 0.2 * view.charge - view.tint) * (1 - Math.exp(-dt / 180));
    if (!target) view.charge = Math.max(0, view.charge - dt / 400);

    // Pupils follow the gaze; when a charge starts, the bot glances back at you ("this one?").
    if (view.charge > 0.15) lookAt(null); else lookAt(view.x, view.y);

    // Scrolling: look toward an edge. Speed eases in the longer you stay, and decays when you look back.
    const maxY = document.documentElement.scrollHeight - H;
    const y = gaze.y;
    const nearControls = gaze.x > W - 380 && y > H - 130; // looking at the bot or its buttons is not a request to scroll
    const inBottom = gaze.valid && !away && !nearControls && y > H * (scroll.zone === 1 ? 0.75 : 0.82) && scrollY < maxY - 1;
    const inTop = gaze.valid && !away && y < H * (scroll.zone === -1 ? 0.25 : 0.18) && scrollY > 0;
    const zone = now < holdScrollUntil ? 0 : inBottom ? 1 : inTop ? -1 : 0;
    if (zone !== scroll.zone) scroll.zoneTime = 0;
    scroll.zone = zone;
    if (zone) {
      scroll.zoneTime += dt;
      const depth = zone === 1 ? (y - H * 0.75) / (H * 0.25) : (H * 0.25 - y) / (H * 0.25);
      const ramp = Math.min(1, scroll.zoneTime / 2400) ** 2;
      const want = zone * SCROLL_MAX * (0.15 + 0.85 * ramp) * (0.35 + 0.65 * Math.max(0, Math.min(1, depth)));
      scroll.v += (want - scroll.v) * (1 - Math.exp(-dt / 200));
    } else {
      scroll.v *= Math.pow(0.5, dt / 250);
    }
    if (Math.abs(scroll.v) > 2) {
      // Browsers drop sub-pixel scrolls, so carry the remainder to the next frame.
      scroll.carry += (scroll.v * dt) / 1000;
      const whole = Math.trunc(scroll.carry);
      if (whole) { window.scrollBy({ top: whole, behavior: "instant" }); scroll.carry -= whole; }
    } else scroll.v = 0;
    const speed = Math.abs(scroll.v) / SCROLL_MAX;
    waveBottom.style.opacity = (zone === 1 ? 0.3 : 0) + (scroll.v > 0 ? speed * 0.7 : 0);
    waveTop.style.opacity = (zone === -1 ? 0.3 : 0) + (scroll.v < 0 ? speed * 0.7 : 0);

    // The hero answers: ripples where you look on the water, neon that buzzes under your gaze.
    const h = hero();
    if (h && gaze.valid && !away && h.onWater(view.x, view.y)) {
      const moved = Math.hypot(view.x - lastRipple.x, view.y - lastRipple.y);
      if ((moved > 12 && now - lastRipple.t > 110) || now - lastRipple.t > 700) {
        h.ripple(view.x, view.y, moved > 12 ? Math.min(0.6, 0.2 + moved / 90) : 0.25);
        lastRipple = { t: now, x: view.x, y: view.y };
      }
    }
    neon ||= document.querySelector(".hero h1 .last");
    if (neon) {
      const r = neon.getBoundingClientRect();
      const over = gaze.valid && !away && view.x > r.left - 20 && view.x < r.right + 20 && view.y > r.top - 20 && view.y < r.bottom + 20;
      neon.style.filter = over ? `brightness(${1.2 + Math.random() * 0.3}) drop-shadow(0 0 ${14 + Math.random() * 10}px rgba(255, 225, 26, 0.75))` : "";
    }
  }

  light.style.setProperty("--x", `${view.x}px`);
  light.style.setProperty("--y", `${view.y}px`);
  light.style.setProperty("--r", `${view.r}px`);
  light.style.setProperty("--dark", view.dark.toFixed(3));
  light.style.setProperty("--tint", view.tint.toFixed(3));
  drawFx(dt, now);

  frame = state === "off" && !sparks.length ? null : requestAnimationFrame(tick);
}

function lookAt(x, y) {
  if (x === null) { pupil.style.transform = "translate(0px, 0px) scale(1.12)"; return; }
  const r = bot.getBoundingClientRect();
  const dx = x - (r.left + r.width / 2), dy = y - (r.top + r.height / 2);
  const d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 200);
  pupil.style.transform = `translate(${(dx / d) * 5 * k}px, ${(dy / d) * 7 * k}px)`;
}

function run() {
  if (!frame) { lastFrame = performance.now(); frame = requestAnimationFrame(tick); }
}

// ---------- Blinking ----------

let blinkTimer;
function scheduleBlink() {
  clearTimeout(blinkTimer);
  blinkTimer = setTimeout(() => {
    if (state === "off") return;
    bot.classList.add("blink");
    setTimeout(() => bot.classList.remove("blink"), 130);
    scheduleBlink();
  }, 2500 + Math.random() * 3500);
}

// ---------- Waking up ----------

function antennaTip() {
  const r = bot.getBoundingClientRect();
  return [r.left + (108 / 200) * r.width, r.top + (10 / 200) * r.height];
}

async function cameraPermission() {
  try { return (await navigator.permissions.query({ name: "camera" })).state; }
  catch { return "prompt"; }
}

const fail = (name) => Object.assign(new Error(name), { name });

async function wake() {
  if (state !== "off") return;
  state = "waking";
  bot.classList.remove("dozing", "peek");
  bot.classList.add("awake");
  bot.setAttribute("aria-label", "Turn off the eyes");
  root.classList.add("eyes-on");
  burst(...antennaTip(), 42);
  scheduleBlink();
  run();

  // Calibrated recently, with the camera allowed: skip straight to "welcome back".
  const saved = localStorage.getItem("eyes-mode") === "camera" ? loadCalibration() : null;
  if (saved) return resume(saved);

  const hello = say(LINES.hello);
  if (!navigator.mediaDevices?.getUserMedia) { await hello; return usePointer(LINES.noCamera); }
  const permission = await cameraPermission();
  if (state === "off") return;
  if (permission === "denied") { await hello; return cameraBlocked(); }
  return askHowToLook(permission !== "granted"); // always ask: clicking the bot is not consent to the camera
}

// Ask before the browser does, the way video-call sites prime the camera prompt.
async function askHowToLook(prompting = true) {
  state = "choosing";
  const pick = await showChoices([
    { id: "camera", label: "Use my camera", primary: true },
    { id: "pointer", label: "Use my pointer instead" },
  ]);
  if (state !== "choosing") return;
  return pick === "camera" ? useCamera(prompting) : usePointer(null);
}

async function cameraBlocked() {
  state = "choosing";
  root.classList.remove("eyes-dark");
  say(LINES.blocked);
  const pick = await showChoices([
    { id: "retry", label: "I allowed it, try again" },
    { id: "pointer", label: "Use my pointer instead", primary: true },
  ]);
  if (state !== "choosing") return;
  return pick === "retry" ? useCamera(false) : usePointer(null);
}

async function useCamera(prompting) {
  bot.classList.add("loading");
  const tracker = loadTracker();
  tracker.catch(() => {});
  if (prompting) {
    state = "asking";
    spot = promptSpot();
    root.classList.add("eyes-dark");
    say(LINES.askCamera);
  }
  try {
    await startCamera();
  } catch (error) {
    bot.classList.remove("loading");
    spot = null;
    if (state === "off") return;
    if (error.name === "NotAllowedError") return /dismiss/i.test(error.message) ? (root.classList.remove("eyes-dark"), askHowToLook()) : cameraBlocked();
    return usePointer(/NotFound|Overconstrained|NotReadable/.test(error.name) ? LINES.noCamera : LINES.broken);
  }
  spot = null;
  try { await tracker; } catch { bot.classList.remove("loading"); return usePointer(LINES.broken); }
  bot.classList.remove("loading");
  if (state === "off") return;
  mode = "camera";
  localStorage.setItem("eyes-mode", "camera");
  try { await enterCalibration(LINES.follow); }
  catch { return state === "off" ? undefined : usePointer(LINES.broken); }
  if (state === "off") return;
  state = "browsing";
  say(LINES.ready);
}

async function usePointer(line) {
  stopCamera();
  mode = "pointer";
  localStorage.setItem("eyes-mode", "pointer");
  resetFilters();
  root.classList.add("eyes-dark");
  state = "browsing";
  await say(line || LINES.readyPointer);
}

async function enterCalibration(line) {
  state = "calibrating";
  root.classList.add("eyes-dark", "eyes-calibrating");
  view.r = 90; view.dark = 0.97;
  const path = calibrationPath();
  view.x = path.start[0]; view.y = path.start[1];
  await say(line);
  if (state === "off") return;
  let ok = await calibrate();
  if (!ok && state !== "off") { await say(LINES.retry); ok = await calibrate(); }
  root.classList.remove("eyes-calibrating");
  if (!ok && state !== "off") throw fail("CalibrationError");
}

// Coming back: the camera's already allowed and the calibration's fresh, so no prompt and no
// "follow the light". The bot says "Welcome back. Look at me", and that one glance fixes drift.
async function resume(saved) {
  mode = "camera";
  model = { x: saved.x, y: saved.y, dx: saved.dx || 0, dy: saved.dy || 0 };
  resetFilters();
  const welcome = say(LINES.welcomeBack);
  bot.classList.add("loading");
  try { await startCamera(); await loadTracker(); }
  catch (error) {
    console.warn("eyes: resume failed", error);
    bot.classList.remove("loading");
    localStorage.removeItem(CAL_KEY);
    if (state === "off") return;
    state = "off";
    return wake();
  }
  bot.classList.remove("loading");
  if (state === "off") return;
  root.classList.add("eyes-dark");
  state = "anchoring";
  await welcome;
  if (state === "off") return;
  // Clear the words away so the only thing to look at is the bot, then catch the eye.
  speechToken++;
  root.classList.remove("eyes-speaking");
  burst(...antennaTip(), 18);
  await new Promise((done) => { anchor = { begin: performance.now() + 350, end: performance.now() + 1800, samples: [], done }; });
  if (state === "off") return;
  state = "browsing";
}

// ---------- Going to sleep ----------
// The eyes doze rather than forget: while a calibration is fresh, the antenna glows to say
// one click brings them straight back.

function sleep(line) {
  if (state === "off") return;
  state = "off";
  calib = null;
  anchor = null;
  spot = null;
  stopCamera();
  hideChoices();
  setTarget(null);
  spent = null;
  scroll = { v: 0, zone: 0, zoneTime: 0, carry: 0 };
  waveTop.style.opacity = waveBottom.style.opacity = 0;
  if (neon) neon.style.filter = "";
  gaze.valid = false; gaze.closedSince = 0;
  root.classList.remove("eyes-dark", "eyes-on", "eyes-calibrating");
  bot.classList.remove("awake", "away", "loading", "blink");
  pupil.style.transform = "";
  clearTimeout(blinkTimer);
  markDozing();
  if (line) say(line);
}

function markDozing() {
  const ready = localStorage.getItem("eyes-mode") === "camera" && loadCalibration();
  bot.classList.toggle("dozing", !!ready);
  bot.setAttribute("aria-label", ready ? "Turn the eyes back on" : "Turn on the eyes: browse this page by looking");
}

// Back from another tab: a sleepy peek, and a quiet reminder that one click picks up again.
function nudge() {
  if (state !== "off" || !bot.classList.contains("dozing")) return;
  bot.classList.add("peek");
  setTimeout(() => bot.classList.remove("peek"), 2400);
  showCaption(LINES.peek, 4200);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) nudge(); });
addEventListener("pageshow", () => {
  if (!sessionStorage.getItem("eyes-left")) return;
  sessionStorage.removeItem("eyes-left");
  markDozing();
  setTimeout(nudge, 600);
});

markDozing();
bot.addEventListener("click", () => (state === "off" ? wake() : sleep(LINES.off)));
controls.querySelector(".eyes-off").addEventListener("click", () => sleep(LINES.off));
controls.querySelector(".eyes-recal").addEventListener("click", async () => {
  if (state !== "browsing" || mode !== "camera") return;
  try { await enterCalibration(LINES.follow); if (state !== "off") { state = "browsing"; say(LINES.ready); } }
  catch { sleep(LINES.broken); }
});
muteButton.addEventListener("click", () => {
  muted = !muted;
  localStorage.setItem("eyes-muted", muted ? "1" : "0");
  muteButton.textContent = muted ? "Unmute" : "Mute";
  if (muted) clip.pause();
});
addEventListener("keydown", (e) => { if (e.key === "Escape" && state !== "off") sleep(LINES.off); });
addEventListener("pagehide", stopCamera);
