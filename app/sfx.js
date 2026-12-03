// SFX: every sound is synthesised in code (no sample files, so no licence issues when the app is sold).
// The plan's "sfx" list ([{t, kind, vol}]) is mixed into one WAV track that plays in the preview
// and goes into the export as a third audio input.

export const SFX_KINDS = {
  whoosh: { label: 'Whoosh (zoom)', lead: 0.32 },
  swish: { label: 'Swish (slide)', lead: 0.08 },
  pop: { label: 'Pop', lead: 0 },
  thud: { label: 'Thud (गिरना)', lead: 0 },
  tick: { label: 'Tick', lead: 0 },
  ticks: { label: 'Ticks (counter)', lead: 0 },
  ding: { label: 'Ding (✓)', lead: 0 },
  buzz: { label: 'Buzz (✗)', lead: 0 },
};

const SR = 48000;

function noise(len, seed = 1) {
  const a = new Float32Array(len);
  let s = seed * 9301 + 49297;
  for (let i = 0; i < len; i++) { s = (s * 9301 + 49297) % 233280; a[i] = (s / 233280) * 2 - 1; }
  return a;
}

/** Render one sound with an OfflineAudioContext. `build(ctx, out)` schedules nodes; returns Float32Array. */
async function synth(seconds, build) {
  const ctx = new OfflineAudioContext(1, Math.ceil(seconds * SR), SR);
  const out = ctx.createGain();
  out.connect(ctx.destination);
  build(ctx, out);
  const buf = await ctx.startRendering();
  return buf.getChannelData(0).slice();
}

function noiseSrc(ctx, seconds, seed) {
  const b = ctx.createBuffer(1, Math.ceil(seconds * SR), SR);
  b.copyToChannel(noise(b.length, seed), 0);
  const s = ctx.createBufferSource();
  s.buffer = b;
  return s;
}

const RECIPES = {
  async whoosh() {
    return synth(0.62, (ctx, out) => {
      const n = noiseSrc(ctx, 0.62, 3);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.1;
      bp.frequency.setValueAtTime(350, 0);
      bp.frequency.exponentialRampToValueAtTime(2600, 0.32);
      bp.frequency.exponentialRampToValueAtTime(500, 0.62);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, 0);
      g.gain.exponentialRampToValueAtTime(0.9, 0.3);
      g.gain.exponentialRampToValueAtTime(0.0001, 0.62);
      n.connect(bp).connect(g).connect(out);
      n.start(0);
    });
  },
  async swish() {
    return synth(0.26, (ctx, out) => {
      const n = noiseSrc(ctx, 0.26, 7);
      const hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.Q.value = 0.8;
      hp.frequency.setValueAtTime(1200, 0);
      hp.frequency.exponentialRampToValueAtTime(4500, 0.2);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, 0);
      g.gain.exponentialRampToValueAtTime(0.55, 0.07);
      g.gain.exponentialRampToValueAtTime(0.0001, 0.26);
      n.connect(hp).connect(g).connect(out);
      n.start(0);
    });
  },
  async pop() {
    return synth(0.16, (ctx, out) => {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(820, 0);
      o.frequency.exponentialRampToValueAtTime(200, 0.09);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, 0);
      g.gain.exponentialRampToValueAtTime(0.8, 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, 0.15);
      o.connect(g).connect(out);
      o.start(0); o.stop(0.16);
    });
  },
  async thud() {
    return synth(0.32, (ctx, out) => {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(140, 0);
      o.frequency.exponentialRampToValueAtTime(48, 0.22);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, 0);
      g.gain.exponentialRampToValueAtTime(1, 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, 0.3);
      o.connect(g).connect(out);
      const n = noiseSrc(ctx, 0.08, 11);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
      const gn = ctx.createGain();
      gn.gain.setValueAtTime(0.5, 0);
      gn.gain.exponentialRampToValueAtTime(0.0001, 0.07);
      n.connect(lp).connect(gn).connect(out);
      o.start(0); o.stop(0.32); n.start(0);
    });
  },
  async tick() {
    return synth(0.05, (ctx, out) => {
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 2200;
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1500;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.35, 0);
      g.gain.exponentialRampToValueAtTime(0.0001, 0.035);
      o.connect(hp).connect(g).connect(out);
      o.start(0); o.stop(0.05);
    });
  },
  async ding() {
    return synth(1.1, (ctx, out) => {
      for (const [f, a] of [[1320, 0.5], [2640, 0.16], [3960, 0.06]]) {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, 0);
        g.gain.exponentialRampToValueAtTime(a, 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, 1.05);
        o.connect(g).connect(out);
        o.start(0); o.stop(1.1);
      }
    });
  },
  async buzz() {
    return synth(0.3, (ctx, out) => {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 120;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, 0);
      g.gain.exponentialRampToValueAtTime(0.3, 0.01);
      g.gain.setValueAtTime(0.3, 0.2);
      g.gain.exponentialRampToValueAtTime(0.0001, 0.28);
      o.connect(lp).connect(g).connect(out);
      o.start(0); o.stop(0.3);
    });
  },
};

const cache = new Map();
async function sound(kind) {
  if (!cache.has(kind)) cache.set(kind, RECIPES[kind]());
  return cache.get(kind);
}

/**
 * Automatic, sparse SFX from the plan (used when Claude gave no "sfx" list):
 * whoosh on zoom-through, thud/pop/swish on object entrances, ding/buzz on ✓/✗, ticks on counters.
 */
export function autoSfx(plan) {
  const ev = [];
  plan.worlds.forEach((w, i) => {
    if (i > 0 && (w.enter === 'zoom' || plan.worlds[i - 1].exit === 'zoom')) ev.push({ t: w.start, kind: 'whoosh', vol: 0.8, pri: 3 });
    for (const o of w.objects) {
      if (o.in <= w.start + 0.01) continue;
      if (o.anim === 'drop') ev.push({ t: o.in + 0.4, kind: 'thud', vol: 0.7, pri: 2 });
      else if (o.anim === 'pop') ev.push({ t: o.in, kind: 'pop', vol: 0.6, pri: 2 });
      else if (o.anim.startsWith('slide') || o.anim === 'swing') ev.push({ t: o.in, kind: 'swish', vol: 0.5, pri: 1 });
    }
    for (const d of w.drawn) {
      if (d.kind === 'check') ev.push({ t: d.in, kind: 'ding', vol: 0.6, pri: 2 });
      else if (d.kind === 'cross') ev.push({ t: d.in, kind: 'buzz', vol: 0.5, pri: 2 });
      else if (d.kind === 'counter') ev.push({ t: d.in, kind: 'ticks', vol: 0.5, dur: d.dur, pri: 2 });
      else if (d.kind === 'tag') ev.push({ t: d.in, kind: 'pop', vol: 0.4, pri: 1 });
    }
  });
  // keep it sparse: never two sounds within 0.35 s (higher priority wins)
  ev.sort((a, b) => a.t - b.t || b.pri - a.pri);
  const kept = [];
  for (const e of ev) {
    const prev = kept[kept.length - 1];
    if (prev && e.t - prev.t < 0.35) { if (e.pri > prev.pri) kept[kept.length - 1] = e; continue; }
    kept.push(e);
  }
  return kept.map(({ t, kind, vol, dur }) => ({ t: +t.toFixed(2), kind, vol, ...(dur ? { dur } : {}) }));
}

/** Mix the events into one mono track of `duration` seconds; returns a WAV Blob (or null when empty). */
export async function renderSfxTrack(events, duration, master = 1) {
  if (!events?.length || master <= 0 || duration <= 0) return null;
  const len = Math.ceil(duration * SR);
  const mix = new Float32Array(len);
  const add = (buf, startSec, vol) => {
    const s0 = Math.round(startSec * SR);
    for (let i = 0; i < buf.length; i++) {
      const j = s0 + i;
      if (j < 0) continue;
      if (j >= len) break;
      mix[j] += buf[i] * vol;
    }
  };
  for (const e of events) {
    if (!SFX_KINDS[e.kind]) continue;
    const vol = Math.max(0, Math.min(1.5, e.vol ?? 0.7)) * master;
    if (e.kind === 'ticks') {
      const tk = await sound('tick');
      const dur = Math.max(0.2, e.dur || 1.2);
      for (let t = 0; t < dur; t += 0.09) add(tk, e.t + t, vol);
      add(await sound('pop'), e.t + dur, vol * 0.7);
      continue;
    }
    add(await sound(e.kind), e.t - SFX_KINDS[e.kind].lead, vol);
  }
  // soft limiter so stacked sounds never clip
  for (let i = 0; i < len; i++) { const x = mix[i]; mix[i] = Math.tanh(x * 0.9); }
  return wavBlob(mix);
}

function wavBlob(f32) {
  const n = f32.length;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE');
  w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, f32[i])) * 32767, true);
  return new Blob([buf], { type: 'audio/wav' });
}
