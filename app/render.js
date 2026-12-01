// Frame renderer: every frame is a pure function of time t.
// Image + Ken Burns motion, transitions, Hindi motion graphics, word-by-word captions.

const FONT = '"Noto Sans Devanagari", "Mukta", Arial, sans-serif';
const ORANGE = '#ff6b00';

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const easeOutCubic = (x) => 1 - Math.pow(1 - clamp01(x), 3);
const easeInOutSine = (x) => -(Math.cos(Math.PI * clamp01(x)) - 1) / 2;
const easeOutBack = (x) => {
  const c1 = 1.70158, c3 = c1 + 1, k = clamp01(x) - 1;
  return 1 + c3 * k * k * k + c1 * k * k;
};

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.plan = { scenes: [] };
    this.words = [];
    this.images = new Map(); // scene id -> ImageBitmap
    this.opts = { captions: true, watermark: true };
    this.setSize(720, 1280);
  }

  setSize(W, H) {
    this.W = W; this.H = H;
    this.canvas.width = W; this.canvas.height = H;
    this.u = Math.min(W, H) / 720;
    this.portrait = H > W;
  }

  duration() {
    const s = this.plan.scenes;
    const a = s.length ? s[s.length - 1].end : 0;
    const b = this.words.length ? this.words[this.words.length - 1].end : 0;
    return Math.max(a, b, this.audioDuration || 0, 1);
  }

  sceneIndexAt(t) {
    const s = this.plan.scenes;
    for (let i = 0; i < s.length; i++) if (t < s[i].end) return i;
    return s.length - 1;
  }

  // ---------------------------------------------------------------- frame
  draw(t) {
    const { ctx, W, H } = this;
    ctx.save();
    ctx.fillStyle = '#080b0f';
    ctx.fillRect(0, 0, W, H);

    const scenes = this.plan.scenes;
    if (scenes.length) {
      const i = this.sceneIndexAt(t);
      const sc = scenes[i];
      const local = t - sc.start;
      const prev = scenes[i - 1];
      const TD = 0.45;

      if (prev && local < TD && sc.transition !== 'cut') {
        const p = easeInOutSine(local / TD);
        if (sc.transition === 'fade') {
          this.drawImageLayer(prev, t);
          ctx.globalAlpha = p;
          this.drawImageLayer(sc, t);
          ctx.globalAlpha = 1;
        } else if (sc.transition === 'slide') {
          ctx.save(); ctx.translate(-W * p, 0); this.drawImageLayer(prev, t); ctx.restore();
          ctx.save(); ctx.translate(W * (1 - p), 0); this.drawImageLayer(sc, t); ctx.restore();
        } else {
          this.drawImageLayer(sc, t);
        }
      } else {
        this.drawImageLayer(sc, t);
      }

      this.drawShade();
      this.drawGraphic(sc, local);

      if (sc.transition === 'flash' && prev && local < 0.35) {
        ctx.fillStyle = `rgba(255,255,255,${(1 - local / 0.35) * 0.9})`;
        ctx.fillRect(0, 0, W, H);
      }
    }

    if (this.opts.captions) this.drawCaptions(t);
    if (this.opts.watermark) this.drawWatermark();
    ctx.restore();
  }

  drawImageLayer(sc, t) {
    const { ctx, W, H } = this;
    const img = this.images.get(sc.id);
    const dur = Math.max(0.1, sc.end - sc.start);
    const p = easeInOutSine((t - sc.start) / dur);
    if (!img) { this.drawPlaceholder(sc); return; }

    const base = Math.max(W / img.width, H / img.height);
    let z = 1.12, fx = 0, fy = 0; // fx/fy in [-1, 1] of available overscan
    switch (sc.motion) {
      case 'zoom_in': z = 1 + 0.18 * p; break;
      case 'zoom_out': z = 1.18 - 0.18 * p; break;
      case 'pan_left': fx = 1 - 2 * p; break;
      case 'pan_right': fx = -1 + 2 * p; break;
      case 'pan_up': fy = 1 - 2 * p; break;
      case 'pan_down': fy = -1 + 2 * p; break;
      default: z = 1.04; break;
    }
    const s = base * z;
    const dw = img.width * s, dh = img.height * s;
    const ox = (dw - W) / 2, oy = (dh - H) / 2;
    ctx.drawImage(img, -ox + fx * ox, -oy + fy * oy, dw, dh);
  }

  drawPlaceholder(sc) {
    const { ctx, W, H, u } = this;
    const g = ctx.createLinearGradient(0, 0, W, H);
    const hue = (sc.id * 47) % 360;
    g.addColorStop(0, `hsl(${hue} 25% 16%)`);
    g.addColorStop(1, `hsl(${(hue + 40) % 360} 30% 8%)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.font = `900 ${220 * u}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(sc.id), W / 2, H * 0.4);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = `700 ${26 * u}px ${FONT}`;
    ctx.fillText(`Scene ${sc.id}: image attach करें`, W / 2, H * 0.4 + 150 * u);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  drawShade() {
    const { ctx, W, H } = this;
    const g = ctx.createLinearGradient(0, H * 0.55, 0, H);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = g;
    ctx.fillRect(0, H * 0.55, W, H * 0.45);
  }

  // ---------------------------------------------------------------- text helpers
  wrap(text, maxW) {
    const words = String(text).split(/\s+/).filter(Boolean);
    const lines = [];
    let line = '';
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (this.ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
    }
    if (line) lines.push(line);
    return lines;
  }

  roundRect(x, y, w, h, r) {
    const c = this.ctx;
    r = Math.min(r, h / 2, w / 2);
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  // ---------------------------------------------------------------- motion graphics
  drawGraphic(sc, local) {
    const dur = sc.end - sc.start;
    const outA = clamp01((dur - local) / 0.3);
    const { ctx } = this;
    ctx.save();
    ctx.globalAlpha = outA;
    switch (sc.text_style) {
      case 'title': this.gTitle(sc, local); break;
      case 'keyword': this.gKeyword(sc, local); break;
      case 'rolling': this.gRolling(sc, local); break;
      case 'lower_third': this.gLowerThird(sc, local); break;
      case 'counter': this.gCounter(sc, local, dur); break;
      default: break;
    }
    ctx.restore();
  }

  gTitle(sc, local) {
    const { ctx, W, H, u } = this;
    if (!sc.headline) return;
    const a = easeOutCubic(local / 0.6);
    ctx.fillStyle = `rgba(0,0,0,${0.45 * a})`;
    ctx.fillRect(0, 0, W, H);
    const size = (this.portrait ? 78 : 72) * u;
    ctx.font = `800 ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    const lines = this.wrap(sc.headline, W - 100 * u).slice(0, 3);
    const lh = size * 1.3;
    const y0 = H * 0.45 - ((lines.length - 1) * lh) / 2 + (1 - a) * 40 * u;
    ctx.save();
    ctx.globalAlpha *= a;
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 20 * u;
    ctx.fillStyle = '#fff';
    lines.forEach((l, i) => ctx.fillText(l, W / 2, y0 + i * lh));
    ctx.restore();
    const bw = 160 * u * easeOutCubic((local - 0.3) / 0.5);
    ctx.fillStyle = ORANGE;
    ctx.fillRect(W / 2 - bw / 2, y0 + (lines.length - 1) * lh + 32 * u, bw, 8 * u);
    ctx.textAlign = 'left';
  }

  gKeyword(sc, local) {
    const { ctx, W, H, u } = this;
    if (!sc.headline) return;
    const s = easeOutBack(local / 0.45);
    const size = (this.portrait ? 92 : 84) * u;
    ctx.font = `800 ${size}px ${FONT}`;
    const lines = this.wrap(sc.headline, W - 140 * u).slice(0, 2);
    const tw = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const lh = size * 1.25;
    const bh = lines.length * lh + 30 * u;
    const cy = H * 0.42;
    ctx.save();
    ctx.translate(W / 2, cy);
    ctx.scale(s, s);
    ctx.rotate((-2 * Math.PI) / 180);
    ctx.fillStyle = ORANGE;
    this.roundRect(-tw / 2 - 30 * u, -bh / 2, tw + 60 * u, bh, 18 * u);
    ctx.fill();
    ctx.fillStyle = '#000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((l, i) => ctx.fillText(l, 0, (i - (lines.length - 1) / 2) * lh + size * 0.08));
    ctx.restore();
  }

  gRolling(sc, local) {
    const { ctx, W, H, u } = this;
    let words = sc.rolling_words.length ? [...sc.rolling_words] : String(sc.headline).split(/\s+/);
    const hl = sc.highlight || words[words.length - 1] || '';
    if (!words.includes(hl)) words.push(hl);
    // land on highlight after passing the list twice
    const reel = [...words, ...words.filter((w) => w !== hl), hl];
    const target = reel.length - 1;
    const pos = target * easeOutCubic(local / 1.8);
    const size = (this.portrait ? 72 : 64) * u;
    const ih = size * 1.45;
    const cy = H * 0.44;

    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(0, cy - ih * 2.2, W, ih * 4.4);

    if (sc.headline && sc.headline !== hl) {
      ctx.font = `700 ${34 * u}px ${FONT}`;
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.fillText(sc.headline, W / 2, cy - ih * 2.2 - 24 * u);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, cy - ih * 2.2, W, ih * 4.4);
    ctx.clip();
    ctx.font = `800 ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const settled = local > 1.8;
    for (let i = 0; i < reel.length; i++) {
      const d = i - pos;
      if (Math.abs(d) > 2.5) continue;
      const y = cy + d * ih;
      const isHit = settled && i === target;
      if (isHit) {
        const tw = ctx.measureText(reel[i]).width;
        const pop = easeOutBack((local - 1.8) / 0.35);
        ctx.save();
        ctx.translate(W / 2, y);
        ctx.scale(pop, pop);
        ctx.fillStyle = ORANGE;
        this.roundRect(-tw / 2 - 28 * u, -ih / 2 + 6 * u, tw + 56 * u, ih - 12 * u, 14 * u);
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = '#000';
      } else {
        ctx.fillStyle = `rgba(255,255,255,${Math.max(0.15, 1 - Math.abs(d) * 0.4)})`;
      }
      ctx.fillText(reel[i], W / 2, y + size * 0.06);
    }
    ctx.restore();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  gLowerThird(sc, local) {
    const { ctx, W, H, u } = this;
    if (!sc.headline) return;
    const a = easeOutCubic(local / 0.5);
    const x = 40 * u - (1 - a) * 300 * u;
    const y = this.portrait ? H * 0.6 : H * 0.6;
    ctx.font = `800 ${44 * u}px ${FONT}`;
    const w1 = ctx.measureText(sc.headline).width;
    ctx.font = `400 ${28 * u}px ${FONT}`;
    const w2 = sc.subtext ? ctx.measureText(sc.subtext).width : 0;
    const bw = Math.min(W - 80 * u, Math.max(w1, w2) + 60 * u);
    const bh = sc.subtext ? 118 * u : 80 * u;
    ctx.fillStyle = 'rgba(10,13,18,0.88)';
    this.roundRect(x, y, bw, bh, 10 * u);
    ctx.fill();
    ctx.fillStyle = ORANGE;
    ctx.fillRect(x, y, 10 * u, bh);
    ctx.fillStyle = '#fff';
    ctx.font = `800 ${44 * u}px ${FONT}`;
    ctx.fillText(sc.headline, x + 32 * u, y + 56 * u);
    if (sc.subtext) {
      ctx.fillStyle = '#c7cbd1';
      ctx.font = `400 ${28 * u}px ${FONT}`;
      ctx.fillText(sc.subtext, x + 32 * u, y + 98 * u);
    }
  }

  gCounter(sc, local, dur) {
    const { ctx, W, H, u } = this;
    const c = sc.counter || { from: 0, to: Number(String(sc.headline).replace(/[^\d.]/g, '')) || 100, prefix: '', suffix: '' };
    const p = easeOutCubic(local / Math.max(0.6, Math.min(2.2, dur * 0.7)));
    const v = c.from + (c.to - c.from) * p;
    const decimals = Number.isInteger(c.to) && Number.isInteger(c.from) ? 0 : 1;
    const str = `${c.prefix}${v.toLocaleString('en-IN', { maximumFractionDigits: decimals, minimumFractionDigits: decimals })}${c.suffix}`;
    const cy = H * 0.42;
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, cy - 140 * u, W, 260 * u);
    ctx.textAlign = 'center';
    ctx.font = `800 ${(this.portrait ? 140 : 130) * u}px ${FONT}`;
    ctx.fillStyle = ORANGE;
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 16 * u;
    ctx.fillText(str, W / 2, cy + 30 * u);
    ctx.shadowBlur = 0;
    if (sc.headline) {
      ctx.font = `700 ${38 * u}px ${FONT}`;
      ctx.fillStyle = '#fff';
      ctx.fillText(sc.headline, W / 2, cy + 95 * u);
    }
    ctx.textAlign = 'left';
  }

  // ---------------------------------------------------------------- captions
  drawCaptions(t) {
    const { ctx, W, H, u, words } = this;
    if (!words.length) return;
    let wi = -1;
    for (let i = 0; i < words.length; i++) {
      if (words[i].start <= t) wi = i; else break;
    }
    if (wi < 0 || t > words[wi].end + 0.6) return;

    // group: up to N words from the same cue
    const N = this.portrait ? 4 : 6;
    const cue = words[wi].cue;
    let first = wi;
    while (first > 0 && words[first - 1].cue === cue) first--;
    const groupStart = first + Math.floor((wi - first) / N) * N;
    const group = [];
    for (let i = groupStart; i < words.length && group.length < N && words[i].cue === cue; i++) group.push(i);

    const size = (this.portrait ? 50 : 44) * u;
    ctx.font = `800 ${size}px ${FONT}`;
    const space = ctx.measureText(' ').width;
    const maxW = W - 100 * u;
    // layout lines
    const lines = [[]];
    let lw = 0;
    for (const i of group) {
      const w = ctx.measureText(words[i].w).width;
      if (lw + w > maxW && lines[lines.length - 1].length) { lines.push([]); lw = 0; }
      lines[lines.length - 1].push({ i, w });
      lw += w + space;
    }
    const lh = size * 1.35;
    const yBase = H * (this.portrait ? 0.8 : 0.86) - ((lines.length - 1) * lh) / 2;

    lines.forEach((line, li) => {
      const total = line.reduce((a, x) => a + x.w, 0) + space * (line.length - 1);
      let x = (W - total) / 2;
      const y = yBase + li * lh;
      for (const { i, w } of line) {
        const isNow = i === wi;
        const spoken = i <= wi;
        if (isNow) {
          const pop = easeOutBack((t - words[i].start) / 0.18);
          ctx.save();
          ctx.translate(x + w / 2, y - size * 0.3);
          ctx.scale(0.9 + 0.1 * pop, 0.9 + 0.1 * pop);
          ctx.fillStyle = ORANGE;
          this.roundRect(-w / 2 - 10 * u, -size * 0.62, w + 20 * u, size * 1.2, 10 * u);
          ctx.fill();
          ctx.fillStyle = '#000';
          ctx.textAlign = 'center';
          ctx.fillText(words[i].w, 0, size * 0.3);
          ctx.restore();
        } else {
          ctx.lineWidth = 8 * u;
          ctx.lineJoin = 'round';
          ctx.strokeStyle = 'rgba(0,0,0,0.75)';
          ctx.strokeText(words[i].w, x, y);
          ctx.fillStyle = spoken ? '#ffffff' : 'rgba(255,255,255,0.5)';
          ctx.fillText(words[i].w, x, y);
        }
        x += w + space;
      }
    });
    ctx.textAlign = 'left';
  }

  drawWatermark() {
    const { ctx, W, u } = this;
    ctx.font = `800 ${22 * u}px ${FONT}`;
    const a = 'PROCESS', b = ' BHARAT';
    const w = ctx.measureText(a + b).width;
    const x = W - w - 30 * u, y = 52 * u;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    this.roundRect(x - 14 * u, y - 30 * u, w + 28 * u, 42 * u, 21 * u);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillText(a, x, y);
    ctx.fillStyle = ORANGE;
    ctx.fillText(b, x + ctx.measureText(a).width, y);
  }
}

/** Decode an image Blob into an ImageBitmap, downscaled so phones don't run out of memory. */
export async function loadImage(blob, maxSide = 2200) {
  const bmp = await createImageBitmap(blob);
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  if (s >= 1) return bmp;
  const small = await createImageBitmap(bmp, {
    resizeWidth: Math.round(bmp.width * s), resizeHeight: Math.round(bmp.height * s), resizeQuality: 'high',
  });
  bmp.close?.();
  return small;
}
