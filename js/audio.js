/** Tiny synthesized Foley. Unlocks on the first pointer gesture. */
export function createAudio() {
  let ctx = null;
  let master = null;
  let enabled = true;

  function ensure() {
    if (!enabled) return null;
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.28;
    master.connect(ctx.destination);
    return ctx;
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

  function swipe(speed) {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime;
    const n = c.createBufferSource();
    n.buffer = noiseBuffer(0.2);
    const bp = c.createBiquadFilter();
    bp.type = 'highpass';
    bp.frequency.value = 1200;
    const g = c.createGain();
    const amp = Math.min(0.08, 0.015 + speed * 0.001);
    g.gain.setValueAtTime(amp, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    n.connect(bp).connect(g).connect(master);
    n.start(now); n.stop(now + 0.14);
  }

  return { unlock, peelStart, peelUpdate, peelStop, tack, pop, swipe };
}
