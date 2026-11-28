# PitaFilm

**PitaFilm** (ピタフィルム) is a no-account browser toy: peel a screen-protector film, align it on a phone or a Nintendo Switch, drop it, and squeegee the bubbles.

A 10-second clip or a result still should make sense without reading any language. Remaining bubbles are scored playfully, never as a fail.

## Play

Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 4173
```

Then visit `http://localhost:4173`. A static host (Vercel, GitHub Pages, or any file server) works the same way — there is no build step, no account, and no backend.

1. Choose a phone or a Switch.
2. Drag the coral tab to peel the backing.
3. Drag the film to align it (drag a corner, or use two fingers, to rotate). Flick down or tap the downward button to place it.
4. Drag the card to push bubbles. Some may stay, especially after a messy peel or a crooked drop.
5. Tap the check, then save the 9:16 still (and a short clip if the browser can record). Tap retry to peel again.

## Project layout

- `index.html`, `css/`, `js/` — the toy (static ES modules).
- `scripts/record-demo.mjs` — Playwright pass that writes a vertical demo clip and a sample result still into `artifacts/`.
- `artifacts/` — checked-in sample clip and still.

## Record sample artifacts

```bash
npx playwright install chromium
node scripts/record-demo.mjs
```
