#!/usr/bin/env node
/**
 * Drive ?demo=1 in a 9:16 Chromium viewport, save a vertical clip and a result still.
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdir, copyFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const artifacts = path.join(root, 'artifacts');
const deliver = '/workspace/screenfilm-deliverables';
const rawDir = path.join(artifacts, '_raw');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.md': 'text/markdown',
};

function startServer(port) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://127.0.0.1:${port}`);
      let rel = decodeURIComponent(url.pathname);
      if (rel === '/') rel = '/index.html';
      const file = path.normalize(path.join(root, rel));
      if (!file.startsWith(root)) {
        res.writeHead(403); res.end(); return;
      }
      const data = await readFile(file);
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404); res.end('not found');
    }
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: 'inherit' });
    p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}`))));
  });
}

const port = Number(process.env.PORT || 4174);
const server = await startServer(port);
await mkdir(rawDir, { recursive: true });
await mkdir(artifacts, { recursive: true });
await mkdir(deliver, { recursive: true });

const browser = await chromium.launch({
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required'],
});
const context = await browser.newContext({
  viewport: { width: 720, height: 1280 },
  deviceScaleFactor: 2,
  recordVideo: { dir: rawDir, size: { width: 720, height: 1280 } },
});
const page = await context.newPage();
await page.goto(`http://127.0.0.1:${port}/?demo=1`, { waitUntil: 'networkidle' });
await page.waitForSelector('#result:not([hidden])', { timeout: 25000 });
await page.waitForTimeout(2000);
const stillPath = path.join(artifacts, 'pitafilm-result.png');
const img = page.locator('#result-img');
await img.screenshot({ path: stillPath, type: 'png' });
// also grab the raw still data URL dimensions by evaluating if needed
const count = await page.locator('#result').getAttribute('data-count');
await page.waitForTimeout(400);
await context.close();
await browser.close();

const videos = [];
const { readdir } = await import('node:fs/promises');
for (const f of await readdir(rawDir)) {
  if (f.endsWith('.webm')) videos.push(path.join(rawDir, f));
}
if (!videos.length) {
  server.close();
  throw new Error('Playwright did not write a video');
}
videos.sort((a, b) => a.localeCompare(b));
const webm = videos[videos.length - 1];
const mp4 = path.join(artifacts, 'pitafilm-demo.mp4');
await run('ffmpeg', [
  '-y', '-i', webm,
  '-an',
  '-vf', 'scale=720:1280,fps=30,format=yuv420p',
  '-c:v', 'libx264',
  '-preset', 'slow',
  '-crf', '20',
  '-movflags', '+faststart',
  '-t', '18',
  mp4,
]);

await copyFile(stillPath, path.join(deliver, 'pitafilm-result.png'));
await copyFile(mp4, path.join(deliver, 'pitafilm-demo.mp4'));

const stillStat = await stat(stillPath);
const vidStat = await stat(mp4);
console.log(JSON.stringify({
  count: count ?? null,
  still: stillPath,
  clip: mp4,
  stillBytes: stillStat.size,
  clipBytes: vidStat.size,
}, null, 2));

server.close();
