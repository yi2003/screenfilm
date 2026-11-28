/** Timed autoplay used by the artifact recorder and ?demo=1. */
export async function runDemo(game, { sleep }) {
  await sleep(900);
  let tab = game.getTab();
  game.synth.down(tab.x, tab.y);
  const reach = Math.hypot(game.getFilm().w, game.getFilm().h) * 0.98;
  const steps = 70;
  for (let i = 1; i <= steps; i++) {
    if (game.getPhase() !== 'peel') break;
    const t = i / steps;
    const ease = t * t * (3 - 2 * t);
    const x = tab.x + 80 * ease + Math.sin(t * 5) * 6;
    const y = tab.y + reach * 0.9 * ease;
    game.synth.move(x, y);
    await sleep(50);
  }
  const end = { x: tab.x + 80, y: tab.y + reach * 0.9 };
  game.synth.up(end.x, end.y);
  if (game.getPhase() === 'peel') game.finishPeel();
  await sleep(500);

  const f = game.getFilm();
  const c = { x: f.x + f.w / 2, y: f.y + f.h * 0.42 };
  game.synth.down(c.x, c.y);
  for (let i = 1; i <= 26; i++) {
    if (game.getPhase() !== 'align') break;
    const t = i / 26;
    game.synth.move(c.x + 12 * t, c.y + 9 * t);
    await sleep(40);
  }
  game.synth.up(c.x + 12, c.y + 9);
  game.setOffset({ x: 7, y: 5, angle: 0.03 });
  await sleep(450);
  game.placeFilm();
  await sleep(850);

  const film = game.getFilm();
  const strokes = [
    { x0: film.x + 18, y0: film.y + 22, x1: film.x + 18, y1: film.y + film.h - 22 },
    { x0: film.x + film.w * 0.38, y0: film.y + 18, x1: film.x + film.w * 0.38, y1: film.y + film.h - 18 },
    { x0: film.x + 22, y0: film.y + film.h * 0.42, x1: film.x + film.w - 22, y1: film.y + film.h * 0.42 },
  ];
  for (const s of strokes) {
    if (game.getPhase() !== 'squeegee') break;
    game.synth.down(s.x0, s.y0);
    const n = 28;
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      game.synth.move(s.x0 + (s.x1 - s.x0) * t, s.y0 + (s.y1 - s.y0) * t);
      await sleep(38);
    }
    game.synth.up(s.x1, s.y1);
    await sleep(280);
  }
  await sleep(700);
  if (game.getPhase() === 'squeegee') game.finish();
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
