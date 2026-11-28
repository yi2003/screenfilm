/** Tiny synthesized Foley. Unlocks on the first pointer gesture. */
export function createAudio() {
  let ctx = null;
  let master = null;
  let muted = false;

  function ensure() {
    if (muted) return null;
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.28;
    master.connect(ctx.destination);
    return ctx;
  }

  function setMuted(m) {
    muted = !!m;
    if (muted) stopAll();
    if (master && ctx) {
      master.gain.setTargetAtTime(muted ? 0 : 0.28, ctx.currentTime, 0.02);
    }
  }

  function isMuted() {
    return muted;
  }

  async function unlock() {
    const c = ensure();
    if (c && c.state === 'suspended') {
      try { await c.resume(); } catch { /* ignore */ }
    }
  }

  function noiseBuffer(seconds = 0.3) {
    const c = ensure();
    if (!c) return null;
    const n = Math.floor(c.sampleRate * seconds);
    const buf = c.createBuffer(1, n, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < n; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  let peelSrc = null;
  let peelGain = null;
  let peelFilter = null;

  function peelStart() {
    const c = ensure();
    if (!c) return;
    peelStop();
    const src = c.createBufferSource();
    src.buffer = noiseBuffer(2);
    src.loop = true;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800;
    bp.Q.value = 0.7;
    const g = c.createGain();
    g.gain.value = 0.0001;
    src.connect(bp);
    bp.connect(g);
    g.connect(master);
    src.start();
    peelSrc = src;
    peelGain = g;
    peelFilter = bp;
  }

  function peelUpdate(speed) {
    if (!peelGain || !ctx) return;
    const now = ctx.currentTime;
    const amp = Math.min(0.22, 0.02 + speed * 0.004);
    peelGain.gain.setTargetAtTime(amp, now, 0.04);
    if (peelFilter) {
      peelFilter.frequency.setTargetAtTime(900 + Math.min(2400, speed * 40), now, 0.05);
    }
  }

  function peelStop() {
    if (peelGain && ctx) {
      const now = ctx.currentTime;
      peelGain.gain.setTargetAtTime(0.0001, now, 0.06);
    }
    if (peelSrc) {
      const src = peelSrc;
      setTimeout(() => { try { src.stop(); } catch { /* already */ } }, 200);
    }
    peelSrc = null;
    peelGain = null;
    peelFilter = null;
  }

  // Continuous squeegee felt-on-film rub (replaces per-frame buffer spam)
  let swipeSrc = null;
  let swipeGain = null;
  let swipeFilter = null;

  function swipeStart() {
    const c = ensure();
    if (!c) return;
    swipeStop();
    const src = c.createBufferSource();
    src.buffer = noiseBuffer(1.5);
    src.loop = true;
    const hp = c.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 1400;
    hp.Q.value = 0.9;
    const g = c.createGain();
    g.gain.value = 0.0001;
    src.connect(hp);
    hp.connect(g);
    g.connect(master);
    src.start();
    swipeSrc = src;
    swipeGain = g;
    swipeFilter = hp;
  }

  function swipeUpdate(speed) {
    if (!swipeGain || !ctx) return;
    const now = ctx.currentTime;
    const amp = speed > 60 ? Math.min(0.11, (speed - 60) * 0.00011) : 0.0001;
    swipeGain.gain.setTargetAtTime(amp, now, 0.035);
    if (swipeFilter) {
      swipeFilter.frequency.setTargetAtTime(1100 + Math.min(2000, speed * 1.4), now, 0.04);
    }
  }

  function swipeStop() {
    if (swipeGain && ctx) {
      swipeGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.04);
    }
    if (swipeSrc) {
      const src = swipeSrc;
      setTimeout(() => { try { src.stop(); } catch { /* already */ } }, 160);
    }
    swipeSrc = null;
    swipeGain = null;
    swipeFilter = null;
  }

  function stopAll() {
    peelStop();
    swipeStop();
  }

  function tack() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(90, now + 0.16);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.35, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    const n = c.createBufferSource();
    n.buffer = noiseBuffer(0.15);
    const nf = c.createBiquadFilter();
    nf.type = 'lowpass';
    nf.frequency.value = 800;
    const ng = c.createGain();
    ng.gain.setValueAtTime(0.12, now);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
    osc.connect(g).connect(master);
    n.connect(nf).connect(ng).connect(master);
    osc.start(now); osc.stop(now + 0.24);
    n.start(now); n.stop(now + 0.15);
  }

  function adhere() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const n = c.createBufferSource();
    n.buffer = noiseBuffer(0.55);
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.6;
    f.frequency.setValueAtTime(320, now);
    f.frequency.exponentialRampToValueAtTime(1400, now + 0.45);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.09, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
    n.connect(f).connect(g).connect(master);
    n.start(now);
    n.stop(now + 0.52);
  }

  function snapTick() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1120, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.025);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.06, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
    osc.connect(g).connect(master);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  function pop() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(740, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.07);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.12, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    osc.connect(g).connect(master);
    osc.start(now); osc.stop(now + 0.1);
  }

  function chime() {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    [880, 1318.5].forEach((freq, i) => {
      const t0 = now + i * 0.075;
      const osc = c.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.09, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.42);
      osc.connect(g).connect(master);
      osc.start(t0);
      osc.stop(t0 + 0.45);
    });
  }

  function swipe(speed) {
    swipeUpdate(speed);
  }

  return {
    unlock,
    setMuted,
    isMuted,
    peelStart,
    peelUpdate,
    peelStop,
    swipeStart,
    swipeUpdate,
    swipeStop,
    stopAll,
    tack,
    adhere,
    snapTick,
    pop,
    chime,
    swipe,
  };
}
