// audio.js — procedural WebAudio: engine drone that follows throttle, wind noise that follows
// speed, a chime when a beacon is scored and a thud on contact. Starts on the first key or click.

export function makeAudio() {
  const ctxRef = { ctx: null, master: null, engine: null, engineGain: null, wind: null, windGain: null, muted: false };
  let chimeAt = 0;

  function ensure() {
    if (ctxRef.ctx) return ctxRef.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC();
    ctxRef.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = 0.55;
    master.connect(ctx.destination);
    ctxRef.master = master;

    // engine: two detuned saws through a lowpass
    const eg = ctx.createGain();
    eg.gain.value = 0.0;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 620;
    lp.Q.value = 3.5;
    const o1 = ctx.createOscillator();
    o1.type = 'sawtooth';
    o1.frequency.value = 74;
    const o2 = ctx.createOscillator();
    o2.type = 'square';
    o2.frequency.value = 111;
    const og2 = ctx.createGain();
    og2.gain.value = 0.35;
    o1.connect(lp);
    o2.connect(og2);
    og2.connect(lp);
    lp.connect(eg);
    eg.connect(master);
    o1.start();
    o2.start();
    ctxRef.engine = { o1, o2, lp };
    ctxRef.engineGain = eg;

    // wind: bandpassed noise
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = 0.96 * last + 0.04 * white;
      data[i] = last * 4.2;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    bp.Q.value = 0.7;
    const wg = ctx.createGain();
    wg.gain.value = 0.0;
    src.connect(bp);
    bp.connect(wg);
    wg.connect(master);
    src.start();
    ctxRef.wind = { bp };
    ctxRef.windGain = wg;
    return ctx;
  }

  function update(plane, dt) {
    if (!ctxRef.ctx || ctxRef.muted) return;
    const ctx = ctxRef.ctx;
    const e = ctxRef.engine;
    const g = ctxRef.engineGain;
    if (e && g) {
      const f = 54 + plane.throttle * 96 + plane.speed * 0.22;
      e.o1.frequency.setTargetAtTime(f, ctx.currentTime, 0.12);
      e.o2.frequency.setTargetAtTime(f * 1.503, ctx.currentTime, 0.12);
      e.lp.frequency.setTargetAtTime(420 + plane.throttle * 900, ctx.currentTime, 0.15);
      g.gain.setTargetAtTime(0.028 + plane.throttle * 0.05, ctx.currentTime, 0.14);
    }
    if (ctxRef.windGain) {
      ctxRef.windGain.gain.setTargetAtTime(clamp01(plane.speed / 200) * 0.10, ctx.currentTime, 0.2);
      if (ctxRef.wind) ctxRef.wind.bp.frequency.setTargetAtTime(600 + plane.speed * 5, ctx.currentTime, 0.2);
    }
    void dt;
  }

  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

  function blip(freq, dur, type = 'sine', gain = 0.22) {
    const ctx = ensure();
    if (!ctx || ctxRef.muted) return;
    const now = ctx.currentTime;
    if (now - chimeAt < 0.02) return;
    chimeAt = now;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(gain, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    o.connect(g);
    g.connect(ctxRef.master);
    o.start(now);
    o.stop(now + dur + 0.05);
  }

  function chime() {
    blip(880, 0.28, 'triangle', 0.2);
    setTimeout(() => blip(1320, 0.24, 'triangle', 0.14), 90);
  }

  function thud() {
    const ctx = ensure();
    if (!ctx || ctxRef.muted) return;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(180, now);
    o.frequency.exponentialRampToValueAtTime(48, now + 0.32);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.34, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    o.connect(g);
    g.connect(ctxRef.master);
    o.start(now);
    o.stop(now + 0.4);
  }

  function toggleMute() {
    ctxRef.muted = !ctxRef.muted;
    if (ctxRef.master && ctxRef.ctx) {
      ctxRef.master.gain.setTargetAtTime(ctxRef.muted ? 0 : 0.55, ctxRef.ctx.currentTime, 0.08);
    }
    return ctxRef.muted;
  }

  return {
    ensure,
    update,
    chime,
    thud,
    toggleMute,
    get muted() {
      return ctxRef.muted;
    },
  };
}
