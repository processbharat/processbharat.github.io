// Parsing: timestamps (SRT / VTT / loose lines) and the AI's Scene Plan JSON.

const TIME = String.raw`(?:\d{1,2}:)?\d{1,2}:\d{1,2}(?:[.,]\d{1,3})?`;

export function toSeconds(str) {
  const parts = str.trim().replace(',', '.').split(':').map(Number);
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

export function fmt(sec) {
  return sec.toFixed(2);
}

export function fmtClock(sec) {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

/**
 * Parse SRT, WebVTT, or loose "00:03 - 00:07 text" / "00:03 text" lines.
 * Returns sorted cues: [{ start, end, text }]
 */
export function parseTimestamps(raw) {
  const text = raw.replace(/\r/g, '').replace(/^﻿/, '').trim();
  if (!text) return [];
  const cues = [];
  const range = new RegExp(`(${TIME})\\s*(?:-->|–|—|-|to)\\s*(${TIME})`);

  // Block format (SRT / VTT)
  if (text.includes('-->')) {
    for (const block of text.split(/\n\s*\n/)) {
      const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
      const i = lines.findIndex((l) => range.test(l));
      if (i < 0) continue;
      const [, a, b] = lines[i].match(range);
      const body = lines.slice(i + 1).join(' ').replace(/<[^>]+>/g, '').replace(/\{[^}]+\}/g, '').trim();
      if (body) cues.push({ start: toSeconds(a), end: toSeconds(b), text: body });
    }
  } else {
    // Line format
    const single = new RegExp(`^\\[?(${TIME})\\]?\\s*[:\\-–]?\\s*(.*)$`);
    for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
      const r = line.match(new RegExp(`^\\[?${range.source}\\]?\\s*[:\\-–]?\\s*(.*)$`));
      if (r) { if (r[3]) cues.push({ start: toSeconds(r[1]), end: toSeconds(r[2]), text: r[3].trim() }); continue; }
      const s = line.match(single);
      if (s && s[2]) cues.push({ start: toSeconds(s[1]), end: NaN, text: s[2].trim() });
      else if (cues.length) cues[cues.length - 1].text += ` ${line}`;
    }
    for (let i = 0; i < cues.length; i++) {
      if (Number.isNaN(cues[i].end)) cues[i].end = cues[i + 1] ? cues[i + 1].start : cues[i].start + 3;
    }
  }
  cues.sort((x, y) => x.start - y.start);
  return cues.filter((c) => c.end > c.start);
}

/** Split cues into words and spread each cue's time over its words by length. */
export function wordTimings(cues) {
  const words = [];
  cues.forEach((cue, ci) => {
    const ws = cue.text.split(/\s+/).filter(Boolean);
    if (!ws.length) return;
    const weights = ws.map((w) => Math.max(2, [...w].length) + 1);
    const total = weights.reduce((a, b) => a + b, 0);
    let t = cue.start;
    ws.forEach((w, i) => {
      const d = ((cue.end - cue.start) * weights[i]) / total;
      words.push({ w, start: t, end: t + d, cue: ci });
      t += d;
    });
  });
  return words;
}

// ------------------------------------------------------------------ Scene Plan

export const MOTIONS = ['zoom_in', 'zoom_out', 'pan_left', 'pan_right', 'pan_up', 'pan_down', 'static'];
export const TEXT_STYLES = ['none', 'title', 'keyword', 'rolling', 'lower_third', 'counter'];
export const TRANSITIONS = ['cut', 'fade', 'flash', 'slide'];

function stripToJSON(raw) {
  let s = raw.trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)(```|$)/i);
  if (fence) s = fence[1];
  return s
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‘’]/g, "'")
    .trim();
}

function lenientParse(s) {
  try { return JSON.parse(s); } catch { /* try repairs */ }
  const first = Math.min(...['{', '['].map((c) => { const i = s.indexOf(c); return i < 0 ? Infinity : i; }));
  if (first === Infinity) throw new Error('JSON नहीं मिला');
  let body = s.slice(first);
  const lastClose = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'));
  body = body.slice(0, lastClose + 1).replace(/,\s*([}\]])/g, '$1');
  return JSON.parse(body);
}

/** Pull every complete {...} object out of the "scenes" array, even if the JSON was cut off. */
function salvageScenes(s) {
  const k = s.search(/"scenes"\s*:\s*\[/);
  let i = k >= 0 ? s.indexOf('[', k) + 1 : s.indexOf('[') + 1;
  if (i <= 0) return [];
  const out = [];
  let depth = 0, start = -1, inStr = false, esc = false;
  for (; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') { if (depth === 0) start = i; depth++; }
    else if (c === '}') {
      depth--;
      if (depth === 0 && start >= 0) {
        try { out.push(JSON.parse(s.slice(start, i + 1).replace(/,\s*([}\]])/g, '$1'))); } catch { /* skip broken */ }
        start = -1;
      }
    } else if (c === ']' && depth === 0) break;
  }
  return out;
}

const pick = (v, list, dflt) => (list.includes(String(v || '').toLowerCase()) ? String(v).toLowerCase() : dflt);
const num = (v) => (typeof v === 'string' ? toSecondsLoose(v) : Number(v));
function toSecondsLoose(v) {
  if (/^\s*[\d.]+\s*$/.test(v)) return Number(v);
  if (new RegExp(`^\\s*${TIME}\\s*$`).test(v)) return toSeconds(v);
  return NaN;
}

/**
 * Parse the AI's answer into a normalized plan.
 * Returns { plan, warnings } or throws Error with a Hindi message.
 */
export function parsePlan(raw, totalDuration = 0) {
  const s = stripToJSON(raw);
  if (!s) throw new Error('कुछ paste नहीं हुआ');
  const warnings = [];
  let root;
  try {
    root = lenientParse(s);
  } catch (e) {
    const scenes = salvageScenes(s);
    if (!scenes.length) throw new Error(`JSON पढ़ा नहीं जा सका (${e.message})`);
    warnings.push(`JSON अधूरा था, ${scenes.length} पूरे scenes बचा लिए गए। बाकी के लिए Claude को "continue" लिखें और नया हिस्सा नीचे जोड़कर फिर paste करें।`);
    root = { scenes };
  }
  if (Array.isArray(root)) root = { scenes: root };
  const list = Array.isArray(root.scenes) ? root.scenes : [];
  if (!list.length) throw new Error('"scenes" की list खाली है');

  let scenes = list.map((sc, i) => {
    const counter = sc.counter && typeof sc.counter === 'object' ? sc.counter : null;
    return {
      id: i + 1,
      start: num(sc.start),
      end: num(sc.end),
      type: String(sc.type || 'image'),
      text: String(sc.text || sc.voiceover || ''),
      headline: String(sc.headline || sc.on_screen_text || ''),
      subtext: String(sc.subtext || ''),
      highlight: String(sc.highlight || ''),
      rolling_words: Array.isArray(sc.rolling_words) ? sc.rolling_words.map(String).filter(Boolean) : [],
      image_prompt: String(sc.image_prompt || ''),
      video_prompt: String(sc.video_prompt || sc.flow_prompt || ''),
      motion: pick(sc.motion, MOTIONS, MOTIONS[i % 6]),
      text_style: pick(sc.text_style, TEXT_STYLES, 'none'),
      transition: pick(sc.transition, TRANSITIONS, 'cut'),
      counter: counter ? {
        from: Number(counter.from) || 0,
        to: Number(counter.to) || 0,
        prefix: String(counter.prefix || ''),
        suffix: String(counter.suffix || ''),
      } : null,
    };
  });

  // Fix timing: sort, fill gaps, no overlaps.
  scenes = scenes.filter((sc) => Number.isFinite(sc.start)).sort((a, b) => a.start - b.start);
  if (!scenes.length) throw new Error('किसी scene में "start" समय नहीं है');
  if (scenes[0].start > 0.05) { warnings.push('पहला scene 0 से शुरू नहीं था, ठीक कर दिया'); scenes[0].start = 0; }
  let gaps = 0;
  for (let i = 0; i < scenes.length; i++) {
    const next = scenes[i + 1];
    if (next) {
      if (!Number.isFinite(scenes[i].end) || Math.abs(scenes[i].end - next.start) > 0.05) gaps++;
      scenes[i].end = next.start;
    } else if (!Number.isFinite(scenes[i].end) || scenes[i].end <= scenes[i].start) {
      scenes[i].end = Math.max(scenes[i].start + 3, totalDuration);
    }
  }
  if (totalDuration && scenes[scenes.length - 1].end < totalDuration - 0.05) {
    scenes[scenes.length - 1].end = totalDuration;
  }
  if (gaps) warnings.push(`${gaps} scenes के बीच gap/overlap था, ठीक कर दिया`);
  scenes = scenes.filter((sc) => sc.end - sc.start > 0.05);
  scenes.forEach((sc, i) => { sc.id = i + 1; });

  return { plan: { title: String(root.title || ''), scenes }, warnings };
}
