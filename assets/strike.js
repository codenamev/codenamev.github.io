// The hero. Everything is dark until the bolt strikes. When it lands, water spreads out
// from the impact, sparks fly, and the lights come on. The water reflects the bolt, keeps
// rippling, and answers the pointer: move over it to leave a wake, tap it to splash,
// click the sky to strike again.
(() => {
  const root = document.documentElement;
  const hero = document.querySelector(".hero");
  const canvas = document.querySelector(".hero-ground");
  const strikeEl = document.querySelector(".hero-strike");
  if (!hero || !canvas || !strikeEl) return;
  const ctx = canvas.getContext("2d");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Destination thumbnails are local, but still deferred until someone shows interest.
  window.codenamevLoadPreview = (link) => {
    const image = link?.querySelector(".link-preview img[data-src]");
    if (image) { image.src = image.dataset.src; delete image.dataset.src; }
  };
  document.addEventListener("pointerover", (event) => window.codenamevLoadPreview(event.target.closest("a")), true);
  document.addEventListener("focusin", (event) => window.codenamevLoadPreview(event.target.closest("a")), true);

  // The bolt, in its 200x600 viewBox (same as the inline SVG).
  const BOLT = [[100, 0], [200, 0], [95, 245], [130, 252], [57, 430], [90, 436], [38, 600], [38, 477], [0, 470], [48, 300], [19, 293]];
  const BEVEL = [[110, 258], [95, 285], [75, 600], [165, 240]];
  const TIP_X = 38 / 200;
  const YELLOW = "255, 225, 26";

  let W = 0, H = 0, dpr = 1;
  let bolt = { x: 0, y: 0, w: 0, h: 0 };
  let impact = { x: 0, y: 0 };
  let boltImage = null, glowPad = 0;
  let streaks = [];
  let ripples = [];
  let sparks = [];
  let struckAt = null;
  let lastStrike = -Infinity;
  let lastPulse = 0;
  let pointer = { x: 0, y: 0, lastX: 0, lastY: 0, lastSpawn: 0 };
  let visible = true;
  let frame = null;
  let lastFrame = performance.now();

  // ---------- Setup ----------

  function measure() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const heroRect = hero.getBoundingClientRect();
    const r = strikeEl.getBoundingClientRect();
    bolt = { x: r.left - heroRect.left, y: r.top - heroRect.top, w: r.width, h: r.height };
    impact = { x: bolt.x + bolt.w * TIP_X, y: bolt.y + bolt.h };

    paintBoltImage();
    makeStreaks();
  }

  // The bolt drawn once offscreen, glow included, so the reflection can slice it.
  function paintBoltImage() {
    glowPad = Math.round(bolt.w * 0.25);
    const off = document.createElement("canvas");
    off.width = Math.max(1, Math.round((bolt.w + glowPad * 2) * dpr));
    off.height = Math.max(1, Math.round(bolt.h * dpr));
    const o = off.getContext("2d");
    o.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sx = bolt.w / 200, sy = bolt.h / 600;
    const poly = (pts, fill) => {
      o.beginPath();
      pts.forEach(([x, y], i) => (i ? o.lineTo : o.moveTo).call(o, glowPad + x * sx, y * sy));
      o.closePath();
      o.fillStyle = fill;
      o.fill();
    };
    o.shadowColor = `rgba(${YELLOW}, 0.6)`;
    o.shadowBlur = 24;
    poly(BOLT, "#ffe11a");
    o.shadowBlur = 0;
    poly(BEVEL, "#f2c200");
    boltImage = off;
  }

  // Glints on the water: denser and thinner toward the horizon, like a surface seen at an angle.
function makeStreaks() {
  const depth = H - impact.y;
  // Keep glints off the copy so text stays clean.
  const heroRect = hero.getBoundingClientRect();
  const boxes = [...hero.querySelectorAll(".hero-copy > *")].map((el) => {
    const r = el.getBoundingClientRect();
    return { l: r.left - heroRect.left - 8, t: r.top - heroRect.top - 6, r: r.right - heroRect.left + 8, b: r.bottom - heroRect.top + 6 };
  });
  const onText = (s) => boxes.some((b) => s.y > b.t && s.y < b.b && s.x + s.len / 2 > b.l && s.x - s.len / 2 < b.r);
    const count = Math.round(Math.min(120, W / 10));
    streaks = Array.from({ length: count }, () => {
      const u = Math.pow(Math.random(), 1.6);
      return {
        x: Math.random() * W,
        y: impact.y + 3 + u * depth,
        len: 6 + u * 70 + Math.random() * 20,
        w: 0.6 + u * 1.4,
        phase: Math.random() * Math.PI * 2,
        speed: 0.0012 + Math.random() * 0.0018,
        u,
      };
    }).filter((s) => !onText(s));
  }

  // ---------- Events in the water ----------

  function addRipple(x, y, amp, speed = 0.12, life = 2600) {
    if (reduceMotion) return;
    ripples.push({ x, y, born: performance.now(), amp, speed, life });
    if (ripples.length > 40) ripples.shift();
  }

  function burstSparks(x, y, count, hot = true) {
    if (reduceMotion) return;
    for (let i = 0; i < count; i++) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 0.95;
      const speed = (hot ? 3 : 1.5) + Math.random() * (hot ? 9 : 4);
      sparks.push({
        x, y: y - 2,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0,
        maxLife: 45 + Math.random() * 60,
        hot,
      });
    }
  }

  function strike(isFirst) {
    const now = performance.now();
    if (!isFirst && now - lastStrike < 1500) return;
    lastStrike = now;

    // Replay the bolt's draw and the flash.
    root.classList.remove("struck", "flashing", "soft-flash");
    void strikeEl.offsetWidth;
    root.classList.add("struck", isFirst ? "flashing" : "soft-flash");

    // The water answers when the bolt lands (end of its 220ms draw).
    setTimeout(() => {
      if (struckAt === null) struckAt = performance.now();
      root.classList.add("lit");
      burstSparks(impact.x, impact.y, isFirst ? 90 : 50);
      [0, 140, 300, 480].forEach((d, i) => setTimeout(() => addRipple(impact.x, impact.y, 1 - i * 0.18, 0.16 - i * 0.015, 3200), d));
      start();
    }, reduceMotion ? 0 : 200);
  }

  // ---------- Drawing ----------

  function reveal(now) {
    if (struckAt === null) return 0;
    if (reduceMotion) return 1;
    const p = Math.min(1, (now - struckAt) / 1500);
    return 1 - Math.pow(1 - p, 3);
  }

  // The flattening of a ring depends on how far below the horizon it sits.
  function squashAt(y) {
    return 0.16 + Math.max(0, (y - impact.y) / Math.max(1, H - impact.y)) * 0.35;
  }

  function rippleOffset(x, y, now) {
    let d = 0;
    for (const r of ripples) {
      const age = now - r.born;
      const radius = age * r.speed;
      const s = squashAt(r.y);
      const dist = Math.hypot(x - r.x, (y - r.y) / s);
      const band = dist - radius;
      if (Math.abs(band) < 40) {
        const fade = r.amp * Math.max(0, 1 - age / r.life);
        d += Math.sin(band * 0.25) * Math.exp(-(band * band) / 400) * 9 * fade;
      }
    }
    return d;
  }

  function drawWater(now, rev) {
    const depth = H - impact.y;
    const maxR = Math.hypot(Math.max(impact.x, W - impact.x), depth) * 1.15;
    const radius = rev * maxR;

    ctx.save();
    // The water emerges outward from the impact.
    ctx.beginPath();
    ctx.ellipse(impact.x, impact.y, Math.max(1, radius), Math.max(1, radius * 0.45), 0, 0, Math.PI);
    ctx.lineTo(impact.x - radius, impact.y);
    ctx.closePath();
    ctx.clip();

    // A faint sheen, brightest where the bolt lights it.
    const sheen = ctx.createRadialGradient(impact.x, impact.y, 0, impact.x, impact.y, Math.max(W, depth));
    sheen.addColorStop(0, `rgba(${YELLOW}, 0.16)`);
    sheen.addColorStop(0.25, `rgba(${YELLOW}, 0.05)`);
    sheen.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = sheen;
    ctx.fillRect(0, impact.y, W, depth);

    // The reflection: the bolt flipped, squashed by perspective and broken up by the waves.
    if (boltImage) {
      const R = Math.min(depth, bolt.h * 0.62);
      const step = 2;
      for (let r = 0; r < R; r += step) {
        const t = r / R;
        const srcY = bolt.h * (1 - t);
        const sliceH = (bolt.h / R) * step;
        const wave = Math.sin(r * 0.11 + now * 0.0032) * (0.6 + r * 0.05) + Math.sin(r * 0.037 - now * 0.0021) * (r * 0.03);
        const dx = wave + rippleOffset(impact.x, impact.y + r, now);
        ctx.globalAlpha = 0.5 * Math.pow(1 - t, 1.4);
        ctx.drawImage(
          boltImage,
          0, Math.max(0, (srcY - sliceH) * dpr), boltImage.width, Math.max(1, sliceH * dpr),
          bolt.x - glowPad + dx, impact.y + r, bolt.w + glowPad * 2, step + 0.5
        );
      }
      ctx.globalAlpha = 1;
    }

    // Glints.
    ctx.lineCap = "round";
    for (const s of streaks) {
      const lit = Math.exp(-Math.abs(s.x - impact.x) / (120 + s.u * 420));
      const shimmer = 0.5 + 0.5 * Math.sin(now * s.speed + s.phase);
      const alpha = (0.04 + 0.5 * lit) * shimmer;
      if (alpha < 0.02) continue;
      const dx = rippleOffset(s.x, s.y, now) + Math.sin(now * 0.001 + s.phase) * 3;
      ctx.strokeStyle = `rgba(${YELLOW}, ${alpha})`;
      ctx.lineWidth = s.w;
      ctx.beginPath();
      ctx.moveTo(s.x - s.len / 2 + dx, s.y);
      ctx.lineTo(s.x + s.len / 2 + dx, s.y);
      ctx.stroke();
    }
    ctx.restore();

    // The horizon, lit around the strike.
    const line = ctx.createLinearGradient(0, 0, W, 0);
    const cx = impact.x / W;
    line.addColorStop(0, "rgba(255,255,255,0)");
    line.addColorStop(Math.max(0, cx - 0.35 * rev), "rgba(255,255,255,0)");
    line.addColorStop(cx, `rgba(${YELLOW}, ${0.45 * rev})`);
    line.addColorStop(Math.min(1, cx + 0.35 * rev), "rgba(255,255,255,0)");
    line.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = line;
    ctx.fillRect(0, impact.y - 0.5, W, 1);

    // Where the bolt meets the water.
    const glow = ctx.createRadialGradient(impact.x, impact.y, 0, impact.x, impact.y, 60);
    glow.addColorStop(0, `rgba(255, 248, 200, ${0.9 * rev})`);
    glow.addColorStop(0.2, `rgba(${YELLOW}, ${0.35 * rev})`);
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.ellipse(impact.x, impact.y, 60, 14, 0, 0, Math.PI * 2);
    ctx.fill();
  }

function drawRipples(now) {
  ripples = ripples.filter((r) => now - r.born < r.life);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, impact.y, W, H - impact.y);   // rings live on the water only
  ctx.clip();
  for (const r of ripples) {
    const age = now - r.born;
    const fade = r.amp * Math.pow(1 - age / r.life, 1.5);
    const s = squashAt(r.y);
    for (let k = 0; k < 3; k++) {
      const radius = age * r.speed - k * 12;
      const a = fade * (0.55 - k * 0.15);
      if (radius <= 1 || a <= 0.01) continue;
      ctx.strokeStyle = `rgba(255, 238, 150, ${a})`;
      ctx.lineWidth = 1.2 - k * 0.3;
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, radius, radius * s, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

  function drawSparks(dt) {
    const k = dt / 16.67;
    sparks = sparks.filter((p) => p.life < p.maxLife);
    ctx.lineCap = "round";
    for (const p of sparks) {
      const px = p.x, py = p.y;
      p.vy += 0.28 * k;
      p.vx *= Math.pow(0.985, k);
      p.x += p.vx * k;
      p.y += p.vy * k;
      p.life += k;
      // Falling back into the water leaves a small ripple.
      if (p.vy > 0 && p.y >= impact.y + 2) {
        if (p.y < H) addRipple(p.x, p.y, 0.25 + Math.random() * 0.2, 0.05, 1400);
        p.life = p.maxLife;
        continue;
      }
      const t = p.life / p.maxLife;
      const color = p.hot ? (t < 0.25 ? "255, 252, 230" : t < 0.6 ? YELLOW : "255, 160, 40") : "230, 240, 255";
      ctx.strokeStyle = `rgba(${color}, ${1 - t})`;
      ctx.lineWidth = p.hot ? 1.8 * (1 - t) + 0.4 : 1.2;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
  }

  function draw(now) {
    const dt = Math.min(50, now - lastFrame);
    lastFrame = now;
    ctx.clearRect(0, 0, W, H);
    const rev = reveal(now);
    if (rev > 0) {
      // The tip keeps feeding the water: a gentle pulse every couple of seconds.
      if (!reduceMotion && now - lastPulse > 2200 && now - struckAt > 1500) {
        lastPulse = now;
        addRipple(impact.x, impact.y, 0.6, 0.08, 4200);
      }
      drawWater(now, rev);
      drawRipples(now);
      drawSparks(dt);
    }
    frame = !reduceMotion && visible && struckAt !== null ? requestAnimationFrame(draw) : null;
  }

  function start() {
    if (!frame) {
      lastFrame = performance.now();
      frame = requestAnimationFrame(draw);
    }
  }

  // ---------- Wiring ----------

  measure();
  const ready = document.fonts ? document.fonts.ready : Promise.resolve();
  Promise.race([ready, new Promise((r) => setTimeout(r, 900))]).then(() => {
    measure();
    setTimeout(() => strike(true), reduceMotion ? 0 : 350);
    if (reduceMotion) setTimeout(() => draw(performance.now()), 50);
  });

  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { measure(); if (reduceMotion) draw(performance.now()); }, 120);
  });

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible && struckAt !== null) start();
  }).observe(hero);
  document.addEventListener("visibilitychange", () => {
    visible = !document.hidden;
    if (visible && struckAt !== null) start();
  });

  // Hooks for the eyes (assets/eyes/eyes.js). All coordinates are viewport pixels.
  window.codenamevHero = {
    onWater(cx, cy) {
      const r = hero.getBoundingClientRect();
      return struckAt !== null && cy < r.bottom && cy - r.top > impact.y + 6;
    },
    ripple(cx, cy, amp = 0.4) {
      const r = hero.getBoundingClientRect();
      addRipple(cx - r.left, cy - r.top, amp, 0.06, 1800);
      start();
    },
    strike() { strike(false); },
  };

  if (!reduceMotion) {
    hero.addEventListener("pointermove", (e) => {
      if (struckAt === null) return;
      const r = hero.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      const now = performance.now();
      const moved = Math.hypot(x - pointer.lastX, y - pointer.lastY);
      if (y > impact.y + 6 && moved > 14 && now - pointer.lastSpawn > 60) {
        addRipple(x, y, Math.min(0.7, 0.2 + moved / 80), 0.06, 1800);
        pointer.lastSpawn = now;
        pointer.lastX = x;
        pointer.lastY = y;
      }
    });

    hero.addEventListener("pointerdown", (e) => {
      if (struckAt === null || e.target.closest("a, button")) return;
      const r = hero.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      if (y > impact.y + 6) {
        // A splash.
        addRipple(x, y, 0.9, 0.09, 2400);
        setTimeout(() => addRipple(x, y, 0.5, 0.07, 2000), 160);
        burstSparks(x, y, 14, false);
        start();
      } else {
        strike(false);
      }
    });
  }
})();
