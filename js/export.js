/** 9:16 result still and optional in-browser clip. */
import { drawDesk, drawDevice, drawFilmSheet, filmCutout, layoutDevice, DEVICES } from './devices.js';
import { drawBubbles, drawDust, cardCopy, countLive } from './bubbles.js';
import { roundedRectPath } from './math.js';

export function alignmentSummary(snapshot) {
  if (!snapshot) return { deg: 0, offPx: 0, crooked: false, perfect: true };
  const deg = Math.abs((snapshot.angle || 0) * (180 / Math.PI));
  const scale = snapshot.layoutScale || 1;
  const offPx = Math.hypot(snapshot.offset?.x || 0, snapshot.offset?.y || 0) / scale;
  const crooked = deg >= 2.2 || offPx >= 4.5;
  const perfect = deg < 0.6 && offPx < 1.2;
  return { deg, offPx, crooked, perfect };
}

export function resultLines(n, snapshot = null) {
  return cardCopy(n, alignmentSummary(snapshot));
}

export function renderResultStill(snapshot, w = 1080, h = 1920) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const cssW = w;
  const cssH = h;
  drawDesk(ctx, cssW, cssH);

  const layout = layoutDevice(DEVICES[snapshot.deviceId], cssW, cssH * 0.78);
  // Nudge device to balance typography nicely for both portrait Phone and wide Switch
  const lift = snapshot.deviceId === 'switch' ? cssH * 0.01 : cssH * 0.04;
  layout.oy += lift;
  layout.screen.y += lift;
  layout.film.y += lift;

  drawDevice(ctx, layout);

  const scaleB = layout.scale / snapshot.layoutScale;
  const film = {
    x: layout.film.x + snapshot.offset.x * scaleB,
    y: layout.film.y + snapshot.offset.y * scaleB,
    w: layout.film.w,
    h: layout.film.h,
    r: layout.film.r,
  };

  ctx.save();
  const cx = film.x + film.w / 2;
  const cy = film.y + film.h / 2;
  ctx.translate(cx, cy);
  ctx.rotate(snapshot.angle);
  ctx.translate(-cx, -cy);

  const cut = filmCutout(layout);
  const filmCut = cut && snapshot.deviceId === 'phone'
    ? {
        x: cut.x + snapshot.offset.x * scaleB,
        y: cut.y + snapshot.offset.y * scaleB,
        w: cut.w,
        h: cut.h,
        r: cut.r,
      }
    : null;

  drawFilmSheet(ctx, film, { cutout: filmCut, sheen: 0.3, tint: 0.08, lift: 0, shadow: false });
  const bubbles = snapshot.bubbles.map((b) => ({
    ...b,
    x: film.x + (b.x - snapshot.filmX) * scaleB,
    y: film.y + (b.y - snapshot.filmY) * scaleB,
    r: b.r * scaleB,
    gone: b.gone,
    pop: 0,
  }));
  const dust = snapshot.dust.map((d) => ({
    ...d,
    x: film.x + (d.x - snapshot.filmX) * scaleB,
    y: film.y + (d.y - snapshot.filmY) * scaleB,
    r: d.r * scaleB,
  }));

  ctx.save();
  roundedRectPath(ctx, film.x, film.y, film.w, film.h, film.r);
  ctx.clip();
  drawDust(ctx, dust);
  drawBubbles(ctx, bubbles);
  ctx.restore();
  ctx.restore();

  const n = snapshot.count;
  const align = alignmentSummary(snapshot);
  const copy = cardCopy(n, align);

  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(244,239,232,0.72)';
  ctx.font = '500 36px "Avenir Next", "Hiragino Sans", "Segoe UI", sans-serif';
  ctx.letterSpacing = '0.28em';
  ctx.fillText('PITAFILM', w / 2, 140);
  ctx.letterSpacing = '0.16em';
  ctx.font = '400 22px "Hiragino Sans", "Yu Gothic UI", sans-serif';
  ctx.fillStyle = 'rgba(244,239,232,0.45)';
  ctx.fillText('ピタフィルム', w / 2, 176);

  const countY = Math.max(layout.oy + layout.bodyH + 150, h * 0.68);
  ctx.fillStyle = '#f4efe8';
  ctx.font = '600 200px "Avenir Next", "Futura", "Segoe UI", sans-serif';
  ctx.letterSpacing = '-0.04em';
  ctx.fillText(String(n), w / 2, countY);
  ctx.letterSpacing = '0.12em';
  ctx.font = '500 28px "Avenir Next", "Hiragino Sans", sans-serif';
  ctx.fillStyle = 'rgba(244,239,232,0.6)';
  ctx.fillText(n === 1 ? 'BUBBLE  ·  気泡' : 'BUBBLES  ·  気泡', w / 2, countY + 48);

  const alignTag = align.perfect
    ? 'DEAD STRAIGHT  ·  ピタリ'
    : `${align.deg.toFixed(1)}° TILT  ·  ずれ ${align.offPx.toFixed(1)}`;
  ctx.letterSpacing = '0.1em';
  ctx.font = '400 22px "Avenir Next", "Hiragino Sans", sans-serif';
  ctx.fillStyle = align.perfect ? 'rgba(180,240,210,0.78)' : 'rgba(244,239,232,0.44)';
  ctx.fillText(alignTag, w / 2, countY + 86);

  ctx.letterSpacing = '0.02em';
  ctx.font = '500 36px "Avenir Next", "Hiragino Sans", sans-serif';
  ctx.fillStyle = '#f4efe8';
  ctx.fillText(copy.en, w / 2, countY + 148);
  ctx.font = '400 28px "Hiragino Sans", "Yu Gothic UI", sans-serif';
  ctx.fillStyle = 'rgba(244,239,232,0.7)';
  ctx.fillText(copy.ja, w / 2, countY + 190);

  return canvas;
}

export function stillFilename(n) {
  return `pitafilm-${n}.png`;
}

export function downloadCanvas(canvas, filename) {
  const a = document.createElement('a');
  a.download = filename;
  a.href = canvas.toDataURL('image/png');
  a.click();
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.download = filename;
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function createClipRecorder(canvas) {
  if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
    return { supported: false };
  }
  const types = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  const mime = types.find((t) => MediaRecorder.isTypeSupported(t));
  if (!mime) return { supported: false };

  let rec = null;
  let chunks = [];
  let blob = null;
  let stopped = false;

  function start() {
    blob = null;
    chunks = [];
    stopped = false;
    try {
      const stream = canvas.captureStream(60);
      rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 5_000_000 });
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        blob = new Blob(chunks, { type: mime });
      };
      rec.start(200);
      return true;
    } catch {
      return false;
    }
  }

  function stop() {
    return new Promise((resolve) => {
      if (!rec || rec.state === 'inactive') {
        resolve(blob);
        return;
      }
      rec.onstop = () => {
        blob = new Blob(chunks, { type: mime });
        stopped = true;
        resolve(blob);
      };
      rec.stop();
    });
  }

  function getBlob() { return blob; }
  function ext() { return mime.includes('mp4') ? 'mp4' : 'webm'; }

  return { supported: true, start, stop, getBlob, ext, mime };
}

void countLive;
