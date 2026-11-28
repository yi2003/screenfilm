/** Play loop: peel → align → place → squeegee. */
import { clamp, lerp, hypot, pointInRoundedRect } from './math.js';
import { DEVICES, layoutDevice, drawDesk, drawDevice, drawFilmSheet, filmCutout } from './devices.js';
import {
  makePeel, updatePeel, drawBacking, tabHit, tabRect, peelMessy,
  hitFilm, makeBackingTexture,
} from './peel.js';
import { spawnDust, spawnBubbles, stepBubbles, drawBubbles, drawDust, countLive } from './bubbles.js';
import { createAudio } from './audio.js';
import { mulberry32 } from './math.js';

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
  let bubbles = [];
  let dust = [];
  let rng = mulberry32(1);
  let backingTex = null;
  let pointers = new Map();
  let mode = null; // 'peel' | 'drag' | 'rotate' | 'squeegee'
  let dragLast = null;
  let rotateLast = null;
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

  function start(id, opts = {}) {
    deviceId = id;
    seed = opts.seed ?? (Math.floor(Math.random() * 0xffffffff) || 1);
    rng = mulberry32(seed);
    offset = { x: 0, y: 0 };
    angle = 0;
    lift = 16;
    placeAnim = 0;
    bubbles = [];
    dust = [];
    strokes = 0;
    squeegee.visible = false;
    squeegee.active = false;
    phase = 'peel';
    relayout();
    peel = makePeel(film);
    mode = null;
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

  function pointerDown(e) {
    audio.unlock();
    canvas.setPointerCapture?.(e.pointerId);
    const p = evPoint(e);
    pointers.set(e.pointerId, { ...p, px: p.x, py: p.y, t: performance.now(), vx: 0, vy: 0 });

    if (phase === 'peel' && (tabHit(film, p.x, p.y, 22) || hitFilm(film, p.x, p.y) && p.y > film.y + film.h * 0.65)) {
      mode = 'peel';
      peel.pulling = true;
      audio.peelStart();
      updatePeel(peel, film, { ...p, vx: 0, vy: 0 }, 0.016);
    } else if (phase === 'align') {
      if (nearCorner(p.x, p.y) && pointers.size === 1) {
        mode = 'rotate';
        rotateLast = p;
      } else if (hitTransformedFilm(p.x, p.y)) {
        mode = 'drag';
        dragLast = p;
      }
    } else if (phase === 'squeegee') {
      mode = 'squeegee';
      squeegee.active = true;
      squeegee.visible = true;
      squeegee.x = p.x;
      squeegee.y = p.y;
      setSqueegeeBlade(p, 0, -1);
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
      updatePeel(peel, film, p, 0.016);
      audio.peelUpdate(Math.hypot(p.vx, p.vy));
      if (peel.complete) finishPeel();
    } else if (phase === 'align' && mode === 'drag' && dragLast) {
      offset.x += p.x - dragLast.x;
      offset.y += p.y - dragLast.y;
      dragLast = p;
      applySoftSnap();
      relayout();
    } else if (phase === 'align' && mode === 'rotate' && rotateLast) {
      const c = filmTransformCenter();
      const a0 = Math.atan2(rotateLast.y - c.y, rotateLast.x - c.x);
      const a1 = Math.atan2(p.y - c.y, p.x - c.x);
      angle += a1 - a0;
      angle = clamp(angle, -0.35, 0.35);
      rotateLast = p;
      applySoftSnap();
    } else if (phase === 'squeegee' && mode === 'squeegee') {
      const vx = p.x - squeegee.x;
      const vy = p.y - squeegee.y;
      squeegee.vx = p.vx;
      squeegee.vy = p.vy;
      squeegee.x = p.x;
      squeegee.y = p.y;
      if (Math.hypot(vx, vy) > 0.5) {
        const len = Math.hypot(vx, vy);
        setSqueegeeBlade(p, vx / len, vy / len);
        if (len > 2) strokes += 1;
      }
    }

    // two-pointer rotate in align
    if (phase === 'align' && pointers.size >= 2) {
      const pts = [...pointers.values()];
      const a = pts[0], b = pts[1];
      if (a.px != null && b.px != null) {
        const a0 = Math.atan2(a.py - b.py, a.px - b.px);
        const a1 = Math.atan2(a.y - b.y, a.x - b.x);
        angle = clamp(angle + (a1 - a0), -0.35, 0.35);
        const c0x = (a.px + b.px) / 2, c0y = (a.py + b.py) / 2;
        const c1x = (a.x + b.x) / 2, c1y = (a.y + b.y) / 2;
        offset.x += c1x - c0x;
        offset.y += c1y - c0y;
        applySoftSnap();
        relayout();
      }
    }
  }

  function pointerUp(e) {
    const p = evPoint(e);
    const prev = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    if (mode === 'peel' && phase === 'peel') {
      audio.peelStop();
      if (peel.t > 0.92) {
        peel.complete = true;
        finishPeel();
      }
      peel.pulling = false;
    } else if (phase === 'align' && mode === 'drag' && prev) {
      const dt = Math.max(0.001, (performance.now() - prev.t) / 1000);
      const vy = (p.y - prev.y) / dt;
      const vx = (p.x - prev.x) / dt;
      if (vy > 700 && Math.abs(vy) > Math.abs(vx) * 1.2) placeFilm();
    } else if (mode === 'squeegee') {
      squeegee.active = false;
      if (strokes > 0) on('canFinish', true);
    }
    if (pointers.size === 0) mode = null;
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
      // rotate corner around center
      const dx = cx - c.x, dy = cy - c.y;
      const rx = c.x + dx * Math.cos(angle) - dy * Math.sin(angle);
      const ry = c.y + dx * Math.sin(angle) + dy * Math.cos(angle);
      if (Math.hypot(x - rx, y - ry) < 28) return true;
    }
    return false;
  }

  function hitTransformedFilm(x, y) {
    const c = filmTransformCenter();
    const dx = x - c.x, dy = y - c.y;
    const lx = c.x + dx * Math.cos(-angle) - dy * Math.sin(-angle);
    const ly = c.y + dx * Math.sin(-angle) + dy * Math.cos(-angle);
    return pointInRoundedRect(lx, ly, film.x, film.y, film.w, film.h, film.r);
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
    relayout();
    phase = 'align';
    canvas.dataset.phase = phase;
    on('phase', phase);
  }

  function placeFilm() {
    if (phase !== 'align') return;
    placeAnim = 1;
    phase = 'place';
    canvas.dataset.phase = phase;
    on('phase', phase);
  }

  function afterPlaced() {
    const dx = offset.x;
    const dy = offset.y;
    bubbles = spawnBubbles({ film, dx, dy, angle, dust, rng });
    squeegee.visible = true;
    squeegee.x = layout.ox + layout.bodyW + 20;
    squeegee.y = layout.oy + layout.bodyH * 0.5;
    squeegee.rot = -Math.PI / 2;
    setSqueegeeBlade({ x: squeegee.x, y: squeegee.y }, 0, -1);
    lift = 0;
    audio.tack();
    if (navigator.vibrate) try { navigator.vibrate(12); } catch { /* ignore */ }
    phase = 'squeegee';
    canvas.dataset.phase = phase;
    on('phase', phase);
    on('canFinish', false);
  }

  function finish() {
    if (phase !== 'squeegee' && phase !== 'place') return;
    const count = countLive(bubbles);
    const snap = snapshot(count);
    phase = 'result';
    canvas.dataset.phase = phase;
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
    if (phase === 'place') {
      placeAnim -= dt * 3.2;
      lift = Math.max(0, 18 * placeAnim);
      if (placeAnim <= 0) afterPlaced();
    }
    if (phase === 'squeegee') {
      const blade = squeegee.active ? squeegee : null;
      stepBubbles(bubbles, {
        film,
        squeegee: blade,
        dt,
        onPop: () => audio.pop(),
      });
    }
    if (squeegee.active && Math.hypot(squeegee.vx, squeegee.vy) > 400) {
      audio.swipe(Math.hypot(squeegee.vx, squeegee.vy));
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

    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(angle);
    ctx.translate(-c.x, -c.y);

    if (phase === 'peel') {
      drawFilmSheet(ctx, film, { cutout: cut, sheen: sheenT, tint: 0.06, lift, shadow: true });
      drawBacking(ctx, film, peel, { backing: backingTex }, cut);
    } else if (phase === 'align' || phase === 'place') {
      // alignment ghost
      if (phase === 'align') {
        ctx.save();
        ctx.translate(-offset.x, -offset.y);
        ctx.rotate(-angle);
        // can't easily unrotate here; draw ghost in untransformed space later
        ctx.restore();
      }
      drawFilmSheet(ctx, film, {
        cutout: cut,
        sheen: sheenT,
        tint: 0.1,
        lift,
        shadow: true,
      });
      drawDust(ctx, dust);
      if (phase === 'align') drawAlignCorners(ctx, film);
    } else if (phase === 'squeegee' || phase === 'result') {
      drawFilmSheet(ctx, film, { cutout: cut, sheen: sheenT * 0.4, tint: 0.07, lift: 0, shadow: false });
      drawDust(ctx, dust);
      // clip bubbles to film
      ctx.save();
      const { roundedRectPath } = { roundedRectPath: (c2, x, y, w, h, r) => {
        r = Math.max(0, Math.min(r, w / 2, h / 2));
        c2.beginPath();
        c2.moveTo(x + r, y);
        c2.arcTo(x + w, y, x + w, y + h, r);
        c2.arcTo(x + w, y + h, x, y + h, r);
        c2.arcTo(x, y + h, x, y, r);
        c2.arcTo(x, y, x + w, y, r);
        c2.closePath();
      } };
      roundedRectPath(ctx, film.x, film.y, film.w, film.h, film.r);
      ctx.clip();
      drawBubbles(ctx, bubbles);
      ctx.restore();
    }
    ctx.restore();

    if (phase === 'align') drawGhost(ctx);
    if ((phase === 'squeegee' || (squeegee.visible && phase !== 'peel')) && phase !== 'result') {
      drawSqueegee(ctx, squeegee);
    }
  }

  function drawGhost(ctx) {
    const g = layout.film;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    const r = g.r;
    ctx.moveTo(g.x + r, g.y);
    ctx.arcTo(g.x + g.w, g.y, g.x + g.w, g.y + g.h, r);
    ctx.arcTo(g.x + g.w, g.y + g.h, g.x, g.y + g.h, r);
    ctx.arcTo(g.x, g.y + g.h, g.x, g.y, r);
    ctx.arcTo(g.x, g.y, g.x + g.w, g.y, r);
    ctx.stroke();
    ctx.restore();
  }

  function drawAlignCorners(ctx, f) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    const len = 10;
    const corners = [
      [f.x, f.y, 1, 1],
      [f.x + f.w, f.y, -1, 1],
      [f.x, f.y + f.h, 1, -1],
      [f.x + f.w, f.y + f.h, -1, -1],
    ];
    for (const [x, y, sx, sy] of corners) {
      ctx.beginPath();
      ctx.moveTo(x + sx * len, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + sy * len);
      ctx.stroke();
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
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + thick, y, x + thick, y + long, r);
    ctx.arcTo(x + thick, y + long, x, y + long, r);
    ctx.arcTo(x, y + long, x, y, r);
    ctx.arcTo(x, y, x + thick, y, r);
    ctx.closePath();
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
    return () => {
      running = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener('pointerdown', pointerDown);
      canvas.removeEventListener('pointermove', pointerMove);
      canvas.removeEventListener('pointerup', pointerUp);
      canvas.removeEventListener('pointercancel', pointerUp);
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
