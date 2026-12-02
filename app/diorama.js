// "Shorts explainer" diorama renderer (2D only, no 3D).
// Draws Scene Plan v2 exactly as the AI wrote it. Every frame is a pure function of time t.
// All coordinates are in frame units of 1080×1920 (the style sheet's canvas), scaled to the output size.

const FW = 1080, FH = 1920;
const PAR = { back: 0.45, mid: 1, front: 2 };       // parallax (style sheet "Depth and fills")
const FOCUS_Q = [540, 1150];                         // subjects sit in the lower part of the frame
const FAM = {
  gold: ['#FFEBB1', '#FDDD8A', '#FEC34A'],
  pink: ['#FBC2D9', '#FB9DC1', '#FC659D'],
  rose: ['#FCC0C5', '#F996A1', '#F25267'],
  cyan: ['#D9FCFE', '#AAFBFF', '#5CE7F9'],
  lavender: ['#EFD4FD', '#E0B5FE', '#C281FD'],
  periwinkle: ['#DEEAFE', '#BED0FE', '#87A5FF'],
  green: ['#CEF8B8', '#A8E895', '#70D25B'],
  cream: ['#FAF8E5', '#FBF3D2', '#FBEAB2'],
};
const RED = '#c81e24';

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const lerp = (a, b, p) => a + (b - a) * p;
const ease = (name, p) => {
  p = clamp01(p);
  if (name === 'in') return p * p;
  if (name === 'out') return 1 - (1 - p) * (1 - p);
  return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;   // power2.inOut
};
const out3 = (p) => 1 - Math.pow(1 - clamp01(p), 3);
const backOut = (p, s = 2.2) => { const k = clamp01(p) - 1; return 1 + (s + 1) * k * k * k + s * k * k; };
const hash = (i) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const isDeva = (s) => /[ऀ-ॿ]/.test(s);
const capFont = (s, px) => (isDeva(s) ? `600 ${px}px "Teko", "Noto Sans Devanagari", sans-serif` : `${px}px "Anton", "Bebas Neue", Impact, sans-serif`);
const centerFor = (f, z, q = FOCUS_Q) => [f[0] - (q[0] - 540) / z, f[1] - (q[1] - 960) / z];

export class DioramaRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.tmp = document.createElement('canvas');
    this.tctx = this.tmp.getContext('2d');
    this.assets = new Map();   // id -> { canvas, blurred?, topLuma?, pad?, inner? }
    this.plan = null;
    this.grain = makeGrain();
    this.setSize(720, 1280);
  }

  setSize(W, H) {
    this.W = W; this.H = H;
    this.canvas.width = W; this.canvas.height = H;
    this.tmp.width = W; this.tmp.height = H;
    this.k = W / FW;
  }

  setPlan(plan) {
    this.plan = plan;
    for (const w of plan.worlds) prepCamera(w);
    for (const w of plan.worlds) prepLayers(w);
  }

  duration() {
    const ws = this.plan?.worlds || [];
    return Math.max(ws.length ? ws[ws.length - 1].end : 1, this.audioDuration || 0, 1);
  }

  worldAt(t) {
    const ws = this.plan.worlds;
    for (const w of ws) if (t < w.end) return w;
    return ws[ws.length - 1];
  }

  // ------------------------------------------------------------------ frame
  draw(t) {
    const { ctx, k } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, this.W, this.H);
    if (!this.plan || !this.plan.worlds.length) return;

    const w = this.worldAt(t);
    const { n, shutter } = this.blurSamples(w, t);
    if (n <= 1) {
      this.drawWorld(ctx, w, t);
    } else {
      for (let i = 0; i < n; i++) {
        const tt = Math.max(w.start, t - (i / (n - 1)) * shutter);
        this.tctx.setTransform(1, 0, 0, 1, 0, 0);
        this.tctx.globalAlpha = 1;
        this.tctx.fillStyle = '#111';
        this.tctx.fillRect(0, 0, this.W, this.H);
        this.drawWorld(this.tctx, w, tt);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1 / (i + 1);
        ctx.drawImage(this.tmp, 0, 0);
      }
      ctx.globalAlpha = 1;
    }

    ctx.setTransform(k, 0, 0, k, 0, 0);
    this.drawCaptions(ctx, w, t);
    this.drawPaper(ctx, t);
  }

  /**
   * Soft motion blur: average a few nearby moments, but keep the total smear small
   * (style sheet: gentle moves, blur <= 6-8 px), so it reads as blur, never as copies.
   */
  blurSamples(w, t) {
    const dt = 1 / 30;
    const a = camPose(w, t), b = camPose(w, Math.max(w.start, t - dt));
    // screen movement per frame (frame px), zoom measured at the frame edge
    let disp = Math.hypot((a.cx - b.cx) * a.z, (a.cy - b.cy) * a.z) + Math.abs(Math.log(a.z / b.z)) * 700;
    for (const o of w.objects) {
      const ot = t - o.in;
      if (ot >= 0 && ((o.anim === 'drop' && ot < 0.4) || (o.anim.startsWith('slide') && ot < 0.3))) disp = Math.max(disp, 30);
    }
    const spread = Math.min(disp * 0.5, 7);
    if (spread < 1.5) return { n: 1, shutter: 0 };
    return { n: Math.min(5, 2 + Math.ceil(spread / 2.5)), shutter: (spread / disp) * dt };
  }

  layerTransform(c, w, pose, p) {
    const ex = w.ref[0] + p * (pose.cx - w.ref[0]);
    const ey = w.ref[1] + p * (pose.cy - w.ref[1]);
    const s = this.k * pose.z;
    c.setTransform(s, 0, 0, s, this.k * (540 - pose.z * ex), this.k * (960 - pose.z * ey));
  }

  drawWorld(c, w, t) {
    const pose = camPose(w, t);
    // back layer: backdrop (+ swaps) and back objects
    this.layerTransform(c, w, pose, PAR.back);
    this.drawBackdrop(c, w, t);
    for (const o of w.objects) if (o.layer === 'back') this.drawObject(c, o, t);
    // mid: subject objects + drawn props
    this.layerTransform(c, w, pose, PAR.mid);
    for (const o of w.objects) if (o.layer === 'mid') this.drawObject(c, o, t);
    for (const d of w.drawn) this.drawProp(c, d, t);
    // front: hands, steam, frames + dust motes
    this.layerTransform(c, w, pose, PAR.front);
    for (const o of w.objects) if (o.layer === 'front') this.drawObject(c, o, t);
    if (w.dust) this.drawDust(c, w, t);
    c.globalAlpha = 1;
  }

  drawBackdrop(c, w, t) {
    let id = w.backdrop, prev = null, mix = 1;
    for (const s of w.swaps) {
      if (t >= s.t) { prev = id; id = s.backdrop; mix = clamp01((t - s.t) / Math.max(0.01, s.fade)); }
    }
    if (prev && mix < 1) this.drawPlate(c, w, prev, 1);
    this.drawPlate(c, w, id, prev && mix < 1 ? mix : 1);
  }

  drawPlate(c, w, id, alpha) {
    const a = this.assets.get(id);
    c.globalAlpha = alpha;
    // cover the world plus a margin so parallax never shows an edge
    const M = 0.12;
    const bw = w.WW * (1 + M), bh = w.WH * (1 + M);
    const bx = -w.WW * M / 2, by = -w.WH * M / 2;
    if (a?.canvas) {
      const img = w.blur_back && a.blurred ? a.blurred : a.canvas;
      const s = Math.max(bw / img.width, bh / img.height);
      const dw = img.width * s, dh = img.height * s;
      c.drawImage(img, bx + (bw - dw) / 2, by + (bh - dh) / 2, dw, dh);
    } else {
      c.fillStyle = w.color;
      c.fillRect(bx, by, bw, bh);
      c.fillStyle = 'rgba(255,255,255,0.06)';
      c.font = `900 ${Math.round(w.WW * 0.12)}px Arial, sans-serif`;
      c.textAlign = 'center';
      if (id) c.fillText(id, w.WW / 2, w.WH * 0.2);
      c.textAlign = 'left';
    }
    c.globalAlpha = 1;
  }

  drawObject(c, o, t) {
    if (t < o.in) return;
    let alpha = 1;
    if (o.out != null && t >= o.out) { alpha = 1 - clamp01((t - o.out) / 0.25); if (alpha <= 0) return; }
    const m = animState(o.anim, t - o.in);
    alpha *= m.alpha;

    let id = o.img, prevId = null, mix = 1;
    if (o.swap && t >= o.swap.t) { prevId = o.img; id = o.swap.img; mix = clamp01((t - o.swap.t) / 0.4); }

    c.save();
    c.translate(o.lx + m.dx, o.ly + m.dy);
    const a0 = this.assets.get(id);
    const h = a0?.inner ? o.w * a0.inner[1] / a0.inner[0] : o.w * 0.75;
    if (m.originTop) { c.translate(0, -h * 0.44); c.rotate(((o.rot + m.rot) * Math.PI) / 180); c.translate(0, h * 0.44); }
    else c.rotate(((o.rot + m.rot) * Math.PI) / 180);
    c.scale(m.s, m.s);
    if (prevId && mix < 1) { c.globalAlpha = alpha * (1 - mix); this.blitAsset(c, prevId, o.w); }
    c.globalAlpha = alpha * (prevId ? mix : 1);
    this.blitAsset(c, id, o.w);
    c.restore();
    c.globalAlpha = 1;
  }

  blitAsset(c, id, w) {
    const a = this.assets.get(id);
    if (a?.canvas && a.inner) {
      const s = w / a.inner[0];
      const dw = a.canvas.width * s, dh = a.canvas.height * s;
      const pad = a.pad * s;
      c.drawImage(a.canvas, -a.inner[0] * s / 2 - pad, -a.inner[1] * s / 2 - pad, dw, dh);
    } else {
      const h = w * 0.75;
      c.fillStyle = 'rgba(255,255,255,0.12)';
      roundRect(c, -w / 2, -h / 2, w, h, 24);
      c.fill();
      c.setLineDash([18, 12]);
      c.lineWidth = 5;
      c.strokeStyle = 'rgba(255,250,235,0.7)';
      c.stroke();
      c.setLineDash([]);
      c.fillStyle = 'rgba(255,250,235,0.85)';
      c.font = `${Math.round(w * 0.16)}px "Anton", Impact, sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(id, 0, 0);
      c.textAlign = 'left';
      c.textBaseline = 'alphabetic';
    }
  }

  // ------------------------------------------------------------------ drawn props (code, not images)
  drawProp(c, d, t) {
    if (t < d.in) return;
    let alpha = 1;
    if (d.out != null && t >= d.out) { alpha = 1 - clamp01((t - d.out) / 0.25); if (alpha <= 0) return; }
    const lt = t - d.in;
    c.save();
    c.globalAlpha = alpha;
    switch (d.kind) {
      case 'tag': drawTag(c, d, lt); break;
      case 'check': drawMark(c, d, lt, [[-0.5, 0.02], [-0.14, 0.38], [0.55, -0.42]]); break;
      case 'cross': drawCross(c, d, lt); break;
      case 'thread': drawThread(c, d, lt); break;
      case 'ring': drawRing(c, d, lt); break;
      case 'counter': drawCounter(c, d, lt); break;
      default: break;
    }
    c.restore();
  }

  drawDust(c, w, t) {
    const n = 16;
    for (let i = 0; i < n; i++) {
      const seed = i + w.WW * 0.001 + w.start * 7;
      const life = (t * 0.05 + hash(seed)) % 1;
      const x = hash(seed + 1) * w.WW + Math.sin(t * 0.6 + i) * 30;
      const y = hash(seed + 2) * w.WH - life * 260;
      const r = 5 + hash(seed + 3) * 11;
      const a = (0.16 + hash(seed + 4) * 0.2) * Math.sin(Math.PI * life);
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,248,230,${a})`);
      g.addColorStop(1, 'rgba(255,248,230,0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
  }

  // ------------------------------------------------------------------ captions (style sheet 1.2–1.5, 5)
  activeCaption(w, t) {
    const caps = this.plan.captions;
    let cur = null, next = null;
    for (let i = 0; i < caps.length; i++) {
      if (caps[i].t <= t) { cur = caps[i]; next = caps[i + 1] || null; } else break;
    }
    if (!cur) return null;
    if (cur.t < w.start) return null;                 // captions are cleared by the world cut
    if (cur.end != null && t >= cur.end) return null;
    if (next && t >= next.t) return null;
    return cur;
  }

  drawCaptions(c, w, t) {
    const cap = this.activeCaption(w, t);
    if (!cap) return;
    const fade = clamp01((t - cap.t) / 0.1);
    const glow = clamp01((t - cap.t - 0.1) / 0.1);

    // scrim on bright backdrops only
    const bd = this.assets.get(w.backdrop);
    if (!bd || bd.topLuma == null || bd.topLuma > 70) {
      const g = c.createLinearGradient(0, 0, 0, FH * 0.46);
      g.addColorStop(0, `rgba(0,0,0,${0.4 * fade})`);
      g.addColorStop(0.36 / 0.46, `rgba(0,0,0,${0.35 * fade})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, FW, FH * 0.46);
    }
    if (cap.label) {
      drawCapLine(c, cap.label, 97, 273, ['#FCFAF1', '#FCFAF1', '#F8E7CA'], 'rgba(255,236,200,', fade, glow, false);
    }
    if (cap.accent && t >= cap.accent_t) {
      const fa = clamp01((t - cap.accent_t) / 0.1);
      const ga = clamp01((t - cap.accent_t - 0.1) / 0.1);
      const fam = FAM[cap.color] || FAM.gold;
      const top = cap.label ? 365 : 273;
      drawCapLine(c, cap.accent, 152, top, fam, hexA(fam[2]), fa, ga, true);
    }
  }

  // ------------------------------------------------------------------ paper overlay + vignette + grain
  drawPaper(c, t) {
    // left panel slightly darker, fold ridge at x 680
    c.fillStyle = 'rgba(0,0,0,0.09)';
    c.fillRect(0, 0, 680, FH);
    c.fillStyle = 'rgba(255,250,240,0.22)';
    c.fillRect(679, 0, 1.6, FH);
    c.fillStyle = 'rgba(0,0,0,0.12)';
    c.fillRect(681, 0, 1.6, FH);
    // binder holes
    for (let y = 300; y <= 1840; y += 220) {
      c.fillStyle = 'rgba(0,0,0,0.5)';
      c.beginPath(); c.arc(44, y, 13, 0, Math.PI * 2); c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.10)';
      c.lineWidth = 1.5;
      c.beginPath(); c.arc(44, y + 1, 13, 0.15 * Math.PI, 0.85 * Math.PI); c.stroke();
    }
    // vignette
    const v = c.createRadialGradient(540, 960, 520, 540, 960, 1250);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.32)');
    c.fillStyle = v;
    c.fillRect(0, 0, FW, FH);
    // grain (deterministic per frame)
    const f = Math.floor(t * 30);
    c.globalAlpha = 0.05;
    c.save();
    c.translate(-((f * 73) % 256), -((f * 151) % 256));
    c.fillStyle = c.createPattern(this.grain, 'repeat');
    c.fillRect(0, 0, FW + 256, FH + 256);
    c.restore();
    c.globalAlpha = 1;
  }
}

// ==================================================================== camera
function prepCamera(w) {
  const keys = w.camera.map((c) => {
    const [cx, cy] = centerFor([c.x, c.y], c.zoom);
    return { t: c.t, target: { cx, cy, z: c.zoom }, move: c.move, ease: c.ease, drift: c.drift };
  });
  const first = keys[0];
  const r = clampPose(w, { ...first.target });
  w.ref = [r.cx, r.cy];

  if (w.enter === 'zoom') {
    const z = first.target.z * 3;
    const [cx, cy] = centerFor(w.enter_at, z, [540, 960]);
    keys.unshift({ t: w.start, target: { cx, cy, z }, move: 0, ease: 'inout', drift: 0 });
    first.move = 0.45; first.ease = 'out'; first.t = w.start;
  }
  if (w.exit === 'zoom') {
    const dur = Math.min(0.42, Math.max(0.15, w.end - keys[keys.length - 1].t));
    keys.push({ t: w.end - dur, exitAt: w.exit_at, move: dur, ease: 'in', drift: 0 });
  }
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    k.next = keys[i + 1] ? keys[i + 1].t : w.end;
    k.from = i === 0 ? null : evalKey(keys[i - 1], k.t);
    if (k.exitAt) {
      const z = k.from.z * 3.2;
      const [cx, cy] = centerFor(k.exitAt, z, [540, 960]);
      k.target = { cx, cy, z };
    }
    if (!k.from) k.from = { ...k.target };
  }
  w.keys = keys;
}

function evalKey(k, t) {
  if (k.move > 0 && t < k.t + k.move && k.from) {
    const p = ease(k.ease, (t - k.t) / k.move);
    return {
      cx: lerp(k.from.cx, k.target.cx, p),
      cy: lerp(k.from.cy, k.target.cy, p),
      z: Math.exp(lerp(Math.log(k.from.z), Math.log(k.target.z), p)),
    };
  }
  const hold = k.t + k.move;
  const q = clamp01((t - hold) / Math.max(0.001, k.next - hold));
  return { cx: k.target.cx, cy: k.target.cy, z: k.target.z * (1 + k.drift * q) };
}

function clampPose(w, p) {
  const zmin = Math.max(FW / w.WW, FH / w.WH);
  const z = Math.max(zmin, p.z);
  const hx = 540 / z, hy = 960 / z;
  return {
    z,
    cx: Math.min(w.WW - hx, Math.max(hx, p.cx)),
    cy: Math.min(w.WH - hy, Math.max(hy, p.cy)),
  };
}

export function camPose(w, t) {
  let k = w.keys[0];
  for (const key of w.keys) { if (key.t <= t + 1e-9) k = key; else break; }
  return clampPose(w, evalKey(k, t));
}

/** Objects on the back/front layers are placed as the camera sees them at the moment they appear. */
function prepLayers(w) {
  for (const o of w.objects) {
    const p = PAR[o.layer];
    if (p === 1) { o.lx = o.x; o.ly = o.y; continue; }
    const pose = camPose(w, Math.max(w.start, o.in));
    const ex = w.ref[0] + p * (pose.cx - w.ref[0]);
    const ey = w.ref[1] + p * (pose.cy - w.ref[1]);
    o.lx = o.x - pose.cx + ex;
    o.ly = o.y - pose.cy + ey;
  }
}

// ==================================================================== object entrances
function animState(anim, dt) {
  const m = { dx: 0, dy: 0, rot: 0, s: 1, alpha: 1, originTop: false };
  switch (anim) {
    case 'drop': {
      const p = clamp01(dt / 0.4);
      if (p < 1) m.dy = -1500 * (1 - p * p);
      else { const q = (dt - 0.4) / 0.25; if (q < 1) m.dy = -16 * Math.sin(Math.PI * q); }
      break;
    }
    case 'slide_left': case 'slide_right': case 'slide_up': case 'slide_down': {
      const e = out3(dt / 0.35);
      const off = 900 * (1 - e);
      if (anim === 'slide_left') { m.dx = -off; m.rot = -6 * (1 - e); }
      if (anim === 'slide_right') { m.dx = off; m.rot = 6 * (1 - e); }
      if (anim === 'slide_up') { m.dy = off; m.rot = 4 * (1 - e); }
      if (anim === 'slide_down') { m.dy = -off; m.rot = -4 * (1 - e); }
      break;
    }
    case 'pop': m.s = Math.max(0.001, backOut(dt / 0.25)); break;
    case 'swing': {
      const p = clamp01(dt / 0.9);
      const ks = [[0, -38], [0.35, 6], [0.6, -3], [0.8, 1], [1, 0]];
      for (let i = 1; i < ks.length; i++) {
        if (p <= ks[i][0]) { const q = (p - ks[i - 1][0]) / (ks[i][0] - ks[i - 1][0]); m.rot = lerp(ks[i - 1][1], ks[i][1], ease('inout', q)); break; }
      }
      m.dy = -260 * (1 - out3(p / 0.35));
      m.originTop = true;
      break;
    }
    case 'fade': m.alpha = clamp01(dt / 0.3); break;
    default: break;
  }
  return m;
}

// ==================================================================== captions
function hexA(hex) {
  const v = parseInt(hex.slice(1), 16);
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},`;
}

function drawCapLine(c, text, size, capTop, fam, glowRGBA, alpha, glow, isAccent) {
  if (alpha <= 0) return;
  let px = size;
  c.font = capFont(text, px);
  const tw = c.measureText(text).width;
  if (tw > 885) { px = Math.max(40, Math.floor(size * 885 / tw)); c.font = capFont(text, px); }
  const capH = 0.859 * px;
  let top = capTop;
  if (isAccent && px < size) top = 430 - capH / 2;           // a shrunk accent stays centred on y 430
  const base = top + capH;
  const g = c.createLinearGradient(0, top, 0, base);
  g.addColorStop(0, fam[0]); g.addColorStop(0.5, fam[1]); g.addColorStop(1, fam[2]);
  c.save();
  c.globalAlpha = alpha;
  c.textBaseline = 'alphabetic';
  c.fillStyle = g;
  if (glow > 0) {
    c.shadowColor = `${glowRGBA}${(isAccent ? 0.45 : 0.35) * glow})`;
    c.shadowBlur = isAccent ? 22 : 18;
    c.fillText(text, 98, base);
    c.shadowColor = `rgba(255,244,220,${0.55 * glow})`;
    c.shadowBlur = 4;
  }
  c.fillText(text, 98, base);
  c.restore();
}

// ==================================================================== drawn props
function roundRect(c, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function drawTag(c, d, lt) {
  const m = animState('swing', lt);
  const w = d.w, h = w * 0.46;
  c.translate(d.x, d.y + m.dy);
  c.translate(-w * 0.42, -h * 0.5);                 // pivot at the string hole
  c.rotate(((d.rot + m.rot) * Math.PI) / 180);
  c.translate(w * 0.42, h * 0.5);
  // string
  c.strokeStyle = '#b3261e';
  c.lineWidth = 4;
  c.beginPath();
  c.moveTo(-w * 0.36, 0);
  c.bezierCurveTo(-w * 0.55, -h * 0.4, -w * 0.62, -h * 0.9, -w * 0.5, -h * 1.3);
  c.stroke();
  // body (left end pointed)
  c.save();
  c.shadowColor = 'rgba(0,0,0,0.35)'; c.shadowBlur = 14; c.shadowOffsetX = 8; c.shadowOffsetY = 12;
  c.fillStyle = '#E8D0A4';
  c.beginPath();
  c.moveTo(-w * 0.5, -h * 0.18);
  c.lineTo(-w * 0.34, -h * 0.5);
  c.lineTo(w * 0.5, -h * 0.5);
  c.lineTo(w * 0.5, h * 0.5);
  c.lineTo(-w * 0.34, h * 0.5);
  c.lineTo(-w * 0.5, h * 0.18);
  c.closePath();
  c.fill();
  c.restore();
  c.strokeStyle = 'rgba(120,80,30,0.35)'; c.lineWidth = 2; c.stroke();
  // hole
  c.fillStyle = 'rgba(60,40,20,0.55)';
  c.beginPath(); c.arc(-w * 0.36, 0, h * 0.09, 0, Math.PI * 2); c.fill();
  // text: Permanent Marker, Anton when there are digits
  const digits = /\d/.test(d.text);
  let px = h * (digits ? 0.5 : 0.42);
  const fam = (p) => (isDeva(d.text) ? `600 ${p}px "Teko", sans-serif` : digits ? `${p}px "Anton", Impact, sans-serif` : `${p}px "Permanent Marker", "Comic Sans MS", cursive`);
  c.font = fam(px);
  const maxW = w * 0.62;
  const tw = c.measureText(d.text).width;
  if (tw > maxW) { px *= maxW / tw; c.font = fam(px); }
  c.fillStyle = '#AF100F';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const cx = w * 0.11;
  c.fillText(d.text, cx, -h * 0.04);
  c.fillRect(cx - w * 0.21, h * 0.24, w * 0.42, 5);
  c.textAlign = 'left';
  c.textBaseline = 'alphabetic';
}

function strokePartial(c, pts, p) {
  let total = 0;
  const seg = [];
  for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(l); total += l; }
  let left = total * clamp01(p);
  c.beginPath();
  c.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length && left > 0; i++) {
    const q = Math.min(1, left / seg[i - 1]);
    c.lineTo(lerp(pts[i - 1][0], pts[i][0], q), lerp(pts[i - 1][1], pts[i][1], q));
    left -= seg[i - 1];
  }
  c.stroke();
}

function marker(c, size) {
  c.strokeStyle = RED;
  c.lineWidth = Math.max(6, size * 0.11);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.shadowColor = 'rgba(0,0,0,0.3)';
  c.shadowBlur = 6;
  c.shadowOffsetY = 3;
}

function drawMark(c, d, lt, shape) {
  const s = d.size;
  marker(c, s);
  strokePartial(c, shape.map(([x, y]) => [d.x + x * s, d.y + y * s]), lt / 0.35);
}

function drawCross(c, d, lt) {
  const s = d.size * 0.45;
  marker(c, d.size);
  strokePartial(c, [[d.x - s, d.y - s], [d.x + s, d.y + s]], lt / 0.18);
  if (lt > 0.18) strokePartial(c, [[d.x + s, d.y - s], [d.x - s, d.y + s]], (lt - 0.18) / 0.18);
}

function drawThread(c, d, lt) {
  const [x1, y1] = [d.x, d.y];
  const [x2, y2] = d.to;
  const sag = Math.hypot(x2 - x1, y2 - y1) * 0.12;
  const pts = [];
  for (let i = 0; i <= 32; i++) {
    const p = i / 32;
    pts.push([lerp(x1, x2, p), lerp(y1, y2, p) + Math.sin(Math.PI * p) * sag]);
  }
  c.strokeStyle = '#b3161b';
  c.lineWidth = 6;
  c.lineCap = 'round';
  strokePartial(c, pts, lt / 0.4);
  for (const [x, y, show] of [[x1, y1, true], [x2, y2, lt > 0.4]]) {
    if (!show) continue;
    c.fillStyle = '#8f1014';
    c.beginPath(); c.arc(x, y, 12, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.5)';
    c.beginPath(); c.arc(x - 3, y - 4, 4, 0, Math.PI * 2); c.fill();
  }
}

function drawRing(c, d, lt) {
  marker(c, d.r * 0.6);
  c.lineWidth = Math.max(6, d.r * 0.07);
  c.beginPath();
  c.arc(d.x, d.y, d.r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp01(lt / 0.4));
  c.stroke();
}

function drawCounter(c, d, lt) {
  const p = clamp01(lt / d.dur);
  const v = d.from + (d.value - d.from) * out3(p);
  const decimals = Number.isInteger(d.value) && Number.isInteger(d.from) ? 0 : 1;
  const s = `${d.prefix}${v.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${d.suffix}`;
  const ch = d.size * 1.15, cw = d.size * 0.66, gap = d.size * 0.08;
  const total = s.length * cw + (s.length - 1) * gap;
  let x = d.x - total / 2;
  const top = d.y - ch / 2;
  const pop = backOut(lt / 0.25, 1.6);
  c.translate(d.x, d.y); c.scale(pop, pop); c.translate(-d.x, -d.y);
  for (const chr of s) {
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.45)'; c.shadowBlur = 12; c.shadowOffsetY = 8;
    c.fillStyle = '#1c1d20';
    roundRect(c, x, top, cw, ch, cw * 0.12);
    c.fill();
    c.restore();
    c.fillStyle = 'rgba(255,255,255,0.05)';
    c.fillRect(x, top, cw, ch / 2);
    c.fillStyle = '#F4EBD6';
    c.font = `${Math.round(d.size * 0.95)}px "Anton", Impact, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(chr, x + cw / 2, d.y + d.size * 0.04);
    c.fillStyle = 'rgba(0,0,0,0.55)';
    c.fillRect(x, d.y - 1.5, cw, 3);
    x += cw + gap;
  }
  c.textAlign = 'left';
  c.textBaseline = 'alphabetic';
}

function makeGrain() {
  const g = document.createElement('canvas');
  g.width = g.height = 256;
  const x = g.getContext('2d');
  const img = x.createImageData(256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.floor(hash(i * 0.37) * 255);
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  return g;
}

