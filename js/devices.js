/** Device specs, layout, and close-up drawing. */
import { roundedRectPath, mulberry32 } from './math.js';

export const DEVICES = {
  phone: {
    id: 'phone',
    bodyW: 156,
    bodyH: 324,
    bodyR: 34,
    bezel: 7,
    screenR: 26,
    island: { w: 52, h: 18, y: 10 },
    filmInset: 0.5,
  },
  switch: {
    id: 'switch',
    bodyW: 396,
    bodyH: 168,
    bodyR: 22,
    railW: 58,
    bezel: 8,
    screenR: 8,
    filmInset: 0.5,
  },
};

let felt = null;

export function getFelt(w, h) {
  if (felt && felt.width === w && felt.height === h) return felt;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const rng = mulberry32(0xF17E);
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let i = 0; i < w * h; i++) {
    const n = 18 + Math.floor(rng() * 22);
    const k = i * 4;
    d[k] = n + 8;
    d[k + 1] = n + 4;
    d[k + 2] = n;
    d[k + 3] = 40;
  }
  ctx.putImageData(img, 0, 0);
  felt = c;
  return felt;
}

export function layoutDevice(spec, viewW, viewH) {
  const isWideOnTall = spec.bodyW > spec.bodyH && viewW < viewH;
  const padX = isWideOnTall ? Math.max(12, viewW * 0.03) : Math.max(24, viewW * 0.08);
  const padY = Math.max(72, viewH * 0.14);
  const scale = Math.min((viewW - padX * 2) / spec.bodyW, (viewH - padY * 2) / spec.bodyH);
  const bodyW = spec.bodyW * scale;
  const bodyH = spec.bodyH * scale;
  const ox = (viewW - bodyW) / 2;
  const oy = (viewH - bodyH) / 2 + viewH * 0.01;
  const bezel = spec.bezel * scale;
  let screen;
  if (spec.id === 'phone') {
    screen = {
      x: ox + bezel,
      y: oy + bezel,
      w: bodyW - bezel * 2,
      h: bodyH - bezel * 2,
      r: spec.screenR * scale,
    };
  } else {
    const rail = spec.railW * scale;
    screen = {
      x: ox + rail + bezel * 0.6,
      y: oy + bezel,
      w: bodyW - rail * 2 - bezel * 1.2,
      h: bodyH - bezel * 2,
      r: spec.screenR * scale,
    };
  }
  const inset = spec.filmInset * scale;
  const film = {
    x: screen.x + inset,
    y: screen.y + inset,
    w: screen.w - inset * 2,
    h: screen.h - inset * 2,
    r: Math.max(4, screen.r - inset),
  };
  return { spec, scale, ox, oy, bodyW, bodyH, bodyR: spec.bodyR * scale, screen, film, bezel };
}

export function drawDesk(ctx, w, h) {
  const g = ctx.createRadialGradient(w * 0.5, h * 0.42, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
  g.addColorStop(0, '#3a342e');
  g.addColorStop(0.45, '#241f1b');
  g.addColorStop(1, '#100e0c');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const feltTex = getFelt(Math.min(512, Math.max(128, Math.floor(w / 2))), Math.min(512, Math.max(128, Math.floor(h / 2))));
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.drawImage(feltTex, 0, 0, w, h);
  ctx.restore();
}

export function drawDevice(ctx, layout) {
  if (layout.spec.id === 'phone') drawPhone(ctx, layout);
  else drawSwitch(ctx, layout);
}

function drawPhone(ctx, L) {
  const { ox, oy, bodyW, bodyH, bodyR, screen, scale } = L;
  ctx.save();
  // shadow
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 36 * scale;
  ctx.shadowOffsetY = 18 * scale;
  roundedRectPath(ctx, ox, oy, bodyW, bodyH, bodyR);
  ctx.fillStyle = '#1a1b1e';
  ctx.fill();
  ctx.shadowColor = 'transparent';

  // side buttons
  ctx.fillStyle = '#2a2b2f';
  roundedRectPath(ctx, ox + bodyW - 1.2, oy + 72 * scale, 3.2 * scale, 28 * scale, 1.2 * scale);
  ctx.fill();
  roundedRectPath(ctx, ox - 2 * scale, oy + 68 * scale, 3.2 * scale, 18 * scale, 1.2 * scale);
  ctx.fill();
  roundedRectPath(ctx, ox - 2 * scale, oy + 92 * scale, 3.2 * scale, 32 * scale, 1.2 * scale);
  ctx.fill();

  // frame gradient
  const frame = ctx.createLinearGradient(ox, oy, ox + bodyW, oy + bodyH);
  frame.addColorStop(0, '#5a5d64');
  frame.addColorStop(0.18, '#2c2e33');
  frame.addColorStop(0.55, '#1d1e22');
  frame.addColorStop(1, '#3a3d44');
  roundedRectPath(ctx, ox, oy, bodyW, bodyH, bodyR);
  ctx.fillStyle = frame;
  ctx.fill();

  // inner rim
  roundedRectPath(ctx, ox + 2.2 * scale, oy + 2.2 * scale, bodyW - 4.4 * scale, bodyH - 4.4 * scale, bodyR - 2 * scale);
  ctx.fillStyle = '#0c0c0e';
  ctx.fill();

  // screen wallpaper
  ctx.save();
  roundedRectPath(ctx, screen.x, screen.y, screen.w, screen.h, screen.r);
  ctx.clip();
  drawPhoneWallpaper(ctx, screen);
  ctx.restore();

  // island
  const isl = L.spec.island;
  const iw = isl.w * scale;
  const ih = isl.h * scale;
  const ix = screen.x + (screen.w - iw) / 2;
  const iy = screen.y + isl.y * scale;
  roundedRectPath(ctx, ix, iy, iw, ih, ih / 2);
  ctx.fillStyle = '#050506';
  ctx.fill();
  // camera dots
  ctx.beginPath();
  ctx.arc(ix + iw - ih * 0.55, iy + ih / 2, ih * 0.22, 0, Math.PI * 2);
  ctx.fillStyle = '#1b2740';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(ix + iw - ih * 0.55, iy + ih / 2, ih * 0.1, 0, Math.PI * 2);
  ctx.fillStyle = '#6a86c1';
  ctx.fill();

  // home indicator
  roundedRectPath(ctx, ox + bodyW / 2 - 18 * scale, oy + bodyH - 11 * scale, 36 * scale, 3.2 * scale, 2 * scale);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fill();

  // glossy edge
  ctx.save();
  roundedRectPath(ctx, ox, oy, bodyW, bodyH, bodyR);
  ctx.clip();
  const gloss = ctx.createLinearGradient(ox, oy, ox + bodyW * 0.4, oy + bodyH * 0.2);
  gloss.addColorStop(0, 'rgba(255,255,255,0.16)');
  gloss.addColorStop(0.4, 'rgba(255,255,255,0)');
  ctx.fillStyle = gloss;
  ctx.fillRect(ox, oy, bodyW, bodyH);
  ctx.restore();
  ctx.restore();
}

function drawPhoneWallpaper(ctx, s) {
  const g = ctx.createLinearGradient(s.x, s.y, s.x, s.y + s.h);
  g.addColorStop(0, '#1a1338');
  g.addColorStop(0.28, '#4a2d6b');
  g.addColorStop(0.5, '#d2655a');
  g.addColorStop(0.68, '#f0b36a');
  g.addColorStop(0.86, '#88b5a2');
  g.addColorStop(1, '#2e4a55');
  ctx.fillStyle = g;
  ctx.fillRect(s.x, s.y, s.w, s.h);

  // moon
  ctx.beginPath();
  ctx.arc(s.x + s.w * 0.72, s.y + s.h * 0.22, s.w * 0.11, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,244,214,0.92)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(s.x + s.w * 0.76, s.y + s.h * 0.2, s.w * 0.08, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(74,45,107,0.35)';
  ctx.globalCompositeOperation = 'destination-out';
  // don't punch out the screen; overlay a shadow instead
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = 'rgba(26,19,56,0.28)';
  ctx.fill();

  // hills
  ctx.beginPath();
  ctx.moveTo(s.x, s.y + s.h * 0.72);
  ctx.quadraticCurveTo(s.x + s.w * 0.25, s.y + s.h * 0.58, s.x + s.w * 0.5, s.y + s.h * 0.7);
  ctx.quadraticCurveTo(s.x + s.w * 0.75, s.y + s.h * 0.82, s.x + s.w, s.y + s.h * 0.66);
  ctx.lineTo(s.x + s.w, s.y + s.h);
  ctx.lineTo(s.x, s.y + s.h);
  ctx.closePath();
  ctx.fillStyle = 'rgba(20,28,36,0.55)';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(s.x, s.y + s.h * 0.84);
  ctx.quadraticCurveTo(s.x + s.w * 0.4, s.y + s.h * 0.72, s.x + s.w, s.y + s.h * 0.8);
  ctx.lineTo(s.x + s.w, s.y + s.h);
  ctx.lineTo(s.x, s.y + s.h);
  ctx.closePath();
  ctx.fillStyle = 'rgba(12,16,22,0.7)';
  ctx.fill();
}

function drawSwitch(ctx, L) {
  const { ox, oy, bodyW, bodyH, bodyR, screen, scale } = L;
  const rail = L.spec.railW * scale;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 32 * scale;
  ctx.shadowOffsetY = 16 * scale;
  roundedRectPath(ctx, ox, oy, bodyW, bodyH, bodyR);
  ctx.fillStyle = '#1a1c1f';
  ctx.fill();
  ctx.shadowColor = 'transparent';

  drawRail(ctx, ox, oy, rail, bodyH, bodyR, '#e60012', 'left', scale);
  drawRail(ctx, ox + bodyW - rail, oy, rail, bodyH, bodyR, '#00b4d8', 'right', scale);

  roundedRectPath(ctx, ox + rail, oy + 4 * scale, bodyW - rail * 2, bodyH - 8 * scale, 6 * scale);
  ctx.fillStyle = '#0b0c0e';
  ctx.fill();

  ctx.save();
  roundedRectPath(ctx, screen.x, screen.y, screen.w, screen.h, screen.r);
  ctx.clip();
  drawSwitchWallpaper(ctx, screen);
  ctx.restore();

  roundedRectPath(ctx, screen.x, screen.y, screen.w, screen.h, screen.r);
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

function drawRail(ctx, x, y, w, h, r, color, side, scale) {
  ctx.save();
  ctx.beginPath();
  if (side === 'left') {
    ctx.moveTo(x + w, y);
    ctx.lineTo(x + r, y);
    ctx.arcTo(x, y, x, y + r, r);
    ctx.lineTo(x, y + h - r);
    ctx.arcTo(x, y + h, x + r, y + h, r);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
  } else {
    ctx.moveTo(x, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x, y + h);
    ctx.closePath();
  }
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  if (side === 'left') {
    g.addColorStop(0, '#ff4a4a');
    g.addColorStop(0.4, color);
    g.addColorStop(1, '#b0000d');
  } else {
    g.addColorStop(0, '#5ce0ff');
    g.addColorStop(0.4, color);
    g.addColorStop(1, '#007a96');
  }
  ctx.fillStyle = g;
  ctx.fill();

  const cx = side === 'left' ? x + w * 0.48 : x + w * 0.52;
  // analog stick
  const stickY = side === 'left' ? y + h * 0.32 : y + h * 0.62;
  ctx.beginPath();
  ctx.arc(cx, stickY, 11 * scale, 0, Math.PI * 2);
  ctx.fillStyle = '#2b2d31';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, stickY, 7.5 * scale, 0, Math.PI * 2);
  ctx.fillStyle = '#141518';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx - 1.5 * scale, stickY - 1.5 * scale, 3 * scale, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fill();

  // buttons / dpad
  const padY = side === 'left' ? y + h * 0.64 : y + h * 0.32;
  if (side === 'left') {
    drawDpad(ctx, cx, padY, 11 * scale);
    // minus
    roundedRectPath(ctx, cx + 10 * scale, y + 14 * scale, 8 * scale, 2 * scale, 1);
    ctx.fillStyle = '#1a1a1a';
    ctx.fill();
  } else {
    drawFaceButtons(ctx, cx, padY, 11 * scale);
    // plus
    ctx.fillStyle = '#1a1a1a';
    roundedRectPath(ctx, cx - 16 * scale, y + 14 * scale, 8 * scale, 2 * scale, 1);
    ctx.fill();
    roundedRectPath(ctx, cx - 13 * scale, y + 11 * scale, 2 * scale, 8 * scale, 1);
    ctx.fill();
    // home
    ctx.beginPath();
    ctx.arc(cx, y + h - 18 * scale, 5 * scale, 0, Math.PI * 2);
    ctx.fillStyle = '#ececec';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, y + h - 18 * scale, 3.2 * scale, 0, Math.PI * 2);
    ctx.fillStyle = '#c8c8c8';
    ctx.fill();
  }
  ctx.restore();
}

function drawDpad(ctx, cx, cy, r) {
  ctx.fillStyle = '#2a2c30';
  const arm = r * 0.45;
  const len = r;
  roundedRectPath(ctx, cx - arm, cy - len, arm * 2, len * 2, arm);
  ctx.fill();
  roundedRectPath(ctx, cx - len, cy - arm, len * 2, arm * 2, arm);
  ctx.fill();
}

function drawFaceButtons(ctx, cx, cy, r) {
  const d = r * 0.78;
  const pts = [
    [cx, cy - d, '#2ecc71'],
    [cx + d, cy, '#e74c3c'],
    [cx, cy + d, '#f1c40f'],
    [cx - d, cy, '#3498db'],
  ];
  for (const [x, y, col] of pts) {
    ctx.beginPath();
    ctx.arc(x, y, r * 0.36, 0, Math.PI * 2);
    ctx.fillStyle = '#2a2c30';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, r * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.85;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

function drawSwitchWallpaper(ctx, s) {
  const g = ctx.createLinearGradient(s.x, s.y, s.x + s.w, s.y + s.h);
  g.addColorStop(0, '#1a2238');
  g.addColorStop(1, '#12151f');
  ctx.fillStyle = g;
  ctx.fillRect(s.x, s.y, s.w, s.h);

  const colors = ['#ff6b6b', '#ffd166', '#06d6a0', '#4cc9f0', '#c77dff', '#f72585'];
  const pad = s.h * 0.16;
  const tileH = s.h * 0.52;
  const tileW = tileH * 0.78;
  const gap = s.w * 0.03;
  const startX = s.x + (s.w - (tileW * 4 + gap * 3)) / 2;
  const ty = s.y + pad + 6;
  for (let i = 0; i < 4; i++) {
    const tx = startX + i * (tileW + gap);
    roundedRectPath(ctx, tx, ty, tileW, tileH, 8);
    const tg = ctx.createLinearGradient(tx, ty, tx, ty + tileH);
    tg.addColorStop(0, colors[i]);
    tg.addColorStop(1, colors[(i + 2) % colors.length]);
    ctx.fillStyle = tg;
    ctx.globalAlpha = 0.9;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

export function filmCutout(layout) {
  if (layout.spec.id !== 'phone') return null;
  const isl = layout.spec.island;
  const iw = isl.w * layout.scale;
  const ih = isl.h * layout.scale;
  const ix = layout.screen.x + (layout.screen.w - iw) / 2;
  const iy = layout.screen.y + isl.y * layout.scale;
  return { x: ix, y: iy, w: iw, h: ih, r: ih / 2 };
}

function addRoundedRectSubpath(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawFilmSheet(ctx, film, { cutout, sheen, tint = 0.1, lift = 0, shadow = true }) {
  ctx.save();
  if (shadow && lift > 0) {
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 10 + lift * 2;
    ctx.shadowOffsetY = lift * 0.8;
  }
  ctx.beginPath();
  addRoundedRectSubpath(ctx, film.x, film.y, film.w, film.h, film.r);
  if (cutout) {
    addRoundedRectSubpath(ctx, cutout.x, cutout.y, cutout.w, cutout.h, cutout.r);
  }
  ctx.fillStyle = `rgba(200, 220, 235, ${0.06 + tint})`;
  ctx.fill('evenodd');
  ctx.shadowColor = 'transparent';

  roundedRectPath(ctx, film.x, film.y, film.w, film.h, film.r);
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  if (cutout) {
    roundedRectPath(ctx, cutout.x, cutout.y, cutout.w, cutout.h, cutout.r);
    ctx.strokeStyle = 'rgba(255,255,255,0.38)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // sheen, excluding the camera cutout via evenodd clip (never destination-out)
  ctx.save();
  ctx.beginPath();
  addRoundedRectSubpath(ctx, film.x, film.y, film.w, film.h, film.r);
  if (cutout) {
    addRoundedRectSubpath(ctx, cutout.x, cutout.y, cutout.w, cutout.h, cutout.r);
  }
  ctx.clip('evenodd');
  const t = sheen ?? 0;
  const gx = film.x + film.w * ((t * 0.7) % 1.4 - 0.2);
  const sg = ctx.createLinearGradient(gx, film.y, gx + film.w * 0.35, film.y + film.h * 0.2);
  sg.addColorStop(0, 'rgba(255,255,255,0)');
  sg.addColorStop(0.5, 'rgba(255,255,255,0.18)');
  sg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sg;
  ctx.fillRect(film.x, film.y, film.w, film.h);
  ctx.restore();
  ctx.restore();
}
