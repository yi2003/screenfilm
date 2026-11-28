/** Play loop: peel → align → place → squeegee. */
import { clamp, lerp, hypot, pointInRoundedRect, roundedRectPath, mulberry32 } from './math.js';
import { DEVICES, layoutDevice, drawDesk, drawDevice, drawFilmSheet, filmCutout } from './devices.js';
import {
  makePeel, updatePeel, drawBacking, tabHit, tabRect, peelMessy,
  hitFilm, makeBackingTexture,
} from './peel.js';
import { spawnDust, spawnBubbles, stepBubbles, drawBubbles, drawDust, countLive } from './bubbles.js';
import { createAudio } from './audio.js';

export function createGame(canvas, hooks = {}) {
  const ctx = canvas.getContext('2d');
  const audio = createAudio();
  let dpr = 1;
  let cssW = 0, cssH = 0;
  let phase = 'idle';
  let deviceId = 'phone';
  let layout = null;
  let film = null;
  let peel = null;
  let sheenT = 0;
  let offset = { x: 0, y: 0 };
  let angle = 0;
  let lift = 16;
  let placeAnim = 0;
  let touchedDown = false;
  let adhereT = 0;
  let bubbles = [];
  let dust = [];
  let rng = mulberry32(1);
  let backingTex = null;
  let pointers = new Map();
  let mode = null; // 'peel' | 'drag' | 'rotate' | 'pinch' | 'squeegee'
  let dragLast = null;
  let dragStart = null;
  let rotateLast = null;
  let pinchPrev = null;
  let wasSweet = false;
  let lastCount = -1;
  let celebratedZero = false;
  let sparkleT = 0;
  let squeegee = { x: 0, y: 0, rot: 0, visible: false, active: false, ax: 0, ay: 0, bx: 0, by: 0, vx: 0, vy: 0, width: 56 };
  let strokes = 0;
  let seed = 1;
  let raf = 0;
  let lastT = 0;
  let running = false;
  let hoverPulse = 0;

  const on = (name, payload) => hooks.on && hooks.on(name, payload);

  function setSize() {
    const rect = canvas.getBoundingClientRect();
    cssW = Math.max(1, rect.width);
    cssH = Math.max(1, rect.height);
    dpr = Math.min(2.5, window.devicePixelRatio || 1);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    relayout();
  }

  function relayout() {
    if (!deviceId || phase === 'idle') return;
    const spec = DEVICES[deviceId];
    layout = layoutDevice(spec, cssW, cssH);
    const f = layout.film;
    film = { x: f.x + offset.x, y: f.y + offset.y, w: f.w, h: f.h, r: f.r };
    if (!backingTex) backingTex = makeBackingTexture(512, 512);
  }

  function evPoint(e) {
    const r = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (cssW / r.width),
      y: (e.clientY - r.top) * (cssH / r.height),
    };
  }

  function reset() {
    audio.stopAll();
    phase = 'idle';
    mode = null;
    pointers.clear();
    dragLast = null;
    dragStart = null;
    rotateLast = null;
    pinchPrev = null;
    wasSweet = false;
    touchedDown = false;
    adhereT = 0;
    placeAnim = 0;
    bubbles = [];
    dust = [];
    strokes = 0;
    lastCount = -1;
    celebratedZero = false;
    sparkleT = 0;
    squeegee.visible = false;
    squeegee.active = false;
    squeegee.vx = 0;
    squeegee.vy = 0;
    canvas.dataset.phase = 'select';
    on('count', null);
  }

  function start(id, opts = {}) {
    audio.stopAll();
    deviceId = id;
    seed = opts.seed ?? (Math.floor(Math.random() * 0xffffffff) || 1);
    rng = mulberry32(seed);
    offset = { x: 0, y: 0 };
    angle = 0;
    lift = 16;
    placeAnim = 0;
    touchedDown = false;
    adhereT = 0;
    bubbles = [];
    dust = [];
    strokes = 0;
    pointers.clear();
    dragLast = null;
    dragStart = null;
    rotateLast = null;
    pinchPrev = null;
    wasSweet = false;
    lastCount = -1;
    celebratedZero = false;
    sparkleT = 0;
    squeegee.visible = false;
    squeegee.active = false;
    squeegee.vx = 0;
    squeegee.vy = 0;
    phase = 'peel';
    relayout();
    peel = makePeel(film);
    mode = null;
    on('count', null);
    on('phase', phase);
    canvas.dataset.phase = phase;
  }

  function currentCutout() {
    const cut = filmCutout(layout);
    if (!cut || deviceId !== 'phone') return null;
    return {
      x: cut.x + offset.x,
      y: cut.y + offset.y,
      w: cut.w,
      h: cut.h,
      r: cut.r,
    };
  }

  function filmTransformCenter() {
    return { x: film.x + film.w / 2, y: film.y + film.h / 2 };
  }

  function toFilmLocal(x, y) {
    const c = filmTransformCenter();
    const dx = x - c.x, dy = y - c.y;
    const cos = Math.cos(-angle), sin = Math.sin(-angle);
    return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
  }

  function vecToFilmLocal(vx, vy) {
    const cos = Math.cos(-angle), sin = Math.sin(-angle);
    return { x: vx * cos - vy * sin, y: vx * sin + vy * cos };
  }

  function isSweetSpot() {
    return Math.hypot(offset.x, offset.y) < 2.5 && Math.abs(angle) < 0.014;
  }

  function checkSweetSpot() {
    const sweet = isSweetSpot();
    if (sweet && !wasSweet) {
      audio.snapTick();
      if (navigator.vibrate) try { navigator.vibrate(6); } catch { /* ignore */ }
    }
    wasSweet = sweet;
  }

  function computePinch() {
    const pts = [...pointers.values()];
    if (pts.length < 2) return null;
    const a = pts[0], b = pts[1];
    return {
      cx: (a.x + b.x) / 2,
      cy: (a.y + b.y) / 2,
      angle: Math.atan2(a.y - b.y, a.x - b.x),
    };
  }

  function pointerDown(e) {
    audio.unlock();
    canvas.setPointerCapture?.(e.pointerId);
    const p = evPoint(e);
    pointers.set(e.pointerId, { ...p, px: p.x, py: p.y, t: performance.now(), vx: 0, vy: 0 });

    if (phase === 'peel' && (tabHit(film, p.x, p.y, 24) || (hitFilm(film, p.x, p.y) && p.y < film.y + film.h * 0.35))) {
      mode = 'peel';
      peel.pulling = true;
      audio.peelStart();
      updatePeel(peel, film, { ...p, vx: 0, vy: 0 }, 0.016);
    } else if (phase === 'align') {
      if (pointers.size >= 2) {
        mode = 'pinch';
        dragLast = null;
        dragStart = null;
        rotateLast = null;
        pinchPrev = computePinch();
      } else if (nearCorner(p.x, p.y)) {
        mode = 'rotate';
        rotateLast = p;
      } else if (hitTransformedFilm(p.x, p.y)) {
        mode = 'drag';
        dragLast = p;
        dragStart = p;
      }
    } else if (phase === 'squeegee') {
      mode = 'squeegee';
      squeegee.active = true;
      squeegee.visible = true;
      squeegee.x = p.x;
      squeegee.y = p.y;
      squeegee.vx = 0;
      squeegee.vy = 0;
      setSqueegeeBlade(p, 0, -1);
      audio.swipeStart();
    }
  }

  function pointerMove(e) {
    const p = evPoint(e);
    const prev = pointers.get(e.pointerId);
    const now = performance.now();
    if (prev) {
      const dt = Math.max(0.001, (now - prev.t) / 1000);
      p.vx = (p.x - prev.x) / dt;
      p.vy = (p.y - prev.y) / dt;
      p.px = prev.x;
      p.py = prev.y;
      p.t = now;
    } else {
      p.vx = p.vy = 0;
      p.t = now;
    }
    pointers.set(e.pointerId, p);

    if (mode === 'peel' && phase === 'peel') {
      const dt = prev ? clamp((now - prev.t) / 1000, 0.004, 0.05) : 0.016;
      updatePeel(peel, film, p, dt);
      audio.peelUpdate(Math.hypot(p.vx, p.vy));
      if (peel.complete) finishPeel();
    } else if (phase === 'align' && pointers.size >= 2) {
      const cur = computePinch();
      if (cur && pinchPrev) {
        let da = cur.angle - pinchPrev.angle;
        da = Math.atan2(Math.sin(da), Math.cos(da));
        angle = clamp(angle + da, -0.35, 0.35);
        offset.x += cur.cx - pinchPrev.cx;
        offset.y += cur.cy - pinchPrev.cy;
        applySoftSnap();
        checkSweetSpot();
        relayout();
      }
      pinchPrev = cur;
    } else if (phase === 'align' && mode === 'drag' && dragLast) {
      offset.x += p.x - dragLast.x;
      offset.y += p.y - dragLast.y;
      dragLast = p;
      applySoftSnap();
      checkSweetSpot();
      relayout();
    } else if (phase === 'align' && mode === 'rotate' && rotateLast) {
      const c = filmTransformCenter();
      const a0 = Math.atan2(rotateLast.y - c.y, rotateLast.x - c.x);
      const a1 = Math.atan2(p.y - c.y, p.x - c.x);
      let da = a1 - a0;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      angle = clamp(angle + da, -0.35, 0.35);
      rotateLast = p;
      applySoftSnap();
      checkSweetSpot();
    } else if (phase === 'squeegee' && mode === 'squeegee') {
      const vx = p.x - squeegee.x;
      const vy = p.y - squeegee.y;
      squeegee.vx = p.vx;
      squeegee.vy = p.vy;
      squeegee.x = p.x;
      squeegee.y = p.y;
      const len = Math.hypot(vx, vy);
      if (len > 0.5) {
        setSqueegeeBlade(p, vx / len, vy / len);
        if (len > 2) strokes += 1;
      }
    }
  }

  function pointerUp(e) {
    const p = evPoint(e);
    const prev = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    if (mode === 'peel' && phase === 'peel') {
      audio.peelStop();
      if (peel.t > 0.9) {
        peel.complete = true;
        finishPeel();
      }
      peel.pulling = false;
    } else if (phase === 'align' && mode === 'pinch') {
      pinchPrev = null;
      if (pointers.size < 2) mode = null;
    } else if (phase === 'align' && mode === 'drag' && prev) {
      const dt = Math.max(0.001, (performance.now() - prev.t) / 1000);
      const vy = (p.y - prev.y) / dt;
      const vx = (p.x - prev.x) / dt;
      const travelY = dragStart ? (p.y - dragStart.y) : 0;
      if (vy > 1100 && Math.abs(vy) > Math.abs(vx) * 1.8 && travelY > 55) placeFilm();
    } else if (mode === 'squeegee') {
      squeegee.active = false;
      squeegee.vx = 0;
      squeegee.vy = 0;
      audio.swipeStop();
      if (strokes > 0) on('canFinish', true);
    }
    if (pointers.size === 0) {
      mode = null;
      dragLast = null;
      dragStart = null;
      rotateLast = null;
      pinchPrev = null;
    }
  }

  function onKeyDown(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const onBtn = e.target && e.target.tagName === 'BUTTON';
    if (phase === 'align') {
      const step = e.shiftKey ? 4 : 1.2;
      let moved = false;
      if (e.key === 'ArrowLeft') { offset.x -= step; moved = true; }
      else if (e.key === 'ArrowRight') { offset.x += step; moved = true; }
      else if (e.key === 'ArrowUp') { offset.y -= step; moved = true; }
      else if (e.key === 'ArrowDown') { offset.y += step; moved = true; }
      else if (e.key === 'q' || e.key === 'Q' || e.key === '[') { angle = clamp(angle - 0.015, -0.35, 0.35); moved = true; }
      else if (e.key === 'e' || e.key === 'E' || e.key === ']') { angle = clamp(angle + 0.015, -0.35, 0.35); moved = true; }
      else if ((e.key === 'Enter' || e.key === ' ') && !onBtn) {
        e.preventDefault();
        audio.unlock();
        placeFilm();
        return;
      }
      if (moved) {
        e.preventDefault();
        audio.unlock();
        checkSweetSpot();
        relayout();
      }
    } else if (phase === 'squeegee' && (e.key === 'Enter' || e.key === ' ') && !onBtn) {
      if (strokes > 0 || countLive(bubbles) === 0) {
        e.preventDefault();
        finish();
      }
    }
  }

  function setSqueegeeBlade(p, dx, dy) {
    // blade perpendicular to motion
    const nx = -dy, ny = dx;
    const half = 34 * (layout?.scale || 1);
    const width = 18 * (layout?.scale || 1);
    squeegee.ax = p.x - nx * half;
    squeegee.ay = p.y - ny * half;
    squeegee.bx = p.x + nx * half;
    squeegee.by = p.y + ny * half;
    squeegee.width = width;
    squeegee.rot = Math.atan2(dy, dx);
  }

  function nearCorner(x, y) {
    const corners = [
      [film.x, film.y],
      [film.x + film.w, film.y],
      [film.x, film.y + film.h],
      [film.x + film.w, film.y + film.h],
    ];
    const c = filmTransformCenter();
    for (const [cx, cy] of corners) {
      const dx = cx - c.x, dy = cy - c.y;
      const rx = c.x + dx * Math.cos(angle) - dy * Math.sin(angle);
      const ry = c.y + dx * Math.sin(angle) + dy * Math.cos(angle);
      if (Math.hypot(x - rx, y - ry) < 28) return true;
    }
    return false;
  }

  function hitTransformedFilm(x, y) {
    const local = toFilmLocal(x, y);
    return pointInRoundedRect(local.x, local.y, film.x, film.y, film.w, film.h, film.r);
  }

  function applySoftSnap() {
    const snapX = 4, snapA = 0.03;
    if (Math.abs(offset.x) < snapX) offset.x += -offset.x * 0.25;
    if (Math.abs(offset.y) < snapX) offset.y += -offset.y * 0.25;
    if (Math.abs(angle) < snapA) angle += -angle * 0.25;
  }

  function finishPeel() {
    if (phase !== 'peel') return;
    audio.peelStop();
    peel.complete = true;
    peel.pulling = false;
    // messy peel → dust
    let nDust = 0;
    if (peelMessy(peel)) nDust = 3 + Math.floor(rng() * 4);
    else if (peel.maxSpeed > 600) nDust = Math.floor(rng() * 2);
    dust = spawnDust(film, rng, nDust);
    // start slightly misaligned so the player must align
    offset.x = (rng() - 0.5) * 28;
    offset.y = (rng() - 0.5) * 22;
    angle = (rng() - 0.5) * 0.12;
    lift = 18;
    wasSweet = isSweetSpot();
    relayout();
    phase = 'align';
    canvas.dataset.phase = phase;
    on('phase', phase);
  }

  function placeFilm() {
    if (phase !== 'align') return;
    placeAnim = 0;
    touchedDown = false;
    adhereT = 0;
    phase = 'place';
    canvas.dataset.phase = phase;
    on('phase', phase);
  }

  function onTouchdown() {
    touchedDown = true;
    lift = 0;
    bubbles = spawnBubbles({ film, dx: offset.x, dy: offset.y, angle, dust, rng });
    audio.tack();
    audio.adhere();
    if (navigator.vibrate) try { navigator.vibrate(12); } catch { /* ignore */ }
  }

  function afterPlaced() {
    squeegee.visible = true;
    squeegee.x = layout.ox + layout.bodyW + 20;
    squeegee.y = layout.oy + layout.bodyH * 0.5;
    squeegee.rot = -Math.PI / 2;
    squeegee.vx = 0;
    squeegee.vy = 0;
    setSqueegeeBlade({ x: squeegee.x, y: squeegee.y }, 0, -1);
    lift = 0;
    adhereT = 1;
    phase = 'squeegee';
    canvas.dataset.phase = phase;
    on('phase', phase);
    lastCount = countLive(bubbles);
    on('count', lastCount);
    on('canFinish', lastCount === 0);
    if (lastCount === 0 && !celebratedZero) {
      celebratedZero = true;
      sparkleT = 1;
      audio.chime();
    }
  }

  function finish() {
    if (phase !== 'squeegee' && phase !== 'place') return;
    audio.stopAll();
    const count = countLive(bubbles);
    const snap = snapshot(count);
    phase = 'result';
    canvas.dataset.phase = phase;
    on('count', null);
    on('phase', phase);
    on('result', snap);
    return snap;
  }

  function snapshot(count) {
    return {
      deviceId,
      seed,
      offset: { ...offset },
      angle,
      layoutScale: layout.scale,
      filmX: film.x,
      filmY: film.y,
      filmW: film.w,
      filmH: film.h,
      bubbles: bubbles.map((b) => ({ ...b })),
      dust: dust.map((d) => ({ ...d })),
      count: count ?? countLive(bubbles),
    };
  }

  function update(dt) {
    sheenT += dt;
    hoverPulse += dt;
    if (sparkleT > 0) sparkleT = Math.max(0, sparkleT - dt * 1.4);

    if (phase === 'place') {
      placeAnim += dt * 1.45;
      const dropSplit = 0.32;
      if (placeAnim < dropSplit) {
        const k = placeAnim / dropSplit;
        lift = Math.max(0, 18 * (1 - k * k));
      } else {
        if (!touchedDown) onTouchdown();
        const wave = clamp((placeAnim - dropSplit) / (1 - dropSplit), 0, 1);
        // ease-out cubic spreading contact wave
        adhereT = 1 - Math.pow(1 - wave, 2.4);
        if (placeAnim >= 1) afterPlaced();
      }
    }

    if (phase === 'squeegee') {
      const decay = Math.exp(-16 * dt);
      squeegee.vx *= decay;
      squeegee.vy *= decay;
      audio.swipeUpdate(squeegee.active ? Math.hypot(squeegee.vx, squeegee.vy) : 0);

      let blade = null;
      if (squeegee.active) {
        const aL = toFilmLocal(squeegee.ax, squeegee.ay);
        const bL = toFilmLocal(squeegee.bx, squeegee.by);
        const vL = vecToFilmLocal(squeegee.vx, squeegee.vy);
        blade = {
          active: true,
          ax: aL.x,
          ay: aL.y,
          bx: bL.x,
          by: bL.y,
          vx: vL.x,
          vy: vL.y,
          width: squeegee.width,
        };
      }
      stepBubbles(bubbles, {
        film,
        squeegee: blade,
        dt,
        onPop: () => audio.pop(),
      });
      const live = countLive(bubbles);
      if (live !== lastCount) {
        lastCount = live;
        on('count', live);
        if (live === 0 && !celebratedZero) {
          celebratedZero = true;
          sparkleT = 1;
          audio.chime();
          on('canFinish', true);
        }
      }
    }
  }

  function render() {
    if (!cssW) return;
    ctx.clearRect(0, 0, cssW, cssH);
    drawDesk(ctx, cssW, cssH);
    if (!layout || phase === 'idle') return;
    drawDevice(ctx, layout);

    const cut = currentCutout();
    const c = filmTransformCenter();
    const sweet = phase === 'align' && isSweetSpot();

    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(angle);
    ctx.translate(-c.x, -c.y);

    if (phase === 'peel') {
      drawFilmSheet(ctx, film, { cutout: cut, sheen: sheenT, tint: 0.06, lift, shadow: true });
      drawBacking(ctx, film, peel, { backing: backingTex }, cut);
    } else if (phase === 'align') {
      drawFilmSheet(ctx, film, {
        cutout: cut,
        sheen: sheenT,
        tint: 0.1,
        lift,
        shadow: true,
      });
      drawDust(ctx, dust);
      drawAlignCorners(ctx, film, sweet);
    } else if (phase === 'place') {
      drawFilmSheet(ctx, film, {
        cutout: cut,
        sheen: sheenT,
        tint: touchedDown ? 0.075 : 0.1,
        lift,
        shadow: lift > 0.5,
      });
      if (touchedDown) {
        drawAdhesionWave(ctx, film, adhereT, bubbles, dust);
      } else {
        drawDust(ctx, dust);
      }
    } else if (phase === 'squeegee' || phase === 'result') {
      drawFilmSheet(ctx, film, { cutout: cut, sheen: sheenT * 0.4, tint: 0.07, lift: 0, shadow: false });
      ctx.save();
      roundedRectPath(ctx, film.x, film.y, film.w, film.h, film.r);
      ctx.clip();
      drawDust(ctx, dust);
      drawBubbles(ctx, bubbles);
      if (sparkleT > 0) drawCleanSparkle(ctx, film, sparkleT);
      ctx.restore();
    }
    ctx.restore();

    if (phase === 'align') drawGhost(ctx, sweet);
    if ((phase === 'squeegee' || (squeegee.visible && phase !== 'peel')) && phase !== 'result') {
      drawSqueegee(ctx, squeegee);
    }
  }

  function drawAdhesionWave(ctx, f, t, bubs, dustList) {
    const cx = f.x + f.w / 2;
    const cy = f.y + f.h / 2;
    const maxR = Math.hypot(f.w, f.h) * 0.56;
    const waveR = Math.max(4, t * maxR);

    ctx.save();
    roundedRectPath(ctx, f.x, f.y, f.w, f.h, f.r);
    ctx.clip();

    // Unbonded outer tint (subtle hazy air gap that vanishes as the wave passes)
    ctx.save();
    ctx.beginPath();
    ctx.rect(f.x - 4, f.y - 4, f.w + 8, f.h + 8);
    ctx.arc(cx, cy, waveR, 0, Math.PI * 2, true);
    ctx.fillStyle = `rgba(220, 236, 250, ${0.1 * (1 - t * 0.6)})`;
    ctx.fill('evenodd');
    ctx.restore();

    // Reveal trapped bubbles and dust inside the adhered contact circle
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, waveR, 0, Math.PI * 2);
    ctx.clip();
    drawDust(ctx, dustList);
    drawBubbles(ctx, bubs);
    ctx.restore();

    // Soft wet-contact meniscus rim along the wavefront
    const band = Math.max(10, Math.min(26, maxR * 0.08));
    const inner = Math.max(0, waveR - band);
    const outer = waveR + band * 0.45;
    const g = ctx.createRadialGradient(cx, cy, inner, cx, cy, outer);
    const fade = 1 - t * 0.65;
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.65, `rgba(180,225,255,${0.26 * fade})`);
    g.addColorStop(0.84, `rgba(255,255,255,${0.48 * fade})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, outer, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawCleanSparkle(ctx, f, t) {
    const p = 1 - t;
    const gx = f.x - f.w * 0.4 + f.w * 1.8 * p;
    const g = ctx.createLinearGradient(gx, f.y, gx + f.w * 0.35, f.y + f.h * 0.35);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.5, `rgba(220,255,240,${0.35 * t})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(f.x, f.y, f.w, f.h);
  }

  function drawGhost(ctx, sweet = false) {
    const g = layout.film;
    ctx.save();
    ctx.strokeStyle = sweet ? 'rgba(180,248,215,0.62)' : 'rgba(255,255,255,0.22)';
    ctx.setLineDash(sweet ? [] : [4, 4]);
    ctx.lineWidth = sweet ? 1.6 : 1.2;
    roundedRectPath(ctx, g.x, g.y, g.w, g.h, g.r);
    ctx.stroke();
    ctx.restore();
  }

  function drawAlignCorners(ctx, f, sweet = false) {
    ctx.save();
    ctx.strokeStyle = sweet ? 'rgba(180,248,215,0.92)' : 'rgba(255,255,255,0.72)';
    ctx.lineWidth = sweet ? 2 : 1.6;
    ctx.lineCap = 'round';
    const len = 10;
    const corners = [
      [f.x, f.y, 1, 1, Math.PI],
      [f.x + f.w, f.y, -1, 1, -Math.PI / 2],
      [f.x, f.y + f.h, 1, -1, Math.PI / 2],
      [f.x + f.w, f.y + f.h, -1, -1, 0],
    ];
    for (const [x, y, sx, sy, a0] of corners) {
      ctx.beginPath();
      ctx.moveTo(x + sx * len, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + sy * len);
      ctx.stroke();

      // Subtle outer rotate-handle arc hint
      ctx.save();
      ctx.globalAlpha = sweet ? 0.45 : 0.35;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(x - sx * 2, y - sy * 2, 9, a0 + 0.25, a0 + Math.PI / 2 - 0.25);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  function drawSqueegee(ctx, s) {
    const scale = layout?.scale || 1;
    const w = 22 * scale, h = 70 * scale;
    ctx.save();
    ctx.translate(s.x, s.y);
    // local +X is the swipe direction; the long blade lies along Y
    ctx.rotate(s.rot);
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    const thick = w, long = h;
    const x = -thick / 2, y = -long / 2;
    const r = 4 * scale;
    roundedRectPath(ctx, x, y, thick, long, r);
    const g = ctx.createLinearGradient(x, y, x + thick, y);
    g.addColorStop(0, '#e4e0d8');
    g.addColorStop(0.45, '#ffffff');
    g.addColorStop(1, '#f6f3ee');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(0,0,0,0.12)';
    ctx.stroke();
    // felt on the leading long edge
    ctx.fillStyle = '#6d6860';
    ctx.fillRect(x + thick - 5.5 * scale, y + 3, 4.5 * scale, long - 6);
    ctx.restore();
  }

  function loop(t) {
    if (!running) return;
    const dt = lastT ? Math.min(0.033, (t - lastT) / 1000) : 0.016;
    lastT = t;
    update(dt);
    render();
    raf = requestAnimationFrame(loop);
  }

  function attach() {
    setSize();
    running = true;
    raf = requestAnimationFrame(loop);
    const ro = new ResizeObserver(setSize);
    ro.observe(canvas);
    canvas.addEventListener('pointerdown', pointerDown);
    canvas.addEventListener('pointermove', pointerMove);
    canvas.addEventListener('pointerup', pointerUp);
    canvas.addEventListener('pointercancel', pointerUp);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', onKeyDown);
    return () => {
      running = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      audio.stopAll();
      canvas.removeEventListener('pointerdown', pointerDown);
      canvas.removeEventListener('pointermove', pointerMove);
      canvas.removeEventListener('pointerup', pointerUp);
      canvas.removeEventListener('pointercancel', pointerUp);
      window.removeEventListener('keydown', onKeyDown);
    };
  }

  // --- programmatic input for the demo ---
  const synth = {
    down(x, y) { pointerDown(fake(x, y, 1, 'down')); },
    move(x, y) { pointerMove(fake(x, y, 1, 'move')); },
    up(x, y) { pointerUp(fake(x, y, 1, 'up')); },
  };

  function fake(x, y, id, type) {
    const r = canvas.getBoundingClientRect();
    return {
      pointerId: id,
      clientX: r.left + x * (r.width / cssW),
      clientY: r.top + y * (r.height / cssH),
      type,
      preventDefault() {},
    };
  }

  function getTab() {
    const t = tabRect(film);
    return { x: t.x + t.w / 2, y: t.y + t.h / 2 };
  }

  return {
    start,
    reset,
    attach,
    placeFilm,
    finish,
    finishPeel,
    snapshot,
    synth,
    getTab,
    getFilm: () => film,
    getLayout: () => layout,
    getPhase: () => phase,
    getCount: () => countLive(bubbles),
    getCanvas: () => canvas,
    getOffset: () => ({ ...offset, angle }),
    setOffset: (o) => { if (o.x != null) offset.x = o.x; if (o.y != null) offset.y = o.y; if (o.angle != null) angle = o.angle; relayout(); },
    audio,
  };
}

void lerp; void hypot;
