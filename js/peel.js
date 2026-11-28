/** Backing-paper fold peel (perp-bisector, no-stretch flap). */
import {
  roundedRectPoly, clipPolyHalfPlane, reflectPoint, fillPoly,
  pointInRoundedRect, clamp, saturate,
} from './math.js';

export function tabRect(film) {
  const tw = Math.max(30, film.w * 0.24);
  const th = Math.max(18, Math.min(24, film.h * 0.09));
  return {
    x: film.x + film.w - tw - Math.max(16, film.r * 0.75),
    y: film.y - th + 3,
    w: tw,
    h: th,
    r: 5,
  };
}

export function tabHit(film, x, y, pad = 18) {
  const t = tabRect(film);
  return x >= t.x - pad && x <= t.x + t.w + pad && y >= t.y - pad && y <= t.y + t.h + pad;
}

export function filmWithTabPoly(film) {
  const t = tabRect(film);
  const body = roundedRectPoly(film.x, film.y, film.w, film.h, film.r, 5);
  const tab = roundedRectPoly(t.x, t.y, t.w, t.h, t.r, 3);
  return { body, tab };
}

function cornerOfFilm(film, which = 'tr') {
  const t = tabRect(film);
  if (which === 'tr') return { x: t.x + t.w * 0.5, y: t.y + t.h * 0.5 };
  return { x: film.x + film.w, y: film.y };
}

export function makePeel(film) {
  return {
    C: cornerOfFilm(film),
    P: cornerOfFilm(film),
    t: 0,
    dist: 0,
    complete: false,
    pulling: false,
    maxSpeed: 0,
    jerks: 0,
    lastSpeed: 0,
    lastDir: 0,
    staticLevel: 0,
  };
}

export function updatePeel(peel, film, pointer, dt) {
  const C = cornerOfFilm(film);
  peel.C = C;
  if (!pointer) return peel;
  peel.P = { x: pointer.x, y: pointer.y };
  const dx = peel.P.x - C.x;
  const dy = peel.P.y - C.y;
  const dist = Math.hypot(dx, dy);
  const speed = dt > 0 ? Math.hypot(pointer.vx || 0, pointer.vy || 0) : 0;
  if (speed > peel.maxSpeed) peel.maxSpeed = speed;
  if (peel.lastSpeed > 180 && speed < 35) {
    peel.jerks += 1;
    peel.staticLevel = Math.min(1, peel.staticLevel + 0.45);
  } else if (speed > 1100) {
    peel.staticLevel = Math.min(1, peel.staticLevel + dt * 2.2);
  } else {
    peel.staticLevel = Math.max(0, peel.staticLevel - dt * 1.4);
  }
  peel.lastSpeed = speed;
  peel.dist = dist;

  // Fold travels from the top-right tab corner down-left across the sheet,
  // giving the user the entire screen height to drag downward naturally.
  const start = { x: film.x + film.w, y: film.y };
  const opp = { x: film.x, y: film.y + film.h };
  const ix = opp.x - start.x;
  const iy = opp.y - start.y;
  const il = Math.hypot(ix, iy) || 1;
  const ux = ix / il;
  const uy = iy / il;

  const proj = dx * ux + dy * uy;
  const effective = Math.max(proj, dy * 0.94, -dx * 0.88, 0);
  peel.t = saturate(effective / (il * 0.78));

  const M = {
    x: start.x + ux * peel.t * il,
    y: start.y + uy * peel.t * il,
  };
  // Peeled side is toward the start corner (tab); attached side toward opp.
  const nx = -ux;
  const ny = -uy;
  peel.nx = nx;
  peel.ny = ny;
  peel.M = M;

  if (peel.t >= 0.95) peel.complete = true;
  return peel;
}

export function peelMessy(peel) {
  return peel.maxSpeed > 1400 || peel.jerks >= 2 || (peel.maxSpeed > 900 && peel.jerks >= 1);
}

function clipPair(polys, ox, oy, nx, ny) {
  return polys.flatMap((p) => {
    const c = clipPolyHalfPlane(p, ox, oy, nx, ny);
    return c.length >= 3 ? [c] : [];
  });
}

export function drawBacking(ctx, film, peel, textures, cutout) {
  const { body, tab: tabPolySrc } = filmWithTabPoly(film);
  const tab = tabRect(film);

  if (!peel || peel.t < 0.012 || !peel.M) {
    drawBackingPoly(ctx, body, film, textures, 0, cutout);
    drawTab(ctx, tab, false);
    return;
  }

  const { M, nx, ny } = peel;
  const attached = clipPair([body], M.x, M.y, nx, ny);
  const peeled = clipPair([body], M.x, M.y, -nx, -ny);
  const flaps = peeled.map((poly) => poly.map((p) => reflectPoint(p, M.x, M.y, nx, ny)));

  for (const poly of attached) drawBackingPoly(ctx, poly, film, textures, 0, cutout);

  if (attached[0] && flaps[0]) drawCurl(ctx, attached[0], flaps[0], M, nx, ny);

  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.translate(nx * 5, ny * 5);
  for (const flap of flaps) fillPoly(ctx, flap);
  ctx.restore();

  for (const flap of flaps) {
    ctx.fillStyle = '#d5d1c8';
    fillPoly(ctx, flap);
    drawBackingPoly(ctx, flap, film, textures, 0.15, null);
  }

  const tabOnFlap = tabPolySrc.map((p) => reflectPoint(p, M.x, M.y, nx, ny));
  if (tabOnFlap.length >= 3) drawTabPoly(ctx, tabOnFlap);

  // Subtle static-dust hint along the fold if the player peels roughly
  if (peel.staticLevel > 0.25) {
    drawStaticHint(ctx, attached[0], M, nx, ny, peel.staticLevel);
  }
}

function drawStaticHint(ctx, attached, M, nx, ny, level) {
  if (!attached || !attached.length) return;
  const onFold = (p) => Math.abs((p.x - M.x) * nx + (p.y - M.y) * ny) < 1.5;
  const pts = attached.filter(onFold);
  if (pts.length < 2) return;
  const a = pts[0], b = pts[pts.length - 1];
  ctx.save();
  ctx.strokeStyle = `rgba(255, 224, 175, ${0.42 * level})`;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (let i = 1; i <= 5; i++) {
    const t = i / 6;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    const s = 4 + ((i * 7) % 5);
    ctx.moveTo(x - nx * 2, y - ny * 2);
    ctx.lineTo(x + nx * s + (i % 2 ? 3 : -3), y + ny * s);
  }
  ctx.stroke();
  ctx.restore();
}


function drawTabPoly(ctx, poly) {
  ctx.save();
  ctx.fillStyle = '#ff5a3d';
  fillPoly(ctx, poly);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(poly[0].x, poly[0].y);
  for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function addCutoutPath(ctx, cutout) {
  if (!cutout) return;
  const r = cutout.r;
  ctx.moveTo(cutout.x + r, cutout.y);
  ctx.arcTo(cutout.x + cutout.w, cutout.y, cutout.x + cutout.w, cutout.y + cutout.h, r);
  ctx.arcTo(cutout.x + cutout.w, cutout.y + cutout.h, cutout.x, cutout.y + cutout.h, r);
  ctx.arcTo(cutout.x, cutout.y + cutout.h, cutout.x, cutout.y, r);
  ctx.arcTo(cutout.x, cutout.y, cutout.x + cutout.w, cutout.y, r);
  ctx.closePath();
}

function drawBackingPoly(ctx, poly, film, textures, dim = 0, cutout = null) {
  if (!poly || poly.length < 3) return;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const bw = Math.max(1, maxX - minX);
  const bh = Math.max(1, maxY - minY);

  ctx.save();
  // Clip to the backing polygon first so cutout evenodd never inverts outside the fold
  ctx.beginPath();
  ctx.moveTo(poly[0].x, poly[0].y);
  for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
  ctx.closePath();
  ctx.clip();

  ctx.fillStyle = dim ? `rgba(232,228,220,${1 - dim})` : '#efece5';
  ctx.beginPath();
  ctx.rect(minX - 4, minY - 4, bw + 8, bh + 8);
  if (cutout) addCutoutPath(ctx, cutout);
  ctx.fill('evenodd');

  if (textures && textures.backing) {
    ctx.clip('evenodd');
    ctx.globalAlpha = 0.35;
    ctx.drawImage(textures.backing, minX, minY, bw, bh);
  }
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = 'rgba(0,0,0,0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(poly[0].x, poly[0].y);
  for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function drawTab(ctx, tab) {
  ctx.save();
  const g = ctx.createLinearGradient(tab.x, tab.y, tab.x, tab.y + tab.h);
  g.addColorStop(0, '#ff7a5c');
  g.addColorStop(1, '#e03a1d');
  ctx.fillStyle = g;
  ctx.beginPath();
  const r = tab.r;
  ctx.moveTo(tab.x + r, tab.y);
  ctx.arcTo(tab.x + tab.w, tab.y, tab.x + tab.w, tab.y + tab.h, r);
  ctx.arcTo(tab.x + tab.w, tab.y + tab.h, tab.x, tab.y + tab.h, r);
  ctx.arcTo(tab.x, tab.y + tab.h, tab.x, tab.y, r);
  ctx.arcTo(tab.x, tab.y, tab.x + tab.w, tab.y, r);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();
  // chevron, no words
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  const cx = tab.x + tab.w / 2;
  const cy = tab.y + tab.h * 0.42;
  ctx.beginPath();
  ctx.moveTo(cx - 5, cy);
  ctx.lineTo(cx, cy + 6);
  ctx.lineTo(cx + 5, cy);
  ctx.stroke();
  ctx.restore();
}

function drawCurl(ctx, attached, flap, M, nx, ny) {
  if (!attached.length || !flap.length) return;
  // intersection points are vertices shared along the fold (near the plane)
  const onFold = (p) => Math.abs((p.x - M.x) * nx + (p.y - M.y) * ny) < 1.2;
  const a = attached.filter(onFold);
  const pts = a.length >= 2 ? a : attached;
  // pick the two farthest fold-adjacent points
  let lo = pts[0], hi = pts[0], best = -1;
  for (const p of pts) {
    for (const q of pts) {
      const d = (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
      if (d > best) { best = d; lo = p; hi = q; }
    }
  }
  if (best < 4) return;
  const width = 11;
  ctx.save();
  const g = ctx.createLinearGradient(
    lo.x - nx * width, lo.y - ny * width,
    lo.x + nx * width, lo.y + ny * width
  );
  g.addColorStop(0, 'rgba(0,0,0,0.18)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.55, '#cfcbc3');
  g.addColorStop(1, 'rgba(0,0,0,0.25)');
  ctx.strokeStyle = g;
  ctx.lineWidth = width;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(lo.x, lo.y);
  ctx.lineTo(hi.x, hi.y);
  ctx.stroke();
  ctx.restore();
}

export function makeBackingTexture(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#efece5';
  ctx.fillRect(0, 0, w, h);
  const rng = (function mulberry(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  })(0xBACC);
  ctx.globalAlpha = 0.07;
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = rng() > 0.5 ? '#000' : '#fff';
    ctx.fillRect(rng() * w, rng() * h, 1 + rng() * 2, 1);
  }
  ctx.globalAlpha = 0.12;
  ctx.strokeStyle = '#8a8680';
  ctx.lineWidth = 1;
  // faint concentric "liner" circles
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.45, Math.min(w, h) * 0.18, 0, Math.PI * 2);
  ctx.stroke();
  return c;
}

export function hitFilm(film, x, y) {
  return pointInRoundedRect(x, y, film.x, film.y, film.w, film.h, film.r);
}

export { tabRect as getTabRect, clamp };
