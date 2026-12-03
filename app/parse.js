// Parsing helpers: timestamps (SRT / VTT / loose lines) and lenient JSON from an AI answer.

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

/** Parse SRT, WebVTT, or loose "00:03 - 00:07 text" / "00:03 text" lines → sorted [{start, end, text}] */
export function parseTimestamps(raw) {
  const text = raw.replace(/\r/g, '').replace(/^﻿/, '').trim();
  if (!text) return [];
  const cues = [];
  const range = new RegExp(`(${TIME})\\s*(?:-->|–|—|-|to)\\s*(${TIME})`);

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

/** Seconds from a number or "m:ss(.s)" string. */
export function secondsLoose(v) {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string') return NaN;
  if (/^\s*-?[\d.]+\s*$/.test(v)) return Number(v);
  if (new RegExp(`^\\s*${TIME}\\s*$`).test(v)) return toSeconds(v);
  return NaN;
}

/**
 * Get the JSON object out of an AI answer: strips ``` fences (also several, when an answer was
 * continued in a second message), smart quotes and trailing commas.
 */
export function extractJSON(raw) {
  const s = raw
    .replace(/```[a-zA-Z]*\s*/g, '')
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‘’]/g, "'")
    .trim();
  if (!s) throw new Error('कुछ paste नहीं हुआ');
  try { return JSON.parse(s); } catch { /* repairs below */ }
  const first = s.indexOf('{');
  const last = s.lastIndexOf('}');
  if (first < 0 || last < first) throw new Error('JSON नहीं मिला');
  const body = s.slice(first, last + 1).replace(/,\s*([}\]])/g, '$1');
  try {
    return JSON.parse(body);
  } catch (e) {
    throw new Error(`JSON अधूरा या टूटा हुआ है (${e.message})`);
  }
}
