// Turn on the eyes. A quiet observer: a pool of light follows attention, and resting on a
// link prefetches it and offers a short written note. Gaze never clicks, navigates, or scrolls.
// Face tracking runs in the browser; no video or gaze data leaves the device.

const VENDOR = "/assets/eyes/vendor/";
// Site storage can be blocked (cookie settings, sandboxed frames). The owl works without it; it
// just forgets between visits.
const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch {} },
  remove(key) { try { localStorage.removeItem(key); } catch {} },
};
const root = document.documentElement;
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const hero = () => window.codenamevHero;

const LINES = Object.fromEntries(["hello", "askCamera", "blocked", "follow", "retry", "ready", "noCamera", "broken", "readyPointer", "welcomeBack", "goodnight", "peek", "askLearn", "learned", "cantLearn"].map((k) => [k, k]));

const DWELL_MS = { camera: 1100, pointer: 900 }; // after the gaze settles
const SETTLE_MS = 300;
const CORNER_MS = 600; // calibration: how long the light rests at each corner of the bolt
// Webcam gaze is approximate. A generous capture radius and hysteresis make attention
// feel intentional without pretending the estimate is pixel-accurate.
const SNAP_PX = { camera: 145, pointer: 24 };
const TARGET_ACQUIRE_MS = { camera: 180, pointer: 80 };
const TARGET_GRACE_MS = { camera: 380, pointer: 140 };

// ---------- The bot ----------

const BOLT = "125,0 40,300 95,285 75,600 165,240 110,258 185,0";
const BOT_SVG = `
<svg viewBox="0 0 200 200" aria-hidden="true">
  <defs>
    <linearGradient id="eb-head" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c2c2c"/><stop offset="1" stop-color="#060606"/></linearGradient>
    <filter id="eb-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    <clipPath id="eb-fill"><rect class="fill-level" x="50" y="93" width="100" height="40"/></clipPath>
  </defs>
  <g class="bot">
    <g class="antenna" transform="translate(92.5 9) scale(.1 .075)">
      <polygon class="glow-off" points="${BOLT}" fill="#5a5a52"/>
      <g class="glow-on" filter="url(#eb-glow)"><polygon points="${BOLT}" fill="#ffe11a"/><polygon points="110,258 95,285 75,600 165,240" fill="#f2c200"/></g>
    </g>
    <g transform="translate(10 20) scale(1.5)">
      <path d="M38 34q-12 6-14 32 0 30 36 34 36-4 36-34-2-26-14-32-12-4-22 8-10-12-22-8z" fill="url(#eb-head)" stroke="#3a3a3a" stroke-width="1.2"/>
    </g>
    <path class="lid" d="M68 107 Q80 115 92 107 M108 107 Q120 115 132 107" fill="none" stroke="#6a6a64" stroke-width="3" stroke-linecap="round"/>
    <g class="eye eye-base">
      <circle cx="80.5" cy="107" r="13.5"/>
      <circle cx="119.5" cy="107" r="13.5"/>
    </g>
    <g class="eye eye-glow" filter="url(#eb-glow)">
      <circle cx="80.5" cy="107" r="13.5" fill="#ffe11a"/>
      <circle cx="119.5" cy="107" r="13.5" fill="#ffe11a"/>
    </g>
    <g class="eye"><g class="pupil"><circle cx="80.5" cy="107" r="5" fill="#000"/><circle cx="119.5" cy="107" r="5" fill="#000"/></g></g>
    <path class="glow-off" d="M96 126l4 9 4-9z" fill="#55554f"/>
    <path class="glow-on mouth" filter="url(#eb-glow)" d="M96 126l4 9 4-9z" fill="#ffe11a"/>
  </g>
</svg>`;

function el(tag, attrs = {}, html = "") {
  const node = document.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
  node.innerHTML = html;
  return node;
}

const bot = el("button", { class: "eyes-bot", type: "button", "aria-label": "Turn on the observer" }, BOT_SVG);
const controls = el("div", { class: "eyes-controls" }, `
  <button type="button" class="eyes-learn" hidden>Learn to read</button>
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
const note = el("aside", { class: "eyes-note", "aria-live": "polite", "aria-label": "About this link" });
const video = el("video", { class: "eyes-video", playsinline: "", muted: "", "aria-hidden": "true" });
video.muted = true;
document.body.append(light, fx, waveTop, waveBottom, cone, caption, choices, note, controls, bot, video);
const pupil = bot.querySelector(".pupil");

// ---------- Voice-over: pre-recorded locally, captions always remain available ----------

const VOICE = "/assets/eyes/voice/";
let voice = null;
const voiceReady = fetch(VOICE + "voice.json").then((r) => r.json()).then((v) => { voice = v; }).catch(() => null);
const clip = new Audio();
clip.preload = "auto";
let audioMuted = store.get("eyes-muted") === "1";
let speechToken = 0;
const muteButton = controls.querySelector(".eyes-mute");
muteButton.textContent = audioMuted ? "Unmute" : "Mute";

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

async function say(key) {
  const token = ++speechToken;
  if (!voice) await voiceReady;
  if (token !== speechToken) return;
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

  let audible = !audioMuted;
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

const CAL_KEY = "eyes-calibration-v3";
const CAL_TTL = 30 * 60 * 1000;

function saveCalibration() {
  if (model) store.set(CAL_KEY, JSON.stringify({ ...model, at: Date.now(), W: innerWidth, H: innerHeight }));
}

function loadCalibration() {
  try {
    const c = JSON.parse(store.get(CAL_KEY));
    if (!c || Date.now() - c.at > CAL_TTL) return null;
    if (Math.abs(c.W - innerWidth) / c.W > 0.15 || Math.abs(c.H - innerHeight) / c.H > 0.15) return null;
    return c;
  } catch { return null; }
}

// ---------- State ----------

// off | waking | choosing | asking | calibrating | browsing
let state = "off";
let mode = "camera"; // camera | pointer
let model = null; // { x, y: ridge fits, dx, dy: drift correction }
let filterX, filterY;
const gaze = { x: innerWidth / 2, y: innerHeight / 2, valid: false, lastSeen: 0, closedSince: 0, blinkUntil: 0 };
const view = { x: innerWidth / 2, y: innerHeight / 2, r: 260, dark: 0.9, tint: 0, charge: 0 };
const pointer = { x: innerWidth / 2, y: innerHeight / 2 };
let target = null, targetSince = 0, targetLostSince = 0;
let candidate = null, candidateSince = 0, spent = null, cooldownUntil = 0;
let calib = null, spot = null;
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

// ---------- Targets, dwell and observations ----------

const TARGETS = "a[href]";

function nearestTarget(x, y) {
  // Over the note, the owl, its controls or its choices, the visitor is using the owl, not the page.
  if (document.elementFromPoint(x, y)?.closest(".eyes-note, .eyes-controls, .eyes-bot, .eyes-choices")) return null;
  const snap = SNAP_PX[mode];
  let best = null, bestD = Infinity;
  document.querySelectorAll(TARGETS).forEach((node) => {
    if (node.closest(".eyes-choices, .eyes-note, .eyes-controls")) return;
    const r = node.getBoundingClientRect();
    if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) return;
    const cx = Math.max(r.left, Math.min(x, r.right)), cy = Math.max(r.top, Math.min(y, r.bottom));
    let d = Math.hypot(x - cx, y - cy);
    if (node === target) d -= 20; // stickiness, so a resting gaze doesn't flip between neighbors
    if (d < snap && d < bestD) { best = { node, x: cx, y: cy, rect: r }; bestD = d; }
  });
  return best;
}

function cleanText(value, max = 220) {
  const text = (value || "").trim().replace(/\s+/g, " ");
  return text.length > max ? `${text.slice(0, max - 1).trim()}…` : text;
}

function linkLabel(node) {
  return cleanText(node.querySelector(".manifest-name, .post-title, .read-title, .gem-name, h3, strong")?.textContent || node.textContent, 64);
}

function linkSummary(node) {
  const href = node.getAttribute("href") || "";
  if (href.startsWith("#")) {
    const section = document.querySelector(href);
    return cleanText(section?.querySelector(".section-head p")?.textContent) || `A quick way to the ${linkLabel(node).toLowerCase()} section.`;
  }
  const scope = node.closest("article, .manifest-row, .post, .reading li, .gems li, .orgs li, .bench li");
  const selectors = ".plate-summary, .manifest-summary, .post-summary, .read-by, .gem-summary, :scope > span";
  const summary = [...(scope?.querySelectorAll(selectors) || [])]
    .map((item) => cleanText(item.textContent)).find((text) => text && text !== linkLabel(node));
  if (summary) return summary;

  const known = {
    "GitHub": "The code, experiments and open-source work live here.",
    "LinkedIn": "The professional timeline, without pretending a timeline is the whole story.",
    "X": "Short notes, work in progress and the occasional lightning strike.",
    "Substack": "Longer notes on agents, Ruby and what happens when software starts doing the work.",
    "Chat with Eliza": "A conversation with Eliza, an AI presence built to meet you on the other side.",
  };
  const label = linkLabel(node);
  if (known[label]) return known[label];
  try {
    const host = new URL(node.href).hostname.replace(/^www\./, "");
    return `${label}. A path out to ${host}, if you want to follow it.`;
  } catch { return `${label}. There is more on the other side.`; }
}

// Only this site's own pages: prefetching another site would tell it where the visitor's attention
// rests before any click.
function prefetch(node) {
  if (!node.href || node.dataset.eyesPrefetched) return;
  const url = new URL(node.href, location.href);
  if (url.origin !== location.origin || url.pathname + url.search === location.pathname + location.search) return;
  node.dataset.eyesPrefetched = "true";
  const hint = el("link", { rel: "prefetch", href: node.href, as: "document" });
  document.head.appendChild(hint);
}

// ---------- Link briefs: summarized and voiced in the visitor's browser ----------
// GitHub Pages serves only static files, so all of the language work happens here, on the device:
// the build caches each destination's text (pages.json, since browsers can't read other sites),
// Chrome's built-in Summarizer condenses it, and Kokoro in a worker speaks it in the bot's voice.
// Nothing about a visitor's attention leaves the page.

const MAX_WORDS = 28;
let pages = null;
const pagesReady = () => (pages ||= fetch("/assets/eyes/pages.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({})));

// Chrome's on-device model is a multi-gigabyte download, so the owl never starts it: it uses the
// summarizer only when Chrome already has the model. Otherwise briefs use the page's own description.
let summarizer = null, summarizerModel = null;
function startSummarizer() {
  if (summarizer || !("Summarizer" in self)) return;
  const options = { type: "tldr", format: "plain-text", length: "short" };
  summarizer = Summarizer.availability(options).then((availability) => {
    if (availability !== "available") return null;
    return Summarizer.create({
      ...options,
      sharedContext: "A small bot on Valentino Stoll's personal site reads this aloud to a visitor resting on a link. Say plainly and specifically what is on the page.",
    });
  }).then((model) => {
    summarizerModel = model;
    if (model) briefs.clear(); // rewrite the stand-in briefs now that the summarizer can
    return model;
  }).catch(() => null);
}

// Site chrome that says nothing about the destination.
const BOILERPLATE = [
  /Contribute to [\w./-]+ development by creating an account on GitHub\.?/g,
  /\s+-\s+[\w-]+\/[\w.-]+$/g,
  /\d+\+? connections on LinkedIn\.?|View [^.]+ profile on LinkedIn[^.]*\.|(Experience|Location):[^·]*·?/g,
  /Click to read [^.]+\.|Launched [^.]+ ago\./g,
  /https?:\/\/\S+/g, /[*#_`>]+/g, /\p{Extended_Pictographic}/gu,
];
// A note is at most two sentences and MAX_WORDS words: short enough to say before the visitor moves on.
function speakable(text) {
  let clean = text || "";
  BOILERPLATE.forEach((pattern) => { clean = clean.replace(pattern, " "); });
  clean = clean.replace(/\s+/g, " ").trim().replace(/^[\s·-]+|[\s·-]+$/g, "");
  if (clean.split(" ").length < 6) return "";
  const kept = [];
  for (const sentence of clean.split(/(?<=[.!?…])\s+/)) {
    if (kept.length === 2 || [...kept, sentence].join(" ").split(" ").length > MAX_WORDS) break;
    kept.push(sentence);
  }
  if (kept.length) return kept.join(" ");
  return `${clean.split(" ").slice(0, MAX_WORDS).join(" ").replace(/[,;:]$/, "")}…`;
}

const briefs = new Map(); // href -> Promise<text>
function brief(node) {
  const href = node.getAttribute("href") || "";
  if (!briefs.has(href)) briefs.set(href, writeBrief(node, href));
  return briefs.get(href);
}
async function writeBrief(node, href) {
  const page = href.startsWith("#") ? null : (await pagesReady())[href];
  let summary = "";
  const model = page?.text && summarizerModel;
  if (model) {
    try {
      summary = await model.summarize(`${page.title}\n${page.description}\n\n${page.text}`, {
        context: `The link reads "${linkLabel(node)}".`,
      });
    } catch { briefs.delete(href); } // try again next time; describe it from what we have now
    if (/^model not available/i.test(summary)) summary = ""; // Chromium ships a stub without the model
  }
  return speakable(summary) || speakable(page?.description) || linkSummary(node);
}

// ---------- Learning: the owl's on-device models, only after the visitor says yes ----------
// Nothing downloads before the owl is clicked and asks. While it learns, its eyes fill with light
// from the bottom up and its pupils scan like it's reading. The answer is remembered.

const LEARN_KEY = "eyes-learn"; // "yes" or "no"
const canLearn = "Worker" in self && typeof WebAssembly === "object";
const learnButton = controls.querySelector(".eyes-learn");
learnButton.hidden = !canLearn || store.get(LEARN_KEY) !== "no";
const fillLevel = bot.querySelector(".fill-level");
let learning = null, learnAnnounced = false, voiceLearned = false, voiceProgress = 0;

function showLearning() {
  if (!bot.classList.contains("learning")) return;
  const done = voiceProgress;
  fillLevel.style.transform = `translateY(${(28 * (1 - done)).toFixed(1)}px)`;
  if (!learnAnnounced || state === "off") return;
  speechToken++; // the caption is ours while learning
  clip.pause();
  bot.classList.remove("talking");
  caption.innerHTML = `<span class="on">Learning to read</span> <span class="on eyes-percent">${Math.floor(done * 100)}%</span>`;
  root.classList.add("eyes-speaking");
  placeCone();
}

function learn(announce) {
  if (learning || !canLearn) return learning;
  store.set(LEARN_KEY, "yes");
  learnButton.hidden = true;
  learnAnnounced = announce;
  bot.classList.add("learning");
  bot.setAttribute("aria-busy", "true");
  startSummarizer();
  showLearning();
  learning = new Promise((resolve, reject) => {
    voiceLearnSettle = (error) => (error ? reject(new Error(error)) : resolve());
    ensureVoiceWorker();
    voiceReady.then(() => voiceWorker.postMessage({ type: "learn", voice: voice?.voice || "am_michael", speed: voice?.speed || 0.95 }));
  }).then(() => { voiceLearned = true; warmSoon(); }, (error) => console.warn("eyes: couldn't learn the voice", error)).then(() => {
    bot.classList.remove("learning");
    bot.removeAttribute("aria-busy");
    fillLevel.style.transform = "";
    if (!voiceLearned) {
      learning = null;
      store.remove(LEARN_KEY);
      learnButton.hidden = false;
    }
    if (announce && state !== "off") say(voiceLearned ? LINES.learned : LINES.cantLearn);
    else if (announce) root.classList.remove("eyes-speaking");
  });
  return learning;
}

async function askToLearn() {
  state = "choosing";
  say(LINES.askLearn);
  const pick = await showChoices([
    { id: "learn", label: "Yes, learn (about 115 MB, once)", primary: true },
    { id: "later", label: "Not now" },
  ]);
  if (state !== "choosing") return;
  if (pick !== "learn") {
    store.set(LEARN_KEY, "no");
    learnButton.hidden = false;
    return usePointer(LINES.readyPointer);
  }
  learn(true);
  return usePointer(false); // browse while it learns
}

learnButton.addEventListener("click", () => { learn(true); });

// Kokoro runs in a worker, a sentence at a time. Only the newest note matters: asking for another
// cancels the one in progress, so sweeping across links never leaves a backlog to synthesize.
// A speech is { text, chunks: [{ text, samples, rate }], done, failed }, filled as sentences arrive.
let voiceWorker = null, voiceLearnSettle = null, voiceCurrent = null, voiceNext = null, voiceId = 0;
const speeches = new Map(); // text -> speech, kept for replays once complete
const unspeakable = new Set(); // texts the voice failed on; a hover may still retry them

function ensureVoiceWorker() {
  if (voiceWorker) return;
  voiceWorker = new Worker("/assets/eyes/voice-worker.js", { type: "module" });
  voiceWorker.onerror = voiceWorker.onmessageerror = (event) => {
    event.preventDefault?.();
    voiceWorkerFailed(event.message || "voice worker failed");
  };
  voiceWorker.onmessage = ({ data }) => {
    if (data.type === "progress") { voiceProgress = Math.max(voiceProgress, data.value); return showLearning(); }
    if (data.type === "learned") return voiceLearnSettle?.(data.error);
    const current = voiceCurrent;
    if (!current || current.id !== data.id) return;
    // The cancel was taken back too late, after the worker had already stopped: start it again,
    // first in line, keeping the same speech so whoever is waiting on it still hears it.
    if (data.type === "spoken" && data.error?.includes("cancelled") && !current.cancelled) {
      current.chunks = [];
      if (voiceNext) { settleSpeech(voiceNext, true); voiceNext.listeners.forEach((listener) => listener()); }
      voiceNext = current;
      voiceCurrent = null;
      return pumpVoice();
    }
    if (data.type === "chunk") current.chunks.push(data);
    else settleSpeech(current, !!data.error);
    if (data.error && !current.cancelled) unspeakable.add(current.text); // warming skips it from now on
    current.listeners.forEach((listener) => listener());
    if (data.type === "spoken") { voiceCurrent = null; pumpVoice(); warmSoon(); }
  };
}

function settleSpeech(speech, failed) {
  speech.done = true;
  speech.failed = failed;
  if (failed && speeches.get(speech.text) === speech) speeches.delete(speech.text); // try again next time
}

// The worker couldn't load or crashed: let go of it, end anything waiting on it, and offer
// "Learn to read" again instead of leaving the owl stuck mid-lesson.
function voiceWorkerFailed(reason) {
  voiceWorker?.terminate();
  voiceWorker = null;
  voiceLearnSettle?.(reason);
  voiceLearnSettle = null;
  for (const pending of [voiceCurrent, voiceNext]) {
    if (!pending) continue;
    settleSpeech(pending, true);
    pending.listeners.forEach((listener) => listener());
  }
  voiceCurrent = voiceNext = null;
  if (voiceLearned) {
    voiceLearned = false;
    learning = null;
    learnButton.hidden = !canLearn;
  }
}

// A hover always wins: it cancels whatever is in progress. Background warming (below) only runs
// when the voice is idle and never cancels anything.
const SPEECH_CACHE = 40; // ~1 MB of audio each
function speech(text, { background = false } = {}) {
  if (!voiceLearned) return null;
  let wanted = speeches.get(text);
  if (wanted) return wanted;
  // Back on a link whose speech was just cancelled but is still synthesizing: take the cancel back
  // rather than throwing that work away (the worker only stops between sentences).
  if (!background && voiceCurrent?.cancelled && voiceCurrent.text === text) {
    voiceCurrent.cancelled = false;
    voiceWorker.postMessage({ type: "uncancel", id: voiceCurrent.id });
    speeches.set(text, voiceCurrent);
    if (voiceNext) { settleSpeech(voiceNext, true); voiceNext.listeners.forEach((listener) => listener()); voiceNext = null; }
    return voiceCurrent;
  }
  if (background && (voiceCurrent || voiceNext)) return null;
  wanted = { text, chunks: [], done: false, failed: false, listeners: new Set(), id: 0 };
  speeches.set(text, wanted);
  for (const [key, old] of speeches) { // forget the oldest finished notes
    if (speeches.size <= SPEECH_CACHE) break;
    if (old.done) speeches.delete(key);
  }
  if (voiceNext) { settleSpeech(voiceNext, true); voiceNext.listeners.forEach((listener) => listener()); }
  voiceNext = wanted;
  if (voiceCurrent && !voiceCurrent.cancelled) {
    voiceCurrent.cancelled = true;
    voiceWorker.postMessage({ type: "cancel", id: voiceCurrent.id });
    if (speeches.get(voiceCurrent.text) === voiceCurrent) speeches.delete(voiceCurrent.text);
  }
  pumpVoice();
  return wanted;
}

// While the visitor is idle, prepare notes for the links on screen, nearest the pointer first, so
// most hovers speak right away. Only after the visitor chose to learn, only while the owl is awake,
// unmuted and the tab is visible, and one note at a time.
let warmTimer = 0;
function warmSoon(delay = 600) {
  clearTimeout(warmTimer);
  warmTimer = setTimeout(warmNext, delay);
}
async function warmNext() {
  if (!voiceLearned || audioMuted || state === "off" || document.hidden || voiceCurrent || voiceNext) return;
  const links = [...document.querySelectorAll(TARGETS)].filter((node) => {
    if (node.closest(".eyes-choices, .eyes-note, .eyes-controls")) return false;
    const r = node.getBoundingClientRect();
    return r.width && r.height && r.bottom > 0 && r.top < innerHeight;
  }).sort((a, b) => distanceToPointer(a) - distanceToPointer(b));
  for (const node of links) {
    const text = await brief(node);
    if (speeches.get(text)?.done || unspeakable.has(text)) continue;
    if (voiceCurrent || voiceNext) return; // a hover got there first
    speech(text, { background: true });
    return;
  }
}
function distanceToPointer(node) {
  const r = node.getBoundingClientRect();
  return Math.hypot(Math.max(r.left - pointer.x, 0, pointer.x - r.right), Math.max(r.top - pointer.y, 0, pointer.y - r.bottom));
}
addEventListener("scroll", () => warmSoon(900), { passive: true });
document.addEventListener("visibilitychange", () => warmSoon());

function pumpVoice() {
  if (voiceCurrent || !voiceNext) return;
  voiceCurrent = voiceNext;
  voiceNext = null;
  voiceCurrent.id = ++voiceId;
  voiceWorker.postMessage({ type: "speak", id: voiceCurrent.id, text: voiceCurrent.text, voice: voice?.voice || "am_michael", speed: voice?.speed || 0.95 });
}

let audioContext = null, summarySources = [], summarySpeechToken = 0;
function stopSummaryAudio() {
  summarySources.forEach((source) => { try { source.stop(); } catch {} });
  summarySources = [];
}

// Begin the brief and its voice while the visitor is still settling on a link.
function prepare(node) {
  if (!node) return;
  // While a note is open its own voice comes first: crossing other links only drafts their briefs.
  brief(node).then((text) => {
    if (!audioMuted && voiceLearned && !root.classList.contains("eyes-explaining")) speech(text);
  });
}

async function explain(node) {
  const href = node.getAttribute("href") || "";
  const external = !href.startsWith("#") && new URL(node.href, location.href).origin !== location.origin;
  const token = ++summarySpeechToken;
  stopSummaryAudio();
  note.innerHTML = `
    <p class="eyes-note-kicker">You stayed here</p>
    <h2>${escapeHtml(linkLabel(node))}</h2>
    <p class="eyes-note-copy"></p>
    <div><a href="${escapeHtml(node.href)}"${external ? ' target="_blank" rel="noopener"' : ""}>Open when ready</a><button type="button">Not now</button></div>`;
  root.classList.add("eyes-explaining");
  note.querySelector("button").addEventListener("click", hideNote, { once: true });
  const copy = note.querySelector(".eyes-note-copy");
  copy.classList.add("eyes-note-thinking");
  const summary = await brief(node);
  if (token !== summarySpeechToken) return;
  dictateSummary(summary, copy, token);
}

// Lights each word as the bot says it. Synthesis runs on one thread and can be slower than speech,
// so the owl waits for the whole note (breathing dots meanwhile) and then says it without pauses.
// Notes warmed in the background are ready at once. Muted, or if the voice fails, the words light
// at a reading pace in silence: never in a different voice.
const VOICE_WAIT_MS = 30000; // a safety net, not a deadline
async function dictateSummary(text, paragraph, token) {
  const words = text.split(/\s+/).filter(Boolean);
  const light = (index) => spans.forEach((span, i) => {
    span.classList.toggle("spoken", i <= index);
    span.classList.toggle("current", i === index);
  });
  const finish = () => spans.forEach((span) => { span.classList.add("spoken"); span.classList.remove("current"); });

  let spoken = !audioMuted && voiceLearned ? speech(text) : null;
  if (spoken && !spoken.done) {
    await new Promise((resolve) => {
      const ready = () => { if (spoken.done) { spoken.listeners.delete(ready); resolve(); } };
      spoken.listeners.add(ready);
      setTimeout(() => { spoken.listeners.delete(ready); resolve(); }, VOICE_WAIT_MS);
    });
    if (token !== summarySpeechToken) return;
  }
  paragraph.classList.remove("eyes-note-thinking");
  paragraph.innerHTML = words.map((word) => `<span>${escapeHtml(word)}</span>`).join(" ");
  const spans = [...paragraph.children];
  if (!spoken?.done || spoken.failed || !spoken.chunks.length || audioMuted) {
    const pace = Math.max(0.15, Math.min(0.26, 2.4 / Math.max(1, words.length)));
    const began = performance.now();
    const step = () => {
      if (token !== summarySpeechToken) return;
      const index = Math.floor((performance.now() - began) / 1000 / pace);
      if (index >= words.length) return finish();
      light(index);
      requestAnimationFrame(step);
    };
    return requestAnimationFrame(step);
  }

  // Schedule each sentence right after the last, and time its words against its own clip.
  audioContext ||= new AudioContext();
  audioContext.resume?.();
  const t0 = audioContext.currentTime + 0.05;
  let cursor = t0, scheduled = 0, wordIndex = 0;
  const starts = [];
  const schedule = () => {
    if (token !== summarySpeechToken) return spoken.listeners.delete(schedule);
    while (scheduled < spoken.chunks.length) {
      const chunk = spoken.chunks[scheduled++];
      const buffer = audioContext.createBuffer(1, chunk.samples.length, chunk.rate);
      buffer.copyToChannel(chunk.samples, 0);
      const source = audioContext.createBufferSource();
      source.buffer = buffer;
      source.connect(audioContext.destination);
      cursor = Math.max(cursor, audioContext.currentTime + 0.02);
      source.start(cursor);
      summarySources.push(source);
      const chunkWords = chunk.text.split(/\s+/).filter(Boolean);
      estimateWordStarts(chunkWords, buffer.duration).forEach((start) => { starts[wordIndex++] = cursor - t0 + start; });
      cursor += buffer.duration;
    }
  };
  schedule();
  spoken.listeners.add(schedule);
  const step = () => {
    if (token !== summarySpeechToken) return spoken.listeners.delete(schedule);
    const t = audioContext.currentTime - t0;
    light(starts.findLastIndex((start) => start !== undefined && start <= t + 0.05));
    const over = spoken.done && t >= cursor - t0;
    if (!over && t < 120) return requestAnimationFrame(step);
    spoken.listeners.delete(schedule);
    finish();
  };
  requestAnimationFrame(step);
}

// Kokoro in the browser has no word timestamps, so spread the words over the clip by their length,
// with a beat for punctuation and a little lead-in and tail.
function estimateWordStarts(words, duration) {
  const weight = (word) => word.length + 2 + (/[.!?…]$/.test(word) ? 6 : /[,;:]$/.test(word) ? 3 : 0);
  const total = words.reduce((sum, word) => sum + weight(word), 0);
  const lead = Math.min(0.15, duration * 0.05), span = Math.max(0.1, duration - lead - 0.25);
  let at = 0;
  return words.map((word) => { const start = lead + (at / total) * span; at += weight(word); return start; });
}

function escapeHtml(value) {
  const span = document.createElement("span");
  span.textContent = value;
  return span.innerHTML.replace(/"/g, "&quot;").replace(/'/g, "&#39;"); // safe inside attributes too
}

function hideNote() {
  summarySpeechToken++;
  stopSummaryAudio();
  root.classList.remove("eyes-explaining");
}

function setTarget(node) {
  if (target === node) return;
  target?.classList.remove("eyes-target");
  target = node;
  targetSince = performance.now();
  targetLostSince = 0;
  candidate = null;
  target?.classList.add("eyes-target");
  window.codenamevLoadPreview?.(target);
  prepare(target);
  view.charge = 0;
}

function trackTarget(node, now) {
  if (node === target) {
    targetLostSince = 0;
    candidate = null;
    return !!target;
  }
  if (!node) {
    candidate = null;
    if (!target) return false;
    targetLostSince ||= now;
    if (now - targetLostSince < TARGET_GRACE_MS[mode]) return true;
    setTarget(null);
    return false;
  }
  targetLostSince = 0;
  if (candidate !== node) {
    candidate = node;
    candidateSince = now;
    return false;
  }
  if (now - candidateSince < TARGET_ACQUIRE_MS[mode]) return false;
  setTarget(node);
  return true;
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
        const [tx, ty] = pathAt(calib.path, now - calib.begin - 120);
        calib.samples.push({ f: face.f, x: tx, y: ty });
      }
      if (model && steady) {
        const rx = predict(model.x, face.f) + model.dx, ry = predict(model.y, face.f) + model.dy;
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

  // 4. Observing: illuminate attention. A dwell may explain, but never acts for you.
  if (state === "browsing") {
    const W = innerWidth, H = innerHeight;
    const baseR = Math.min(410, Math.max(260, W * 0.3));
    let fxp = gaze.x, fyp = gaze.y;
    const hit = gaze.valid && !away ? nearestTarget(gaze.x, gaze.y) : null;
    if (hit) { fxp += (hit.x - fxp) * 0.7; fyp += (hit.y - fyp) * 0.7; }
    if (spent && hit?.node !== spent) spent = null;
    const attended = trackTarget(hit && hit.node !== spent && now > cooldownUntil ? hit.node : null, now);

    // A settled gaze starts loading early. The note arrives only after a deliberate dwell.
    if (target && attended && now - targetSince > SETTLE_MS) {
      prefetch(target);
      view.charge = Math.min(1, view.charge + dt / DWELL_MS[mode]);
    }
    if (target && view.charge >= 1) {
      const node = target;
      spent = node;
      setTarget(null);
      cooldownUntil = now + 500;
      explain(node);
    }

    const ease = 1 - Math.exp(-dt / (mode === "camera" ? 90 : 40));
    view.x += (fxp - view.x) * ease;
    view.y += (fyp - view.y) * ease;
    const wantR = away ? baseR * 0.78 : baseR * (1 - 0.18 * view.charge);
    view.r += (wantR - view.r) * (1 - Math.exp(-dt / 120));
    view.dark += ((away ? 0.92 : 0.82) - view.dark) * (1 - Math.exp(-dt / 300));
    view.tint += (0.06 + 0.2 * view.charge - view.tint) * (1 - Math.exp(-dt / 180));
    if (!target) view.charge = Math.max(0, view.charge - dt / 400);

    // The bot shares attention without asking "this one?" or implying a click.
    lookAt(view.x, view.y);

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
  audioContext ||= new AudioContext(); // inside the click, so the owl may speak later
  state = "waking";
  bot.classList.remove("dozing", "peek");
  bot.classList.add("awake");
  bot.setAttribute("aria-label", "Turn off the eyes");
  root.classList.add("eyes-on");
  burst(...antennaTip(), 42);
  scheduleBlink();
  run();
  // Learning downloads models, so the owl asks first. A remembered yes starts it again inside this
  // click (from the browser's cache after the first time); a no is honored until "Learn to read".
  const answer = store.get(LEARN_KEY);
  if (answer === "yes" && canLearn) learn(false);
  if (answer || !canLearn) return usePointer(LINES.readyPointer);
  return askToLearn();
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
  store.set("eyes-mode", "camera");
  try { await enterCalibration(LINES.follow); }
  catch { return state === "off" ? undefined : usePointer(LINES.broken); }
  if (state === "off") return;
  state = "browsing";
  say(LINES.ready);
}

async function usePointer(line) {
  stopCamera();
  mode = "pointer";
  store.set("eyes-mode", "pointer");
  resetFilters();
  root.classList.add("eyes-dark");
  state = "browsing";
  if (line !== false) await say(line || LINES.readyPointer);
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
// "follow the light". It quietly resumes with the saved calibration.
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
    store.remove(CAL_KEY);
    if (state === "off") return;
    state = "off";
    return wake();
  }
  bot.classList.remove("loading");
  if (state === "off") return;
  root.classList.add("eyes-dark");
  state = "browsing";
  await welcome;
}

// ---------- Going to sleep ----------
// The eyes doze rather than forget: while a calibration is fresh, the antenna glows to say
// one click brings them straight back.

function sleep(line) {
  if (state === "off") return;
  state = "off";
  calib = null;
  spot = null;
  stopCamera();
  hideChoices();
  setTarget(null);
  spent = null;
  hideNote();
  waveTop.style.opacity = waveBottom.style.opacity = 0;
  if (neon) neon.style.filter = "";
  gaze.valid = false; gaze.closedSince = 0;
  root.classList.remove("eyes-dark", "eyes-on", "eyes-calibrating");
  bot.classList.remove("awake", "away", "loading", "blink");
  pupil.style.transform = "";
  clearTimeout(blinkTimer);
  speechToken++; // ends any line in progress
  clip.pause();
  bot.classList.remove("talking");
  root.classList.remove("eyes-speaking", "eyes-choosing");
  markDozing();
  if (line) say(line);
}

function markDozing() {
  bot.classList.remove("dozing", "peek");
  bot.setAttribute("aria-label", "Turn on the observer");
}

// Back from another tab: a sleepy peek, and a quiet reminder that one click picks up again.
function nudge() {
  if (state !== "off" || !bot.classList.contains("dozing")) return;
  bot.classList.add("peek");
  setTimeout(() => bot.classList.remove("peek"), 2400);
  showCaption(LINES.peek, 4200);
}
markDozing();
bot.addEventListener("click", () => (state === "off" ? wake() : sleep(null)));
controls.querySelector(".eyes-off").addEventListener("click", () => sleep(null));
muteButton.addEventListener("click", () => {
  audioMuted = !audioMuted;
  store.set("eyes-muted", audioMuted ? "1" : "0");
  muteButton.textContent = audioMuted ? "Unmute" : "Mute";
  if (audioMuted) { clip.pause(); stopSummaryAudio(); } else warmSoon();
});
addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (root.classList.contains("eyes-explaining")) hideNote();
  else if (state !== "off") sleep(null);
});
addEventListener("pagehide", stopCamera);
