/** Bubble spawn, squeegee push, merge, and refraction drawing. */
import { clamp, lerp, pointInRoundedRect, hypot } from './math.js';

export function spawnDust(film, rng, count) {
  const dust = [];
  for (let i = 0; i < count; i++) {
    dust.push({
      id: i,
      x: film.x + 8 + rng() * (film.w - 16),
      y: film.y + 8 + rng() * (film.h - 16),
      r: 0.8 + rng() * 1.4,
      rot: rng() * Math.PI,
    });
  }
  return dust;
}

export function spawnBubbles({ film, dx, dy, angle, dust, rng }) {
  const mis = Math.hypot(dx, dy);
  const edgeBias = clamp(mis / Math.max(12, film.w * 0.08) + Math.abs(angle) / 0.14, 0, 1);
  const n = Math.round(5 + edgeBias * 16 + dust.length);
  const bubbles = [];

  // direction of shift: more bubbles on the trailing (uncovered / lifted) edge
  const len = mis || 1;
  const ux = dx / len;
  const uy = dy / len;

  for (let i = 0; i < n; i++) {
    let x, y;
    if (rng() < 0.35 + edgeBias * 0.5) {
      // cluster toward the edge opposite the overhang (lifted side is -offset)
      const side = rng() < 0.5 ? -1 : 1;
      const along = rng();
      if (Math.abs(ux) > Math.abs(uy)) {
        x = ux > 0 ? film.x + 6 + rng() * 18 : film.x + film.w - 24 + rng() * 18;
        y = film.y + 8 + along * (film.h - 16);
        if (side > 0 && rng() < 0.3) {
          x = film.x + 8 + rng() * (film.w - 16);
        }
      } else {
        y = uy > 0 ? film.y + 6 + rng() * 18 : film.y + film.h - 24 + rng() * 18;
        x = film.x + 8 + along * (film.w - 16);
      }
      // pulled toward trailing edge
      x += -ux * (8 + rng() * 16) * edgeBias;
      y += -uy * (8 + rng() * 16) * edgeBias;
    } else {
      x = film.x + 10 + rng() * (film.w - 20);
      y = film.y + 10 + rng() * (film.h - 20);
    }
    x = clamp(x, film.x + 6, film.x + film.w - 6);
    y = clamp(y, film.y + 6, film.y + film.h - 6);
    const r = 3.5 + rng() * 7 + edgeBias * rng() * 6;
    bubbles.push(makeBubble(x, y, r, false));
  }

  for (const d of dust) {
    bubbles.push(makeBubble(d.x, d.y, 5 + rng() * 5, true, d.id, d.x, d.y));
  }
  return bubbles;
}

function makeBubble(x, y, r, anchored, dustId, anchorX = x, anchorY = y) {
  return { x, y, r, vx: 0, vy: 0, anchored: !!anchored, dustId, anchorX, anchorY, gone: false, pop: 0 };
}

export function stepBubbles(bubbles, { film, squeegee, dt, onPop }) {
  const dampV = Math.exp(-5 * dt);

  if (squeegee && squeegee.active) {
    const { ax, ay, bx, by, vx, vy, width } = squeegee;
    const speed = Math.hypot(vx, vy);
    if (speed > 8) {
      const len = Math.hypot(bx - ax, by - ay) || 1;
      const tx = (bx - ax) / len;
      const ty = (by - ay) / len;
      // working edge is along the card; push dir is motion
      const px = vx / speed;
      const py = vy / speed;
      for (const b of bubbles) {
        if (b.gone) continue;
        // distance to the card segment (center line)
        const abx = bx - ax, aby = by - ay;
        const t = clamp(((b.x - ax) * abx + (b.y - ay) * aby) / (len * len), 0, 1);
        const qx = ax + abx * t;
        const qy = ay + aby * t;
        const d = Math.hypot(b.x - qx, b.y - qy);
        const reach = width * 0.5 + b.r;
        if (d < reach) {
          const influence = (1 - d / reach) * (b.anchored ? 0.28 : 1);
          const push = speed * influence * 1.6;
          b.vx += px * push;
          b.vy += py * push;
          // slight carry along the blade
          b.vx += tx * push * 0.05;
          b.vy += ty * push * 0.05;
        }
      }
    }
  }

  for (const b of bubbles) {
    if (b.gone) continue;
    if (b.anchored && b.anchorX != null) {
      // Elastic tug back to the trapped dust speck so players feel why it won't leave
      const k = 95;
      b.vx += (b.anchorX - b.x) * k * dt;
      b.vy += (b.anchorY - b.y) * k * dt;
    }
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.vx *= dampV;
    b.vy *= dampV;
    if (b.anchored && b.anchorX != null) {
      const ddx = b.x - b.anchorX;
      const ddy = b.y - b.anchorY;
      const maxStretch = Math.max(8, b.r * 1.05);
      const dd = Math.hypot(ddx, ddy);
      if (dd > maxStretch) {
        b.x = b.anchorX + (ddx / dd) * maxStretch;
        b.y = b.anchorY + (ddy / dd) * maxStretch;
      }
    }

    const minX = film.x + b.r * 0.4;
    const maxX = film.x + film.w - b.r * 0.4;
    const minY = film.y + b.r * 0.4;
    const maxY = film.y + film.h - b.r * 0.4;

    const speed = Math.hypot(b.vx, b.vy);
    const outX = b.x < minX || b.x > maxX;
    const outY = b.y < minY || b.y > maxY;
    if ((outX || outY) && speed > 40 && !b.anchored) {
      b.gone = true;
      b.pop = 1;
      if (onPop) onPop(b);
      continue;
    }
    if (b.x < minX) { b.x = minX; b.vx *= -0.15; }
    if (b.x > maxX) { b.x = maxX; b.vx *= -0.15; }
    if (b.y < minY) { b.y = minY; b.vy *= -0.15; }
    if (b.y > maxY) { b.y = maxY; b.vy *= -0.15; }
  }

  merge(bubbles);
  return bubbles.filter((b) => !b.gone || b.pop > 0);
}

function merge(bubbles) {
  const live = bubbles.filter((b) => !b.gone);
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i], b = live[j];
      if (a.gone || b.gone) continue;
      // Don't let dust-anchored bubbles permanently trap passing free bubbles
      if (a.anchored || b.anchored) continue;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < (a.r + b.r) * 0.72) {
        const area = Math.PI * (a.r * a.r + b.r * b.r);
        const r = Math.min(22, Math.sqrt(area / Math.PI));
        const w1 = a.r * a.r, w2 = b.r * b.r;
        a.x = (a.x * w1 + b.x * w2) / (w1 + w2);
        a.y = (a.y * w1 + b.y * w2) / (w1 + w2);
        a.vx = (a.vx * w1 + b.vx * w2) / (w1 + w2);
        a.vy = (a.vy * w1 + b.vy * w2) / (w1 + w2);
        a.r = r;
        b.gone = true;
        b.pop = 0;
      }
    }
  }
}

export function drawDust(ctx, dust) {
  ctx.save();
  for (const d of dust) {
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.rotate(d.rot);
    ctx.fillStyle = 'rgba(40,30,20,0.55)';
    ctx.beginPath();
    ctx.ellipse(0, 0, d.r, d.r * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

export function drawBubbles(ctx, bubbles) {
  for (const b of bubbles) {
    if (b.gone && b.pop > 0) {
      ctx.save();
      ctx.globalAlpha = b.pop;
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * (2 - b.pop), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      b.pop = Math.max(0, b.pop - 0.08);
      continue;
    }
    if (b.gone) continue;
    drawBubble(ctx, b);
  }
}

function drawBubble(ctx, b) {
  const { x, y, r } = b;
  ctx.save();

  // soft contact shadow
  const sh = ctx.createRadialGradient(x, y + r * 0.15, r * 0.2, x, y, r * 1.15);
  sh.addColorStop(0, 'rgba(255,255,255,0.08)');
  sh.addColorStop(0.6, 'rgba(180,210,230,0.14)');
  sh.addColorStop(1, 'rgba(180,210,230,0)');
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.arc(x, y, r * 1.1, 0, Math.PI * 2);
  ctx.fill();

  // body
  const body = ctx.createRadialGradient(x - r * 0.25, y - r * 0.3, r * 0.1, x, y, r);
  body.addColorStop(0, 'rgba(255,255,255,0.28)');
  body.addColorStop(0.45, 'rgba(200, 230, 255, 0.1)');
  body.addColorStop(0.82, 'rgba(120, 170, 210, 0.18)');
  body.addColorStop(1, 'rgba(80, 130, 180, 0.38)');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();

  // iridescent rim
  ctx.strokeStyle = 'rgba(180, 240, 255, 0.55)';
  ctx.lineWidth = Math.max(0.8, r * 0.08);
  ctx.beginPath();
  ctx.arc(x, y, r * 0.92, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 180, 220, 0.25)';
  ctx.beginPath();
  ctx.arc(x, y, r * 0.86, -0.4, 1.4);
  ctx.stroke();

  // specular
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.ellipse(x - r * 0.32, y - r * 0.38, r * 0.22, r * 0.14, -0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.beginPath();
  ctx.arc(x + r * 0.28, y + r * 0.3, r * 0.08, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

export function countLive(bubbles) {
  return bubbles.filter((b) => !b.gone).length;
}

export function cardCopy(n, align = null) {
  if (n <= 0 && align?.crooked) return { en: 'Zero bubbles, bold angle', ja: '気泡ゼロ、攻めの角度' };
  if (n <= 0) return { en: 'Clean room finish', ja: '工場仕上がり' };
  if (n === 1) return { en: 'One for luck', ja: 'ひとつ、お守り' };
  if (n <= 4) return { en: 'Practically invisible', ja: 'ほぼ気にならない' };
  if (n <= 9) return { en: 'Lived-in gloss', ja: '味わい仕上げ' };
  if (n <= 16) return { en: 'A private starfield', ja: '星空仕様' };
  return { en: 'Limited texture edition', ja: '限定テクスチャ' };
}

void lerp; void hypot; void pointInRoundedRect;
