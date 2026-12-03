// CapCut-style timeline editor (Step 5).
// Tracks: Scene · Camera · Objects · Drawn · Text · SFX · Voice. The playhead stays in the middle; scrolling
// the timeline moves time. Tap a clip to select it, drag the selected clip to move it, drag its edges to trim.
// On the preview, drag moves the selected object / drawn prop (or pans the camera key), two fingers resize/zoom.
// The editor only changes the plan; app.js re-normalises it (parsePlan), redraws and saves.

import { ANIMS, DRAWN, FAMILIES } from './plan.js';
import { SFX_KINDS } from './sfx.js';
import { camPose } from './diorama.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r2 = (x) => Math.round(x * 100) / 100;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const snap = (x) => Math.round(x * 20) / 20;

const DRAWN_LABEL = { tag: 'Tag', check: '✓', cross: '✗', thread: 'धागा', ring: 'गोला', counter: 'Counter' };
const ANIM_LABEL = {
  drop: 'drop (गिरना)', slide_left: 'slide ←', slide_right: 'slide →', slide_up: 'slide ↑ (नीचे से)', slide_down: 'slide ↓',
  pop: 'pop', swing: 'swing', fade: 'fade', none: 'none (पहले से)',
};
const TRACKS = [
  { key: 'world', icon: '🎬', name: 'Scene' },
  { key: 'cam', icon: '🎥', name: 'Camera' },
  { key: 'obj', icon: '🧩', name: 'Objects' },
  { key: 'drawn', icon: '✏️', name: 'Drawn' },
  { key: 'cap', icon: '🔤', name: 'Text' },
  { key: 'sfx', icon: '🔊', name: 'SFX' },
  { key: 'voice', icon: '🎙️', name: 'Voice' },
];
const ROW_H = 26;

/**
 * @param {object} els  { timeline, props, canvas, tools }
 * @param {object} api
 *   plan() · commit() (re-normalise + save) · live() (redraw only, during drags)
 *   time() · seek(t) · pause() · duration() · thumb(id) · audioBlob()
 *   reset() · resetSfx() · sfxVol() · setSfxVol(v) · toast(msg)
 */
export function createEditor(els, api) {
  let pps = 48;                 // pixels per second
  let sel = null;               // { type, wi, i }
  let ignoreScroll = false;
  let peaks = null, peaksFor = null;
  let lanes = { obj: 1, drawn: 1 };

  // ================================================================ model helpers
  const worldIndex = (plan, t) => { const i = plan.worlds.findIndex((x) => t < x.end); return i < 0 ? plan.worlds.length - 1 : i; };

  function refOf(s) {
    const plan = api.plan();
    if (!plan || !s) return null;
    const w = plan.worlds[s.wi];
    switch (s.type) {
      case 'world': return w;
      case 'cam': return w?.camera[s.i];
      case 'obj': return w?.objects[s.i];
      case 'drawn': return w?.drawn[s.i];
      case 'cap': return plan.captions[s.i];
      case 'sfx': return plan.sfx[s.i];
      default: return null;
    }
  }
  function arrOf(s) {
    const plan = api.plan();
    const w = plan.worlds[s.wi];
    return { cam: w?.camera, obj: w?.objects, drawn: w?.drawn, cap: plan.captions, sfx: plan.sfx }[s.type];
  }
  const capWorld = (plan, t) => plan.worlds[worldIndex(plan, t)];

  /** Sort the time-sorted lists ourselves (parsePlan does the same, stable), keeping the selection on its item. */
  function commit() {
    const plan = api.plan();
    const ref = refOf(sel);
    plan.captions.sort((a, b) => a.t - b.t);
    plan.sfx.sort((a, b) => a.t - b.t);
    for (const w of plan.worlds) { const first = w.camera[0]; w.camera.sort((a, b) => (a === first ? -1 : b === first ? 1 : a.t - b.t)); }
    if (sel && ref && sel.type !== 'world') {
      const arr = arrOf(sel);
      const i = arr ? arr.indexOf(ref) : -1;
      sel = i >= 0 ? { ...sel, i } : null;
    }
    api.commit();
    render();
  }

  function items(plan) {
    const out = [];
    const dur = api.duration();
    plan.worlds.forEach((w, wi) => {
      out.push({ type: 'world', wi, start: w.start, end: w.end, row: 'world', label: w.id, sub: w.backdrop, thumb: api.thumb(w.backdrop), color: w.color });
      w.camera.forEach((c, i) => out.push({ type: 'cam', wi, i, start: c.t, end: c.t, row: 'cam', marker: true, fixed: i === 0 }));
      w.objects.forEach((o, i) => out.push({ type: 'obj', wi, i, start: o.in, end: o.out ?? w.end, row: 'obj', label: o.img, thumb: api.thumb(o.img) }));
      w.drawn.forEach((d, i) => out.push({ type: 'drawn', wi, i, start: d.in, end: d.out ?? w.end, row: 'drawn', label: DRAWN_LABEL[d.kind] + (d.text ? ` ${d.text}` : '') }));
    });
    plan.captions.forEach((c, i) => {
      const next = plan.captions[i + 1];
      const wEnd = capWorld(plan, c.t).end;
      const end = c.end ?? Math.min(next ? next.t : dur, wEnd);
      out.push({ type: 'cap', wi: 0, i, start: c.t, end: Math.max(c.t + 0.2, end), row: 'cap', label: `${c.label} ${c.accent}`.trim(), fam: c.color });
    });
    plan.sfx.forEach((e, i) => out.push({ type: 'sfx', wi: 0, i, start: e.t, end: e.t + (e.kind === 'ticks' ? (e.dur || 1.2) : 0.35), row: 'sfx', label: e.kind }));
    // lane packing so overlapping clips don't hide each other
    for (const key of ['obj', 'drawn']) {
      const list = out.filter((x) => x.row === key).sort((a, b) => a.start - b.start);
      const ends = [];
      for (const it of list) {
        let l = ends.findIndex((e) => e <= it.start + 1e-3);
        if (l < 0) { l = ends.length; ends.push(0); }
        ends[l] = it.end;
        it.lane = l;
      }
      lanes[key] = Math.max(1, ends.length);
    }
    return out;
  }

  // ================================================================ render
  function render() {
    renderTimeline();
    renderProps();
    els.canvas.style.touchAction = sel && ['obj', 'drawn', 'cam'].includes(sel.type) ? 'none' : '';
  }

  function rowsLayout() {
    const rows = [];
    let y = 0;
    for (const t of TRACKS) {
      const n = t.key === 'obj' || t.key === 'drawn' ? lanes[t.key] : 1;
      const h = t.key === 'voice' ? 30 : ROW_H * n;
      rows.push({ ...t, y, h, n });
      y += h + 4;
    }
    return { rows, height: y };
  }

  function renderTimeline() {
    const plan = api.plan();
    const tl = els.timeline;
    if (!plan) { tl.innerHTML = '<p class="muted">पहले Scene Plan डालें।</p>'; return; }
    const its = items(plan);
    const { rows, height } = rowsLayout();
    const R = Object.fromEntries(rows.map((r) => [r.key, r]));
    const dur = api.duration();
    const half = 'var(--tl-half)';
    const x = (t) => `calc(${half} + ${(t * pps).toFixed(1)}px)`;

    // ruler
    const step = pps >= 90 ? 0.5 : pps >= 40 ? 1 : pps >= 20 ? 2 : 5;
    let ruler = '';
    for (let t = 0; t <= dur + 1e-6; t += step) {
      const major = Math.abs(t / (step * (step < 1 ? 2 : 5)) - Math.round(t / (step * (step < 1 ? 2 : 5)))) < 1e-6;
      ruler += `<i class="${major ? 'maj' : ''}" style="left:${x(t)}">${major ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : ''}</i>`;
    }

    const clip = (it) => {
      const r = R[it.row];
      const top = r.y + (it.lane || 0) * ROW_H;
      const isSel = sel && sel.type === it.type && sel.wi === it.wi && (it.type === 'world' || sel.i === it.i);
      const data = `data-type="${it.type}" data-wi="${it.wi}" data-i="${it.i ?? -1}"`;
      if (it.marker) {
        return `<div class="tl-mark ${isSel ? 'sel' : ''} ${it.fixed ? 'fixed' : ''}" ${data} style="left:${x(it.start)};top:${top + 6}px"></div>`;
      }
      const w = Math.max(6, (it.end - it.start) * pps);
      const style = `left:${x(it.start)};top:${top + 2}px;width:${w.toFixed(1)}px;height:${ROW_H - 4}px;`
        + (it.type === 'world' ? `background-color:${it.color};${it.thumb ? `background-image:linear-gradient(rgba(0,0,0,.35),rgba(0,0,0,.35)),url(${it.thumb});` : ''}` : '');
      const handles = isSel && it.type !== 'world' && it.type !== 'sfx' ? '<b class="h l" data-h="l"></b><b class="h r" data-h="r"></b>' : '';
      const edge = isSel && it.type === 'world' && it.wi < plan.worlds.length - 1 ? '<b class="h r" data-h="r"></b>' : '';
      return `<div class="tl-clip c-${it.type} ${it.fam ? `tf-${it.fam}` : ''} ${isSel ? 'sel' : ''}" ${data} style="${style}">
        ${it.thumb && it.type !== 'world' ? `<img src="${it.thumb}" alt="">` : ''}<span>${esc(it.label || '')}</span>${handles}${edge}</div>`;
    };

    const keepTop = tl.querySelector('.tl-wrap')?.scrollTop || 0;
    els.tools.innerHTML = `<span class="tl-time"><b id="tlNow">0:00.0</b> / ${fmtT(dur)}</span>
      <span class="tl-zoom"><button class="mini" data-z="0.67">−</button><button class="mini" data-z="1.5">＋</button></span>`;
    tl.innerHTML = `
      <div class="tl-wrap">
        <div class="tl-body">
          <div class="tl-labels" style="padding-top:22px">${rows.map((r) => `<div style="height:${r.h}px;margin-bottom:4px" title="${r.name}">${r.icon}</div>`).join('')}</div>
          <div class="tl-scroll">
            <div class="tl-inner" style="width:calc(var(--tl-half) * 2 + ${(dur * pps).toFixed(0)}px);height:${height + 22}px">
              <div class="tl-ruler">${ruler}</div>
              <div class="tl-rows" style="height:${height}px">
                ${rows.map((r) => `<div class="tl-lane" style="top:${r.y}px;height:${r.h}px"></div>`).join('')}
                ${its.map(clip).join('')}
                <canvas class="tl-wave" style="left:${x(0)};top:${R.voice.y}px;height:${R.voice.h}px"></canvas>
                <span class="tl-vmsg" style="left:${x(0)};top:${R.voice.y + 7}px"></span>
              </div>
            </div>
          </div>
          <div class="tl-playhead"></div>
        </div>
      </div>`;
    const sc = tl.querySelector('.tl-scroll');
    sc.style.setProperty('--tl-half', `${Math.round(sc.clientWidth / 2)}px`);
    tl.querySelector('.tl-inner').style.setProperty('--tl-half', `${Math.round(sc.clientWidth / 2)}px`);
    const want = api.time() * pps;
    if (Math.abs(sc.scrollLeft - want) > 0.5) { ignoreScroll = true; sc.scrollLeft = want; }
    sc.addEventListener('scroll', onScroll, { passive: true });
    // keep the selected clip in view vertically
    const selEl = tl.querySelector('.tl-rows .sel');
    const wrap = tl.querySelector('.tl-wrap');
    if (wrap) wrap.scrollTop = keepTop;
    if (selEl && wrap) {
      const y = selEl.offsetTop + 22;
      if (y < wrap.scrollTop || y + ROW_H > wrap.scrollTop + wrap.clientHeight) wrap.scrollTop = y - wrap.clientHeight / 2;
    }
    drawWave();
    updateNow(api.time());
  }

  const fmtT = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
  function updateNow(t) { const b = els.tools.querySelector('#tlNow'); if (b) b.textContent = fmtT(t); }

  function onScroll(e) {
    if (ignoreScroll) { ignoreScroll = false; return; }
    if (drag) return;
    api.pause();
    const t = clamp(e.target.scrollLeft / pps, 0, api.duration());
    api.seek(t);
    updateNow(t);
  }

  // ---------------------------------------------------------------- voice waveform
  async function drawWave() {
    const cv = els.timeline.querySelector('.tl-wave');
    if (!cv) return;
    const blob = api.audioBlob();
    const msg = els.timeline.querySelector('.tl-vmsg');
    const say = (t) => { if (msg) msg.textContent = t; };
    if (!blob) { cv.width = 1; say('Voice नहीं जुड़ा: नीचे "🎙️ Voiceover जोड़ें" दबाएँ'); return; }
    say('');
    if (peaksFor !== blob) {
      peaksFor = blob;
      peaks = null;
      try {
        const ac = new OfflineAudioContext(1, 1, 8000);
        const buf = await ac.decodeAudioData(await blob.arrayBuffer());
        const data = buf.getChannelData(0);
        const per = Math.floor(buf.sampleRate / 50);       // 50 peaks per second
        peaks = new Float32Array(Math.ceil(data.length / per));
        for (let i = 0; i < peaks.length; i++) {
          let m = 0;
          for (let j = i * per, e = Math.min(data.length, j + per); j < e; j++) { const v = Math.abs(data[j]); if (v > m) m = v; }
          peaks[i] = m;
        }
      } catch { peaks = null; }
      if (!els.timeline.contains(cv)) return drawWave();
    }
    if (!peaks) { say('ये voice file पढ़ी नहीं जा सकी: 🎙️ से दोबारा डालें'); return; }
    const W = Math.min(30000, Math.ceil((peaks.length / 50) * pps));
    const H = 30;
    cv.width = W; cv.height = H; cv.style.width = `${W}px`;
    const c = cv.getContext('2d');
    c.fillStyle = '#3ccf7a';
    const max = Math.max(0.01, ...peaks);
    for (let x = 0; x < W; x++) {
      const p = peaks[Math.min(peaks.length - 1, Math.floor((x / pps) * 50))] / max;
      const h = Math.max(1, p * (H - 4));
      c.fillRect(x, (H - h) / 2, 1, h);
    }
  }

  // ================================================================ timeline interaction
  let drag = null;
  els.tools.addEventListener('click', (e) => {
    const z = e.target.closest('button[data-z]');
    if (!z) return;
    pps = clamp(pps * Number(z.dataset.z), 12, 220);
    render();
  });
  els.timeline.addEventListener('click', (e) => {
    if (justDragged) { justDragged = false; return; }
    const c = e.target.closest('.tl-clip, .tl-mark');
    if (!c) { if (e.target.closest('.tl-rows')) { sel = null; render(); } return; }
    select({ type: c.dataset.type, wi: Number(c.dataset.wi), i: Number(c.dataset.i) });
  });
  let justDragged = false;

  function select(s) {
    sel = s;
    const it = items(api.plan()).find((x) => x.type === s.type && x.wi === s.wi && (s.type === 'world' || x.i === s.i));
    // bring the playhead onto the clip so the change is visible
    if (it) {
      const t = api.time();
      if (t < it.start || t > it.end) api.seek(it.type === 'world' ? it.start : Math.min(it.end, it.start + Math.min(0.7, (it.end - it.start) / 2)));
    }
    render();
  }

  els.timeline.addEventListener('pointerdown', (e) => {
    const c = e.target.closest('.tl-clip.sel, .tl-mark.sel');
    if (!c || c.classList.contains('fixed') || c.dataset.type === 'world' && !e.target.dataset.h) return;
    const s = { type: c.dataset.type, wi: Number(c.dataset.wi), i: Number(c.dataset.i) };
    const ref = refOf(s);
    if (!ref) return;
    e.preventDefault();
    c.setPointerCapture(e.pointerId);
    drag = { s, ref, el: c, mode: e.target.dataset.h || 'move', x0: e.clientX, orig: JSON.parse(JSON.stringify(ref)), moved: false };
    if (s.type === 'world') drag.next = JSON.parse(JSON.stringify({ start: api.plan().worlds[s.wi + 1].start, end: api.plan().worlds[s.wi + 1].end }));
  });
  els.timeline.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dt = snap((e.clientX - drag.x0) / pps);
    if (Math.abs(e.clientX - drag.x0) > 3) drag.moved = true;
    applyDrag(drag, dt);
    api.live();
    positionDragged(drag);
  });
  const endDrag = () => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    if (moved) { justDragged = true; setTimeout(() => { justDragged = false; }, 50); commit(); }
  };
  els.timeline.addEventListener('pointerup', endDrag);
  els.timeline.addEventListener('pointercancel', endDrag);

  function applyDrag(d, dt) {
    const plan = api.plan();
    const { s, ref, orig, mode } = d;
    const w = plan.worlds[s.wi];
    const dur = api.duration();
    if (s.type === 'obj' || s.type === 'drawn') {
      const k = 'in';
      const oEnd = orig.out ?? w.end;
      if (mode === 'move') {
        const len = oEnd - orig[k];
        ref[k] = clamp(orig[k] + dt, w.start, w.end - 0.1);
        if (orig.out != null) ref.out = clamp(ref[k] + len, ref[k] + 0.1, w.end);
      } else if (mode === 'l') ref[k] = clamp(orig[k] + dt, w.start, oEnd - 0.1);
      else { const o = clamp(oEnd + dt, ref[k] + 0.1, w.end); ref.out = o >= w.end - 0.02 ? null : o; }
    } else if (s.type === 'cap') {
      if (mode === 'move') {
        ref.t = clamp(orig.t + dt, 0, dur - 0.1);
        ref.accent_t = clamp(orig.accent_t + dt, ref.t, dur);
        if (orig.end != null) ref.end = orig.end + dt;
      } else if (mode === 'l') { ref.t = clamp(orig.t + dt, 0, (orig.end ?? dur) - 0.1); ref.accent_t = Math.max(ref.t, orig.accent_t); }
      else { const base = items(plan).find((x) => x.type === 'cap' && x.i === s.i); ref.end = Math.max(ref.t + 0.2, (orig.end ?? base.end) + dt); }
    } else if (s.type === 'sfx') {
      ref.t = clamp(orig.t + dt, 0, dur);
    } else if (s.type === 'cam') {
      ref.t = clamp(orig.t + dt, w.start + 0.05, w.end - 0.05);
    } else if (s.type === 'world' && mode === 'r') {
      const nw = plan.worlds[s.wi + 1];
      const b = clamp(orig.end + dt, w.start + 0.5, d.next.end - 0.5);
      w.end = b; nw.start = b;
      if (nw.camera[0]) nw.camera[0].t = b;
    }
  }

  function positionDragged(d) {
    const it = items(api.plan()).find((x) => x.type === d.s.type && x.wi === d.s.wi && (d.s.type === 'world' || x.i === d.s.i));
    if (!it) return;
    d.el.style.left = `calc(var(--tl-half) + ${(it.start * pps).toFixed(1)}px)`;
    if (!it.marker) d.el.style.width = `${Math.max(6, (it.end - it.start) * pps).toFixed(1)}px`;
  }

  // ================================================================ canvas gestures (move / resize the selection)
  const ptrs = new Map();
  let g = null;
  els.canvas.addEventListener('pointerdown', (e) => {
    if (!sel || !['obj', 'drawn', 'cam'].includes(sel.type)) return;
    const ref = refOf(sel);
    if (!ref) return;
    e.preventDefault();
    els.canvas.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const w = api.plan().worlds[sel.wi];
    const z = camPose(w, clamp(api.time(), w.start, w.end - 0.01)).z;
    g = { ref, z, orig: JSON.parse(JSON.stringify(ref)), start: new Map([...ptrs].map(([k, v]) => [k, { ...v }])), moved: false };
  });
  els.canvas.addEventListener('pointermove', (e) => {
    if (!g || !ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const f = 1080 / els.canvas.clientWidth;
    const ids = [...ptrs.keys()].filter((k) => g.start.has(k));
    const { ref, orig, z } = g;
    if (ids.length >= 2) {
      const [a, b] = ids;
      const d0 = Math.hypot(g.start.get(a).x - g.start.get(b).x, g.start.get(a).y - g.start.get(b).y);
      const d1 = Math.hypot(ptrs.get(a).x - ptrs.get(b).x, ptrs.get(a).y - ptrs.get(b).y);
      const k = clamp(d1 / Math.max(10, d0), 0.2, 5);
      if (sel.type === 'obj') ref.w = Math.round(clamp(orig.w * k, 20, 4000));
      else if (sel.type === 'drawn') { ref.size = Math.round(orig.size * k); ref.w = Math.round(orig.w * k); ref.r = Math.round(orig.r * k); }
      else ref.zoom = r2(clamp(orig.zoom * k, 0.3, 6));
    } else {
      const p0 = g.start.get(ids[0]), p1 = ptrs.get(ids[0]);
      const dx = ((p1.x - p0.x) * f) / z, dy = ((p1.y - p0.y) * f) / z;
      if (sel.type === 'cam') { ref.x = Math.round(orig.x - dx); ref.y = Math.round(orig.y - dy); }
      else {
        ref.x = Math.round(orig.x + dx); ref.y = Math.round(orig.y + dy);
        if (sel.type === 'drawn' && orig.to) ref.to = [Math.round(orig.to[0] + dx), Math.round(orig.to[1] + dy)];
      }
    }
    g.moved = true;
    api.live();
  });
  const endG = (e) => {
    ptrs.delete(e.pointerId);
    if (!g) return;
    if (ptrs.size === 0) { const m = g.moved; g = null; if (m) commit(); }
    else { g.orig = JSON.parse(JSON.stringify(g.ref)); g.start = new Map([...ptrs].map(([k, v]) => [k, { ...v }])); }
  };
  els.canvas.addEventListener('pointerup', endG);
  els.canvas.addEventListener('pointercancel', endG);

  // ================================================================ properties panel
  function renderProps() {
    const plan = api.plan();
    const P = els.props;
    if (!plan) { P.innerHTML = ''; return; }
    const tools = `<div class="ed-tools">
        <button data-act="add-obj">🧩<span>Object</span></button>
        <button data-act="add-cap">🔤<span>Text</span></button>
        <button data-act="add-drawn">✏️<span>Drawn</span></button>
        <button data-act="add-sfx">🔊<span>SFX</span></button>
        <button data-act="add-cam">🎥<span>Camera</span></button>
      </div>`;
    const ref = refOf(sel);
    if (!sel || !ref) {
      sel = null;
      P.innerHTML = `${tools}
        <p class="muted ed-hint">Timeline में किसी clip पर tap करें, फिर उसे खींचकर समय बदलें या किनारे खींचकर लंबाई। चुने हुए object को preview पर उंगली से खिसकाएँ, दो उंगलियों से छोटा-बड़ा करें। ＋ वाले buttons playhead के समय पर नई चीज़ जोड़ते हैं।</p>
        <div class="ed-item">
          <label class="ed-vol"><span>सभी SFX की आवाज़: <b>${Math.round(api.sfxVol() * 100)}%</b></span>
            <input type="range" min="0" max="100" step="5" value="${Math.round(api.sfxVol() * 100)}" data-act="sfxvol"></label>
          <button class="small block" data-act="auto-sfx">↻ SFX अपने-आप दोबारा लगाओ</button>
          <button class="small block ed-reset" data-act="reset">↺ सारे बदलाव हटाओ (Claude वाला plan वापस)</button>
        </div>`;
      return;
    }
    const s = sel;
    const p = (k) => (s.type === 'cap' ? `captions.${s.i}.${k}` : s.type === 'sfx' ? `sfx.${s.i}.${k}`
      : s.type === 'world' ? `worlds.${s.wi}.${k}` : `worlds.${s.wi}.${{ cam: 'camera', obj: 'objects', drawn: 'drawn' }[s.type]}.${s.i}.${k}`);
    const w = plan.worlds[s.wi];
    const imgs = plan.images;
    let title = '', fields = '';
    if (s.type === 'world') {
      title = `🎬 Scene ${w.id} · ${w.start.toFixed(1)}–${w.end.toFixed(1)}s`;
      fields = `${sel_(p('backdrop'), 'Backdrop', w.backdrop, [['', '(सिर्फ़ रंग)'], ...imgs.filter((im) => im.kind !== 'O').map((im) => [im.id, im.id])])}
        ${txt(p('color'), 'रंग', w.color, 'color')}${num(p('blur_back'), 'Back blur', w.blur_back, 1)}
        ${sel_(p('enter'), 'आना', w.enter, [['cut', 'cut'], ['zoom', 'zoom-through']])}${sel_(p('exit'), 'जाना', w.exit, [['cut', 'cut'], ['zoom', 'zoom-through']])}
        ${chk(p('dust'), 'Dust', w.dust)}
        ${w.enter === 'zoom' ? num(p('enter_at.0'), 'enter x', w.enter_at[0], 10) + num(p('enter_at.1'), 'enter y', w.enter_at[1], 10) : ''}
        ${w.exit === 'zoom' ? num(p('exit_at.0'), 'exit x', w.exit_at[0], 10) + num(p('exit_at.1'), 'exit y', w.exit_at[1], 10) : ''}`;
    } else if (s.type === 'cam') {
      const c = ref;
      title = `🎥 Camera key ${s.i + 1}`;
      fields = `${num(p('t'), 'समय', c.t, 0.1, s.i === 0)}${num(p('zoom'), 'zoom', c.zoom, 0.05)}${num(p('move'), 'move (s)', c.move, 0.05)}
        ${num(p('x'), 'x', c.x, 10)}${num(p('y'), 'y', c.y, 10)}${sel_(p('ease'), 'ease', c.ease, [['inout', 'inout'], ['out', 'out'], ['in', 'in']])}`;
    } else if (s.type === 'obj') {
      const o = ref;
      title = `🧩 ${o.img}`;
      fields = `${sel_(p('img'), 'Image', o.img, imgs.map((im) => [im.id, im.id]))}
        ${sel_(p('layer'), 'Layer', o.layer, [['back', 'back (पीछे)'], ['mid', 'mid'], ['front', 'front (आगे)']])}
        ${sel_(p('anim'), 'Animation', o.anim, ANIMS.map((a) => [a, ANIM_LABEL[a] || a]))}
        ${num(p('x'), 'x', o.x, 10)}${num(p('y'), 'y', o.y, 10)}${num(p('w'), 'चौड़ाई', o.w, 10)}
        ${num(p('rot'), 'घुमाव°', o.rot, 1)}${num(p('in'), 'आना (s)', o.in, 0.1)}${num(p('out'), 'जाना (s)', o.out, 0.1, false, true)}`;
    } else if (s.type === 'drawn') {
      const d = ref;
      title = `✏️ ${DRAWN_LABEL[d.kind]}`;
      fields = `${sel_(p('kind'), 'प्रकार', d.kind, DRAWN.map((k) => [k, DRAWN_LABEL[k]]))}
        ${d.kind === 'tag' ? txt(p('text'), 'Text', d.text) : ''}
        ${num(p('x'), 'x', d.x, 10)}${num(p('y'), 'y', d.y, 10)}
        ${d.kind === 'thread' ? num(p('to.0'), 'तक x', d.to[0], 10) + num(p('to.1'), 'तक y', d.to[1], 10) : ''}
        ${d.kind === 'ring' ? num(p('r'), 'radius', d.r, 5) : ''}${d.kind === 'tag' ? num(p('w'), 'चौड़ाई', d.w, 10) : ''}
        ${d.kind === 'counter' ? num(p('from'), 'से', d.from, 1) + num(p('value'), 'तक', d.value, 1) + num(p('size'), 'size', d.size, 5)
          + txt(p('prefix'), 'आगे text', d.prefix) + txt(p('suffix'), 'पीछे text', d.suffix) + num(p('dur'), 'गिनती (s)', d.dur, 0.1) : ''}
        ${num(p('in'), 'आना (s)', d.in, 0.1)}${num(p('out'), 'जाना (s)', d.out, 0.1, false, true)}`;
    } else if (s.type === 'cap') {
      const c = ref;
      title = '🔤 Caption';
      fields = `${txt(p('label'), 'Label (छोटी line)', c.label, 'text', 'full')}${txt(p('accent'), 'Accent (बड़ी, रंगीन)', c.accent, 'text', 'full')}
        ${num(p('t'), 'label समय', c.t, 0.1)}${num(p('accent_t'), 'accent समय', c.accent_t, 0.1)}${num(p('end'), 'हटना (s)', c.end, 0.1, false, true)}
        <div class="full ed-fams">${FAMILIES.map((f) => `<button class="fam fam-${f} ${f === c.color ? 'on' : ''}" data-act="fam" data-f="${f}" title="${f}"></button>`).join('')}</div>`;
    } else if (s.type === 'sfx') {
      const e = ref;
      title = `🔊 ${SFX_KINDS[e.kind].label}`;
      fields = `${sel_(p('kind'), 'आवाज़', e.kind, Object.entries(SFX_KINDS).map(([k, v]) => [k, v.label]))}
        ${num(p('t'), 'समय', e.t, 0.05)}${num(p('vol'), 'volume', e.vol, 0.1)}${e.kind === 'ticks' ? num(p('dur'), 'कितनी देर', e.dur ?? 1.2, 0.1) : ''}`;
    }
    const canDel = s.type !== 'world' && !(s.type === 'cam' && s.i === 0);
    const canPin = s.type === 'obj' || s.type === 'drawn';
    const canDup = ['obj', 'drawn', 'cap', 'sfx', 'cam'].includes(s.type);
    P.innerHTML = `${tools}
      <div class="ed-item sel">
        <div class="ed-head"><b>${esc(title)}</b>
          <span class="ed-acts">
            ${canPin ? '<button class="mini" data-act="pin" title="camera के बीच">📍</button>' : ''}
            ${canDup ? '<button class="mini" data-act="dup" title="copy">⧉</button>' : ''}
            ${canDel ? '<button class="mini del" data-act="del">🗑</button>' : ''}
            <button class="mini" data-act="close">✕</button>
          </span></div>
        <div class="ed-grid">${fields}</div>
      </div>`;
  }

  function num(path, label, v, step, disabled = false, optional = false) {
    return `<label><span>${label}</span><input type="number" inputmode="decimal" step="${step}" data-p="${path}" data-type="num"${optional ? ' data-opt="1" placeholder="—"' : ''}
      value="${v == null ? '' : r2(v)}"${disabled ? ' disabled' : ''}></label>`;
  }
  function txt(path, label, v, type = 'text', cls = '') {
    return `<label class="${cls}"><span>${label}</span><input type="${type}" data-p="${path}" data-type="str" value="${esc(v)}"></label>`;
  }
  function sel_(path, label, v, opts) {
    return `<label><span>${label}</span><select data-p="${path}" data-type="str">${opts.map(([k, t]) => `<option value="${esc(k)}"${k === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  }
  function chk(path, label, v) {
    return `<label class="ed-chk"><input type="checkbox" data-p="${path}" data-type="bool"${v ? ' checked' : ''}><span>${label}</span></label>`;
  }
  function walk(path) {
    const parts = path.split('.');
    let o = api.plan();
    for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]];
    return [o, parts[parts.length - 1]];
  }
  function focusNow(wi) {
    const w = api.plan().worlds[wi];
    const t = clamp(api.time(), w.start, w.end - 0.01);
    const p = camPose(w, t);
    return { t, x: Math.round(p.cx), y: Math.round(p.cy + 190 / p.z), z: p.z };
  }

  els.props.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.act === 'sfxvol') { api.setSfxVol(Number(el.value) / 100); renderProps(); return; }
    if (!el.dataset.p) return;
    const [o, k] = walk(el.dataset.p);
    if (el.dataset.type === 'num') {
      if (el.value === '' && el.dataset.opt) o[k] = null;
      else { const v = parseFloat(el.value); if (!Number.isFinite(v)) { renderProps(); return; } o[k] = v; }
    } else if (el.dataset.type === 'bool') o[k] = el.checked;
    else o[k] = el.value;
    commit();
  });

  els.props.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const plan = api.plan();
    const act = b.dataset.act;
    if (act === 'close') { sel = null; render(); return; }
    if (act === 'reset') {
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'पक्का? सारे बदलाव हट जाएँगे। दोबारा दबाएँ'; return; }
      sel = null; api.reset(); return;
    }
    if (act === 'auto-sfx') { api.resetSfx(); return; }
    const ref = refOf(sel);
    if (act === 'fam') { ref.color = b.dataset.f; commit(); return; }
    if (act === 'del') { const arr = arrOf(sel); arr.splice(sel.i, 1); sel = null; commit(); return; }
    if (act === 'dup') {
      const arr = arrOf(sel);
      const copy = JSON.parse(JSON.stringify(ref));
      if ('x' in copy && sel.type !== 'cam') { copy.x += 60; copy.y += 60; }
      arr.splice(sel.i + 1, 0, copy);
      sel = { ...sel, i: sel.i + 1 };
      commit();
      return;
    }
    if (act === 'pin') { const f = focusNow(sel.wi); ref.x = f.x; ref.y = f.y; commit(); return; }

    // ＋ tools: add at the playhead, in the world under the playhead
    const wi = worldIndex(plan, api.time());
    const w = plan.worlds[wi];
    const f = focusNow(wi);
    if (act === 'add-obj') {
      const im = plan.images.find((x) => x.kind === 'O') || plan.images[0];
      if (!im) { api.toast('पहले images list में कोई image होनी चाहिए'); return; }
      w.objects.push({ img: im.id, layer: 'mid', x: f.x, y: f.y, w: 500, rot: 0, in: r2(f.t), anim: 'pop', out: null, swap: null });
      sel = { type: 'obj', wi, i: w.objects.length - 1 };
    } else if (act === 'add-drawn') {
      w.drawn.push({ kind: 'check', text: '', x: f.x, y: f.y, to: [f.x + 400, f.y], w: 320, r: 120, size: 160, rot: 0, in: r2(f.t), out: null, from: 0, value: 100, dur: 1.2, prefix: '', suffix: '' });
      sel = { type: 'drawn', wi, i: w.drawn.length - 1 };
    } else if (act === 'add-cap') {
      plan.captions.push({ t: r2(f.t), label: 'TEXT', accent: '', accent_t: r2(f.t), color: 'gold', end: null });
      sel = { type: 'cap', wi: 0, i: plan.captions.length - 1 };
    } else if (act === 'add-sfx') {
      plan.sfx.push({ t: r2(f.t), kind: 'pop', vol: 0.7 });
      sel = { type: 'sfx', wi: 0, i: plan.sfx.length - 1 };
    } else if (act === 'add-cam') {
      w.camera.push({ t: r2(Math.max(f.t, w.start + 0.05)), x: f.x, y: f.y, zoom: r2(f.z), move: 0.75, ease: 'inout', drift: 0.05 });
      sel = { type: 'cam', wi, i: w.camera.length - 1 };
    }
    commit();
  });

  window.addEventListener('resize', () => { if (els.timeline.offsetParent) renderTimeline(); });

  return {
    render,
    clear() { sel = null; peaksFor = null; },
    /** move the timeline with the playhead (playback, or seeks from outside) */
    follow(t) {
      updateNow(t);
      const sc = els.timeline.querySelector('.tl-scroll');
      if (!sc || drag) return;
      const x = t * pps;
      if (Math.abs(sc.scrollLeft - x) > 0.5) { ignoreScroll = true; sc.scrollLeft = x; }
    },
  };
}
