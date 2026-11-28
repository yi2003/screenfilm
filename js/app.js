import { createGame } from './game.js';
import { renderResultStill, downloadCanvas, downloadBlob, stillFilename, createClipRecorder, resultLines } from './export.js';
import { runDemo, sleep } from './demo.js';

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const appEl = $('app');
const hint = $('hint');
const action = $('action');
const result = $('result');
const resultImg = $('result-img');
const resultCopy = $('result-copy');
const btnShare = $('share-still');
const btnStill = $('download-still');
const btnClip = $('download-clip');
const btnRetry = $('retry');
const btnDevices = $('devices');
const btnMute = $('mute');
const counter = $('counter');
const counterVal = $('counter-val');
const select = $('select');

const params = new URLSearchParams(location.search);
const isDemo = params.has('demo');

const HINTS = {
  peel: { en: 'Peel the tab', ja: 'タブをはがす' },
  align: { en: 'Align, then drop', ja: '位置を合わせて貼る' },
  place: { en: '', ja: '' },
  squeegee: { en: 'Squeegee the bubbles', ja: '気泡を押し出す' },
  result: { en: '', ja: '' },
};

let stillCanvas = null;
let clipBlob = null;
let clipExt = 'webm';
let lastDevice = 'phone';
let recorder = null;
let recording = false;

const game = createGame(canvas, {
  on(name, payload) {
    if (name === 'phase') onPhase(payload);
    if (name === 'canFinish') action.hidden = !payload;
    if (name === 'count') onCount(payload);
    if (name === 'result') onResult(payload);
  },
});

const detach = game.attach();
void detach;
window.__pita = game;

function onCount(n) {
  if (n == null) {
    counter.hidden = true;
    return;
  }
  counter.hidden = false;
  counterVal.textContent = String(n);
  counter.dataset.zero = n === 0 ? 'true' : 'false';
}

function showHint(phase) {
  const h = HINTS[phase];
  if (!h || !h.en) {
    hint.hidden = true;
    hint.textContent = '';
    return;
  }
  hint.hidden = false;
  hint.innerHTML = `<span>${h.en}</span><span class="dot">·</span><span lang="ja">${h.ja}</span>`;
}

function onPhase(phase) {
  appEl.dataset.phase = phase;
  showHint(phase);
  if (phase === 'peel') {
    select.hidden = true;
    result.hidden = true;
    action.hidden = true;
    startClip();
  }
  if (phase === 'align') {
    action.hidden = false;
    action.dataset.kind = 'place';
    action.setAttribute('aria-label', 'Place / 貼る');
    action.innerHTML = placeIcon();
  }
  if (phase === 'place') {
    action.hidden = true;
  }
  if (phase === 'squeegee') {
    action.hidden = true;
    action.dataset.kind = 'done';
    action.setAttribute('aria-label', 'Done / 完成');
    action.innerHTML = checkIcon();
  }
}

async function stopClip() {
  if (recording && recorder) {
    recording = false;
    try {
      return await recorder.stop();
    } catch {
      return null;
    }
  }
  return null;
}

async function startClip() {
  if (isDemo) return; // Playwright records the page instead
  await stopClip();
  recorder = createClipRecorder(canvas);
  clipBlob = null;
  if (recorder.supported) {
    recording = recorder.start();
    clipExt = recorder.ext();
  }
}

async function shareCanvasStill(canvasEl, filename, text) {
  const blob = await new Promise((resolve) => canvasEl.toBlob(resolve, 'image/png'));
  if (!blob) return;
  const file = new File([blob], filename, { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'PitaFilm', text });
    } catch { /* user cancelled */ }
  }
}

async function onResult(snap) {
  action.hidden = true;
  hint.hidden = true;
  counter.hidden = true;
  stillCanvas = renderResultStill(snap);
  const copy = resultLines(snap.count, snap);
  resultImg.src = stillCanvas.toDataURL('image/png');
  resultImg.alt = `${snap.count} bubbles · ${copy.en}`;
  resultCopy.innerHTML = `<strong>${snap.count}</strong><span class="lines">${copy.en}<br lang="ja">${copy.ja}</span>`;
  result.hidden = false;
  result.dataset.count = String(snap.count);
  const filename = stillFilename(snap.count);
  btnStill.onclick = () => downloadCanvas(stillCanvas, filename);

  const canWebShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof navigator.canShare === 'function';
  btnShare.hidden = !canWebShare;
  if (canWebShare) {
    btnShare.onclick = () => shareCanvasStill(stillCanvas, filename, `${snap.count} bubbles · ${copy.en}`);
  }

  const blob = await stopClip();
  clipBlob = blob;
  if (clipBlob && clipBlob.size > 0) {
    btnClip.hidden = false;
    btnClip.onclick = () => downloadBlob(clipBlob, `pitafilm-${snap.count}.${clipExt}`);
  } else {
    btnClip.hidden = true;
  }
}

function choose(id) {
  lastDevice = id;
  game.start(id, { seed: isDemo ? 0x51a7e : undefined });
}

$('pick-phone').addEventListener('click', () => choose('phone'));
$('pick-switch').addEventListener('click', () => choose('switch'));

action.addEventListener('click', () => {
  if (action.dataset.kind === 'place') game.placeFilm();
  else if (action.dataset.kind === 'done') game.finish();
});

btnMute.addEventListener('click', () => {
  const next = !game.audio.isMuted();
  game.audio.setMuted(next);
  btnMute.setAttribute('aria-pressed', String(next));
  btnMute.querySelector('.icon-sound-on').hidden = next;
  btnMute.querySelector('.icon-sound-off').hidden = !next;
});

btnRetry.addEventListener('click', () => {
  result.hidden = true;
  stillCanvas = null;
  choose(lastDevice);
});

btnDevices.addEventListener('click', async () => {
  await stopClip();
  game.reset();
  result.hidden = true;
  select.hidden = false;
  appEl.dataset.phase = 'select';
  canvas.dataset.phase = 'select';
  hint.hidden = true;
  action.hidden = true;
  counter.hidden = true;
});

$('wordmark').addEventListener('click', () => {
  if (appEl.dataset.phase && appEl.dataset.phase !== 'select') {
    btnDevices.click();
  }
});

function placeIcon() {
  return `<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path fill="currentColor" d="M11 4h2v10.2l3.3-3.3 1.4 1.4L12 18l-5.7-5.7 1.4-1.4L11 14.2V4z"/></svg>`;
}
function checkIcon() {
  return `<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path fill="currentColor" d="M9.2 16.2 4.8 11.8l-1.4 1.4 5.8 5.8 12-12-1.4-1.4z"/></svg>`;
}

if (isDemo) {
  select.hidden = true;
  choose('phone');
  runDemo(game, { sleep }).catch((err) => {
    console.error(err);
  });
}

document.body.addEventListener('touchmove', (e) => {
  if (e.target.closest('#result-actions')) return;
  e.preventDefault();
}, { passive: false });
