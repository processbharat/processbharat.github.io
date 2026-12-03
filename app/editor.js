// Layers / edit panel (Step 5): every layer of the plan Claude wrote, editable after the preview.
// The panel only changes the plan; app.js re-normalises it (parsePlan), redraws and saves.

import { ANIMS, DRAWN, FAMILIES } from './plan.js';
import { SFX_KINDS } from './sfx.js';
import { camPose } from './diorama.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r2 = (x) => Math.round(x * 100) / 100;
const worldIndex = (plan, t) => { const i = plan.worlds.findIndex((x) => t < x.end); return i < 0 ? plan.worlds.length - 1 : i; };

const DRAWN_LABEL = { tag: 'Tag', check: '✓ Check', cross: '✗ Cross', thread: 'धागा', ring: 'लाल गोला', counter: 'Counter' };
const ANIM_LABEL = {
  drop: 'drop (गिरना)', slide_left: 'slide ←', slide_right: 'slide →', slide_up: 'slide ↑ (नीचे से)', slide_down: 'slide ↓',
  pop: 'pop', swing: 'swing', fade: 'fade', none: 'none (पहले से)',
};

/**
 * @param {HTMLElement} root
 * @param {object} api
 *   plan(): current plan · commit(): plan was mutated, re-normalise + redraw + save
 *   time(): playhead (s) · seek(t) · reset(): back to Claude's plan · resetSfx(): automatic SFX again
 *   sfxVol(): 0..1 · setSfxVol(v)
 */
export function createEditor(root, api) {
  let wi = 0;                                  // selected world
  const open = new Set(['objects']);           // open sections

  function render() {
    const plan = api.plan();
    if (!plan) { root.innerHTML = '<p class="muted">पहले Scene Plan डालें।</p>'; return; }
    wi = Math.min(wi, plan.worlds.length - 1);
    const w = plan.worlds[wi];
    const now = api.time();
    const inW = (t) => t >= w.start - 1e-6 && t < w.end - 1e-6 || (wi === plan.worlds.length - 1 && t >= w.start);
    const imgs = plan.images;
    const plates = imgs.filter((im) => im.kind !== 'O');
    const objs = imgs.filter((im) => im.kind === 'O');

    const chips = plan.worlds.map((x, i) => `<button class="ed-chip ${i === wi ? 'on' : ''}" data-act="world" data-i="${i}">
      <b>${esc(x.id)}</b><span>${x.start.toFixed(1)}–${x.end.toFixed(1)}s</span></button>`).join('');

    const caps = plan.captions.map((c, i) => [c, i]).filter(([c]) => inW(c.t));
    const sfx = plan.sfx.map((e, i) => [e, i]).filter(([e]) => inW(e.t));

    root.innerHTML = `
      <div class="ed-chips">${chips}</div>
      <div class="ed-now">
        <span>⏱ अभी <b>${now.toFixed(2)}s</b></span>
        <button class="small" data-act="follow">इस समय वाली world</button>
      </div>
      <p class="muted ed-hint">x, y = world के pixel (${esc(w.id)}: ${w.WW}×${w.WH})। "📍" दबाने पर चीज़ camera के बीच में आ जाती है, "▶" उस समय पर ले जाता है।</p>

      ${section('world', `🌍 World ${esc(w.id)}`, `
        <div class="ed-grid">
          ${sel(`worlds.${wi}.backdrop`, 'Backdrop', w.backdrop, [['', '(कोई नहीं, सिर्फ़ रंग)'], ...plates.map((im) => [im.id, im.id])])}
          ${txt(`worlds.${wi}.color`, 'रंग', w.color, 'color')}
          ${num(`worlds.${wi}.blur_back`, 'Back blur', w.blur_back, 1)}
          ${chk(`worlds.${wi}.dust`, 'Dust', w.dust)}
          ${sel(`worlds.${wi}.enter`, 'आना', w.enter, [['cut', 'cut'], ['zoom', 'zoom-through']])}
          ${sel(`worlds.${wi}.exit`, 'जाना', w.exit, [['cut', 'cut'], ['zoom', 'zoom-through']])}
          ${w.enter === 'zoom' ? `${num(`worlds.${wi}.enter_at.0`, 'enter x', w.enter_at[0], 10)}${num(`worlds.${wi}.enter_at.1`, 'enter y', w.enter_at[1], 10)}` : ''}
          ${w.exit === 'zoom' ? `${num(`worlds.${wi}.exit_at.0`, 'exit x', w.exit_at[0], 10)}${num(`worlds.${wi}.exit_at.1`, 'exit y', w.exit_at[1], 10)}` : ''}
        </div>`)}

      ${section('camera', `🎥 Camera (${w.camera.length})`, w.camera.map((c, i) => item(`Key ${i + 1}`, c.t, `worlds.${wi}.camera.${i}`, i > 0, false, `
          ${num(`worlds.${wi}.camera.${i}.t`, 'समय', c.t, 0.1, i === 0)}
          ${num(`worlds.${wi}.camera.${i}.zoom`, 'zoom', c.zoom, 0.05)}
          ${num(`worlds.${wi}.camera.${i}.x`, 'x', c.x, 10)}
          ${num(`worlds.${wi}.camera.${i}.y`, 'y', c.y, 10)}
          ${num(`worlds.${wi}.camera.${i}.move`, 'move (s)', c.move, 0.05)}
          ${sel(`worlds.${wi}.camera.${i}.ease`, 'ease', c.ease, [['inout', 'inout'], ['out', 'out'], ['in', 'in']])}`)).join('')
        + `<button class="small block" data-act="add-cam">＋ अभी के समय पर camera key</button>`)}

      ${section('objects', `🧩 Objects (${w.objects.length})`, w.objects.map((o, i) => item(o.img, o.in, `worlds.${wi}.objects.${i}`, true, true, `
          ${sel(`worlds.${wi}.objects.${i}.img`, 'Image', o.img, imgs.map((im) => [im.id, im.id]))}
          ${sel(`worlds.${wi}.objects.${i}.layer`, 'Layer', o.layer, [['back', 'back (पीछे)'], ['mid', 'mid'], ['front', 'front (आगे)']])}
          ${num(`worlds.${wi}.objects.${i}.x`, 'x', o.x, 10)}
          ${num(`worlds.${wi}.objects.${i}.y`, 'y', o.y, 10)}
          ${num(`worlds.${wi}.objects.${i}.w`, 'चौड़ाई', o.w, 10)}
          ${num(`worlds.${wi}.objects.${i}.rot`, 'घुमाव°', o.rot, 1)}
          ${num(`worlds.${wi}.objects.${i}.in`, 'आना (s)', o.in, 0.1)}
          ${num(`worlds.${wi}.objects.${i}.out`, 'जाना (s)', o.out, 0.1, false, true)}
          ${sel(`worlds.${wi}.objects.${i}.anim`, 'Animation', o.anim, ANIMS.map((a) => [a, ANIM_LABEL[a] || a]))}`)).join('')
        + (objs.length || imgs.length ? '<button class="small block" data-act="add-obj">＋ Object जोड़ें (अभी के समय पर)</button>' : ''))}

      ${section('drawn', `✏️ Drawn (${w.drawn.length})`, w.drawn.map((d, i) => item(DRAWN_LABEL[d.kind] + (d.text ? ` · ${d.text}` : ''), d.in, `worlds.${wi}.drawn.${i}`, true, true, `
          ${sel(`worlds.${wi}.drawn.${i}.kind`, 'प्रकार', d.kind, DRAWN.map((k) => [k, DRAWN_LABEL[k]]))}
          ${d.kind === 'tag' ? txt(`worlds.${wi}.drawn.${i}.text`, 'Text', d.text) : ''}
          ${num(`worlds.${wi}.drawn.${i}.x`, 'x', d.x, 10)}
          ${num(`worlds.${wi}.drawn.${i}.y`, 'y', d.y, 10)}
          ${d.kind === 'thread' ? `${num(`worlds.${wi}.drawn.${i}.to.0`, 'तक x', d.to[0], 10)}${num(`worlds.${wi}.drawn.${i}.to.1`, 'तक y', d.to[1], 10)}` : ''}
          ${d.kind === 'ring' ? num(`worlds.${wi}.drawn.${i}.r`, 'radius', d.r, 5) : ''}
          ${d.kind === 'tag' ? num(`worlds.${wi}.drawn.${i}.w`, 'चौड़ाई', d.w, 10) : ''}
          ${d.kind === 'counter' ? `${num(`worlds.${wi}.drawn.${i}.from`, 'से', d.from, 1)}${num(`worlds.${wi}.drawn.${i}.value`, 'तक', d.value, 1)}
            ${txt(`worlds.${wi}.drawn.${i}.prefix`, 'आगे text', d.prefix)}${txt(`worlds.${wi}.drawn.${i}.suffix`, 'पीछे text', d.suffix)}
            ${num(`worlds.${wi}.drawn.${i}.size`, 'size', d.size, 5)}${num(`worlds.${wi}.drawn.${i}.dur`, 'गिनती (s)', d.dur, 0.1)}` : ''}
          ${num(`worlds.${wi}.drawn.${i}.in`, 'आना (s)', d.in, 0.1)}
          ${num(`worlds.${wi}.drawn.${i}.out`, 'जाना (s)', d.out, 0.1, false, true)}`)).join('')
        + '<button class="small block" data-act="add-drawn">＋ Drawn जोड़ें (अभी के समय पर)</button>')}

      ${section('captions', `🔤 Captions (${caps.length})`, caps.map(([c, i]) => item(`${c.label} ${c.accent}`.trim() || '(खाली)', c.t, `captions.${i}`, true, false, `
          ${txt(`captions.${i}.label`, 'Label (छोटी)', c.label, 'text', 'full')}
          ${txt(`captions.${i}.accent`, 'Accent (बड़ी, रंगीन)', c.accent, 'text', 'full')}
          ${num(`captions.${i}.t`, 'label समय', c.t, 0.1)}
          ${num(`captions.${i}.accent_t`, 'accent समय', c.accent_t, 0.1)}
          ${sel(`captions.${i}.color`, 'रंग', c.color, FAMILIES.map((f) => [f, f]))}
          ${num(`captions.${i}.end`, 'हटना (s)', c.end, 0.1, false, true)}`)).join('')
        + '<button class="small block" data-act="add-cap">＋ अभी के समय पर caption</button>')}

      ${section('sfx', `🔊 SFX (${sfx.length})`, sfx.map(([e, i]) => item(SFX_KINDS[e.kind].label, e.t, `sfx.${i}`, true, false, `
          ${sel(`sfx.${i}.kind`, 'आवाज़', e.kind, Object.entries(SFX_KINDS).map(([k, v]) => [k, v.label]))}
          ${num(`sfx.${i}.t`, 'समय', e.t, 0.05)}
          ${num(`sfx.${i}.vol`, 'volume', e.vol, 0.1)}
          ${e.kind === 'ticks' ? num(`sfx.${i}.dur`, 'कितनी देर', e.dur ?? 1.2, 0.1) : ''}`)).join('')
        + `<button class="small block" data-act="add-sfx">＋ अभी के समय पर SFX</button>
           <label class="ed-vol"><span>सभी SFX की आवाज़: <b>${Math.round(api.sfxVol() * 100)}%</b></span>
             <input type="range" min="0" max="100" step="5" value="${Math.round(api.sfxVol() * 100)}" data-act="sfxvol"></label>
           <button class="small block" data-act="auto-sfx">↻ SFX अपने-आप दोबारा लगाओ (पूरे video में)</button>`)}

      <button class="small block ed-reset" data-act="reset">↺ सारे बदलाव हटाओ (Claude वाला plan वापस)</button>`;
  }

  function section(key, title, body) {
    return `<details class="ed-sec" data-sec="${key}" ${open.has(key) ? 'open' : ''}><summary>${title}</summary><div class="ed-body">${body}</div></details>`;
  }
  function item(title, t, path, canDel, canPin, fields) {
    return `<div class="ed-item">
      <div class="ed-head"><b>${esc(title)}</b>
        <span class="ed-acts">
          <button class="mini" data-act="seek" data-t="${t ?? 0}">▶ ${Number(t ?? 0).toFixed(1)}s</button>
          ${canPin ? `<button class="mini" data-act="pin" data-p="${path}">📍</button>` : ''}
          ${canDel ? `<button class="mini del" data-act="del" data-p="${path}">🗑</button>` : ''}
        </span></div>
      <div class="ed-grid">${fields}</div></div>`;
  }
  function num(p, label, v, step, disabled = false, optional = false) {
    return `<label><span>${label}</span><input type="number" inputmode="decimal" step="${step}" data-p="${p}" data-type="num"${optional ? ' data-opt="1" placeholder="—"' : ''}
      value="${v == null ? '' : r2(v)}"${disabled ? ' disabled' : ''}></label>`;
  }
  function txt(p, label, v, type = 'text', cls = '') {
    return `<label class="${cls}"><span>${label}</span><input type="${type}" data-p="${p}" data-type="str" value="${esc(v)}"></label>`;
  }
  function sel(p, label, v, opts) {
    return `<label><span>${label}</span><select data-p="${p}" data-type="str">${opts.map(([k, t]) => `<option value="${esc(k)}"${k === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  }
  function chk(p, label, v) {
    return `<label class="ed-chk"><input type="checkbox" data-p="${p}" data-type="bool"${v ? ' checked' : ''}><span>${label}</span></label>`;
  }

  // --------------------------------------------------------------- path helpers
  function walk(path) {
    const parts = path.split('.');
    let o = api.plan();
    for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]];
    return [o, parts[parts.length - 1]];
  }
  function focusNow() {
    const w = api.plan().worlds[wi];
    const t = Math.min(Math.max(api.time(), w.start), w.end - 0.01);
    const p = camPose(w, t);
    return { t, x: Math.round(p.cx), y: Math.round(p.cy + 190 / p.z), z: p.z };
  }

  root.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.act === 'sfxvol') { api.setSfxVol(Number(el.value) / 100); render(); return; }
    if (!el.dataset.p) return;
    const [o, k] = walk(el.dataset.p);
    if (el.dataset.type === 'num') {
      if (el.value === '' && el.dataset.opt) o[k] = null;
      else { const v = parseFloat(el.value); if (!Number.isFinite(v)) { render(); return; } o[k] = v; }
    } else if (el.dataset.type === 'bool') o[k] = el.checked;
    else o[k] = el.value;
    api.commit();
    render();
  });

  root.addEventListener('toggle', (e) => {
    const d = e.target.closest?.('details[data-sec]');
    if (!d) return;
    if (d.open) open.add(d.dataset.sec); else open.delete(d.dataset.sec);
  }, true);

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const plan = api.plan();
    const w = plan.worlds[wi];
    const act = b.dataset.act;
    if (act === 'world') { wi = Number(b.dataset.i); api.seek(plan.worlds[wi].start); render(); return; }
    if (act === 'follow') { wi = worldIndex(plan, api.time()); render(); return; }
    if (act === 'seek') { api.seek(Number(b.dataset.t)); render(); return; }
    if (act === 'reset') {
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'पक्का? सारे बदलाव हट जाएँगे। दोबारा दबाएँ'; return; }
      api.reset(); render(); return;
    }
    if (act === 'auto-sfx') { api.resetSfx(); render(); return; }
    if (act === 'del') {
      const [arr, k] = walk(b.dataset.p);
      arr.splice(Number(k), 1);
      api.commit(); render(); return;
    }
    if (act === 'pin') {
      const [arr, k] = walk(b.dataset.p);
      const f = focusNow();
      Object.assign(arr[Number(k)], { x: f.x, y: f.y });
      api.commit(); render(); return;
    }
    const f = focusNow();
    if (act === 'add-cam') { w.camera.push({ t: r2(f.t), x: f.x, y: f.y, zoom: r2(f.z), move: 0.75, ease: 'inout', drift: 0.05 }); open.add('camera'); }
    if (act === 'add-obj') {
      const im = plan.images.find((x) => x.kind === 'O') || plan.images[0];
      w.objects.push({ img: im.id, layer: 'mid', x: f.x, y: f.y, w: 500, rot: 0, in: r2(f.t), anim: 'pop', out: null, swap: null });
      open.add('objects');
    }
    if (act === 'add-drawn') { w.drawn.push({ kind: 'check', x: f.x, y: f.y, in: r2(f.t) }); open.add('drawn'); }
    if (act === 'add-cap') { plan.captions.push({ t: r2(f.t), label: 'TEXT', accent: '', accent_t: r2(f.t), color: 'gold', end: null }); open.add('captions'); }
    if (act === 'add-sfx') { plan.sfx.push({ t: r2(f.t), kind: 'pop', vol: 0.7 }); open.add('sfx'); }
    api.commit();
    render();
  });

  return {
    render,
    /** keep the selected world in step with the playhead while it plays */
    follow(t) {
      const plan = api.plan();
      if (!plan) return;
      const i = worldIndex(plan, t);
      if (i !== wi) { wi = i; render(); return; }
      const b = root.querySelector('.ed-now b');
      if (b) b.textContent = `${t.toFixed(2)}s`;
    },
  };
}
