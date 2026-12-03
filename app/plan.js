// Scene Plan v2 ("shorts-explainer" diorama style): normalise whatever the AI returned into a
// safe, complete plan the renderer can draw. Mistakes are fixed and reported, never fatal if avoidable.

import { extractJSON, secondsLoose } from './parse.js';
import { SFX_KINDS, autoSfx } from './sfx.js';

export const FAMILIES = ['gold', 'pink', 'rose', 'cyan', 'lavender', 'periwinkle', 'green', 'cream'];
export const ANIMS = ['drop', 'slide_left', 'slide_right', 'slide_up', 'slide_down', 'pop', 'swing', 'fade', 'none'];
export const DRAWN = ['tag', 'check', 'cross', 'thread', 'ring', 'counter'];
const LAYERS = ['back', 'mid', 'front'];

const n = (v, d) => { const x = secondsLoose(v); return Number.isFinite(x) ? x : d; };
const pt = (v, d) => (Array.isArray(v) && v.length >= 2 ? [n(v[0], d[0]), n(v[1], d[1])] : d);
const pick = (v, list, d) => { const s = String(v ?? '').toLowerCase().trim(); return list.includes(s) ? s : d; };
const str = (v) => (v == null ? '' : String(v));
const hasLatin = (s) => /[A-Za-z]/.test(s) && !/[ऀ-ॿ]/.test(s);

export function kindOf(id) {
  const c = String(id || '').trim().charAt(0).toUpperCase();
  return 'BSO'.includes(c) && c ? c : 'O';
}

export function parsePlan(raw, totalDuration = 0) {
  const root = extractJSON(raw);
  const warnings = [];

  // ------------------------------------------------------------ images
  const images = new Map();
  for (const im of Array.isArray(root.images) ? root.images : []) {
    const id = str(im.id || im.name).replace(/\.(png|jpe?g|webp)$/i, '').trim();
    if (!id) continue;
    const kind = pick(im.kind, ['b', 's', 'o'], kindOf(id).toLowerCase()).toUpperCase();
    images.set(id, {
      id, kind,
      prompt: str(im.prompt),
      key: pick(im.key, ['white', 'white_soft', 'none'], kind === 'O' ? 'white' : 'none'),
      note: str(im.note || im.use),
    });
  }

  // ------------------------------------------------------------ worlds
  let worlds = (Array.isArray(root.worlds) ? root.worlds : [])
    .map((w, i) => ({ raw: w, start: n(w.start, NaN), end: n(w.end, NaN), i }))
    .filter((w) => Number.isFinite(w.start))
    .sort((a, b) => a.start - b.start);
  if (!worlds.length) throw new Error('"worlds" की list खाली है या उसमें "start" नहीं है');

  if (worlds[0].start > 0.05) { warnings.push('पहली world 0 से शुरू नहीं थी, ठीक कर दी'); worlds[0].start = 0; }
  let gaps = 0;
  for (let i = 0; i < worlds.length; i++) {
    const next = worlds[i + 1];
    if (next) {
      if (!Number.isFinite(worlds[i].end) || Math.abs(worlds[i].end - next.start) > 0.05) gaps++;
      worlds[i].end = next.start;
    } else if (!Number.isFinite(worlds[i].end) || worlds[i].end <= worlds[i].start) {
      worlds[i].end = Math.max(worlds[i].start + 3, totalDuration);
    }
  }
  const last = worlds[worlds.length - 1];
  if (totalDuration && last.end < totalDuration - 0.05) last.end = totalDuration;
  if (gaps) warnings.push(`${gaps} worlds के बीच gap/overlap था, ठीक कर दिया`);
  worlds = worlds.filter((w) => w.end - w.start > 0.05);

  const missingImgs = new Set();
  const useImg = (id) => {
    const k = str(id).replace(/\.(png|jpe?g|webp)$/i, '').trim();
    if (!k) return '';
    if (!images.has(k)) {
      missingImgs.add(k);
      images.set(k, { id: k, kind: kindOf(k), prompt: '', key: kindOf(k) === 'O' ? 'white' : 'none', note: '' });
    }
    return k;
  };

  const out = worlds.map(({ raw: w, start, end }, wi) => {
    const size = pt(w.size, [n(w.WW, 2160), n(w.WH, 3840)]);
    const WW = Math.max(1080, size[0]);
    const WH = Math.max(1920, size[1]);
    const clampT = (t, d) => Math.min(end, Math.max(start, n(t, d)));
    const center = [WW / 2, WH / 2];

    const objects = (Array.isArray(w.objects) ? w.objects : []).map((o) => {
      const tin = o.in == null ? start : clampT(o.in, start);
      return {
        img: useImg(o.img || o.id),
        layer: pick(o.layer, LAYERS, 'mid'),
        x: n(o.x, center[0]), y: n(o.y, center[1]),
        w: Math.max(20, n(o.w, 500)),
        rot: n(o.rot, 0),
        in: tin,
        anim: pick(o.anim, ANIMS, tin > start + 0.01 ? 'drop' : 'none'),
        out: o.out == null ? null : clampT(o.out, end),
        swap: o.swap ? { t: clampT(o.swap.t, start), img: useImg(o.swap.img) } : null,
      };
    }).filter((o) => o.img);

    const drawn = (Array.isArray(w.drawn) ? w.drawn : []).map((d) => ({
      kind: pick(d.kind, DRAWN, ''),
      text: str(d.text),
      x: n(d.x, center[0]), y: n(d.y, center[1]),
      to: pt(d.to, [n(d.x, center[0]) + 400, n(d.y, center[1])]),
      w: n(d.w, 320), r: n(d.r, 120), size: n(d.size, 160),
      rot: n(d.rot, 0),
      in: d.in == null ? start : clampT(d.in, start),
      out: d.out == null ? null : clampT(d.out, end),
      from: n(d.from, 0), value: n(d.value ?? d.to_value ?? d.count, 100),
      dur: Math.max(0.2, n(d.dur, 1.2)),
      prefix: str(d.prefix), suffix: str(d.suffix),
    })).filter((d) => d.kind);

    let camera = (Array.isArray(w.camera) ? w.camera : []).map((c) => ({
      t: clampT(c.t, start),
      x: n(c.x, center[0]), y: n(c.y, center[1]),
      zoom: Math.max(0.2, n(c.zoom, 1)),
      move: Math.max(0, n(c.move, 0.75)),
      ease: pick(c.ease, ['inout', 'out', 'in'], 'inout'),
      drift: n(c.drift, 0.05),
    })).sort((a, b) => a.t - b.t);
    if (!camera.length) camera = [{ t: start, x: center[0], y: center[1], zoom: 1, move: 0, ease: 'inout', drift: 0.05 }];
    camera[0].t = start;
    camera[0].move = 0;

    const swaps = (Array.isArray(w.swaps) ? w.swaps : [])
      .map((s) => ({ t: clampT(s.t, start), backdrop: useImg(s.backdrop || s.img), fade: n(s.fade, 0.4) }))
      .filter((s) => s.backdrop).sort((a, b) => a.t - b.t);

    return {
      id: str(w.id) || `W${wi + 1}`,
      start, end, WW, WH,
      backdrop: useImg(w.backdrop),
      color: /^#[0-9a-f]{3,8}$/i.test(str(w.color)) ? w.color : '#0B6D71',
      blur_back: Math.max(0, Math.min(12, n(w.blur_back, objects.length ? 6 : 0))),
      enter: pick(w.enter, ['cut', 'zoom'], 'cut'),
      enter_at: pt(w.enter_at, [camera[0].x, camera[0].y]),
      exit: pick(w.exit, ['cut', 'zoom'], 'cut'),
      exit_at: pt(w.exit_at, [camera[camera.length - 1].x, camera[camera.length - 1].y]),
      dust: w.dust !== false,
      objects, drawn, camera, swaps,
    };
  });

  // ------------------------------------------------------------ captions
  const captions = (Array.isArray(root.captions) ? root.captions : [])
    .map((c) => {
      const label = str(c.label).trim();
      const accent = str(c.accent).trim();
      const t = n(c.t ?? c.start, NaN);
      return {
        t,
        label: hasLatin(label) ? label.toUpperCase() : label,
        accent: hasLatin(accent) ? accent.toUpperCase() : accent,
        accent_t: c.accent_t == null ? t : Math.max(t, n(c.accent_t, t)),
        color: pick(c.color, FAMILIES, 'gold'),
        end: c.end == null ? null : n(c.end, null),
      };
    })
    .filter((c) => Number.isFinite(c.t) && (c.label || c.accent))
    .sort((a, b) => a.t - b.t);

  if (missingImgs.size) {
    warnings.push(`इन images का prompt "images" list में नहीं था: ${[...missingImgs].join(', ')}`);
  }

  const plan = {
    version: 2,
    title: str(root.title),
    images: [...images.values()].sort((a, b) => 'BSO'.indexOf(a.kind) - 'BSO'.indexOf(b.kind) || a.id.localeCompare(b.id)),
    worlds: out,
    captions,
    sfx: [],
  };

  // ------------------------------------------------------------ sound effects
  // Claude's list if it gave one, otherwise a sparse automatic set from the animations.
  const end = out.length ? out[out.length - 1].end : totalDuration;
  if (Array.isArray(root.sfx)) {
    plan.sfx = root.sfx
      .map((e) => ({
        t: n(e.t, NaN),
        kind: pick(e.kind, Object.keys(SFX_KINDS), ''),
        vol: Math.max(0, Math.min(1.5, n(e.vol, 0.7))),
        ...(e.dur != null ? { dur: Math.max(0.2, n(e.dur, 1.2)) } : {}),
      }))
      .filter((e) => e.kind && Number.isFinite(e.t) && e.t >= 0 && e.t <= end)
      .sort((a, b) => a.t - b.t);
  } else {
    plan.sfx = autoSfx(plan);
  }

  return { plan, warnings };
}

/** Plan → JSON text that parsePlan reads back identically (renderer-only fields left out). */
export function serializePlan(plan) {
  const skip = new Set(['keys', 'ref', 'lx', 'ly']);
  return JSON.stringify(plan, (k, v) => (skip.has(k) ? undefined : v), 1);
}
