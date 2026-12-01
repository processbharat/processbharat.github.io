import { parseTimestamps, wordTimings, parsePlan, fmt, fmtClock, MOTIONS, TEXT_STYLES, TRANSITIONS } from './parse.js';
import { STYLES, buildMasterPrompt, buildFixPrompt, allImagePrompts } from './prompts.js';
import { Renderer, loadImage } from './render.js';
import { exportMP4, cancelExport } from './export.js';
import * as store from './store.js';
import { DEMO_SRT, DEMO_PLAN } from './demo.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const state = {
  step: 1,
  cues: [],
  plan: null,
  audioBlob: null,
  imageBlobs: new Map(), // scene id -> Blob
  thumbs: new Map(), // scene id -> object URL
  t: 0,
  playing: false,
  exporting: false,
  cancel: false,
  result: null,
};

const renderer = new Renderer($('canvas'));
const audio = $('audio');

// ------------------------------------------------------------------ UI helpers
let toastTimer;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
}

async function copy(text, label = 'Copy हो गया ✓') {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast(label);
}

function go(step) {
  state.step = Math.min(5, Math.max(1, step));
  document.querySelectorAll('section.step').forEach((s) => { s.hidden = Number(s.dataset.step) !== state.step; });
  document.querySelectorAll('.steps button').forEach((b) => b.classList.toggle('active', Number(b.dataset.step) === state.step));
  $('prevBtn').style.visibility = state.step === 1 ? 'hidden' : 'visible';
  $('nextBtn').textContent = state.step === 5 ? 'Export ↓' : 'आगे →';
  if (state.step === 2) refreshPrompt();
  if (state.step === 5) { sizeRenderer(); drawNow(); }
  if (state.step !== 5) setPlaying(false);
  window.scrollTo({ top: 0 });
  store.set('step', state.step);
}

function markDone() {
  const done = {
    1: state.cues.length > 0,
    2: state.cues.length > 0,
    3: !!state.plan,
    4: !!state.plan && state.plan.scenes.every((s) => state.imageBlobs.has(s.id)),
    5: !!state.result,
  };
  document.querySelectorAll('.steps button').forEach((b) => b.classList.toggle('done', done[b.dataset.step]));
}

document.querySelectorAll('.steps button').forEach((b) => b.addEventListener('click', () => go(Number(b.dataset.step))));
$('prevBtn').addEventListener('click', () => go(state.step - 1));
$('nextBtn').addEventListener('click', () => {
  if (state.step === 1 && !state.cues.length) { toast('पहले timestamps डालें'); return; }
  if (state.step === 3 && !state.plan) { toast('पहले "Scenes बनाओ" दबाएँ'); return; }
  if (state.step === 5) { $('exportBtn').scrollIntoView({ behavior: 'smooth' }); return; }
  go(state.step + 1);
});

// ------------------------------------------------------------------ STEP 1: timestamps + audio
function applyTimestamps(text, save = true) {
  state.cues = parseTimestamps(text);
  renderer.words = wordTimings(state.cues);
  const box = $('srtSummary');
  if (!text.trim()) box.innerHTML = '';
  else if (!state.cues.length) box.innerHTML = '<span class="err">कोई timestamp नहीं मिला। format check करें।</span>';
  else {
    const dur = state.cues[state.cues.length - 1].end;
    box.innerHTML = `<span class="ok">✓ ${state.cues.length} lines · ${fmtClock(dur)} मिनट</span>
      <ul>${state.cues.slice(0, 3).map((c) => `<li><span class="cue-t">${fmt(c.start)}–${fmt(c.end)}</span> ${esc(c.text)}</li>`).join('')}
      ${state.cues.length > 3 ? '<li>…</li>' : ''}</ul>`;
  }
  if (save) store.set('srt', text);
  markDone();
}
$('srtInput').addEventListener('input', (e) => applyTimestamps(e.target.value));
$('srtFile').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const text = await f.text();
  $('srtInput').value = text;
  applyTimestamps(text);
  e.target.value = '';
});

function setAudio(blob, name) {
  state.audioBlob = blob;
  if (audio.src) URL.revokeObjectURL(audio.src);
  audio.src = blob ? URL.createObjectURL(blob) : '';
  renderer.audioDuration = 0;
  const label = $('audioFile').parentElement;
  label.firstChild.textContent = blob ? `🎙️ ${name || 'Voiceover'} ✓` : '🎙️ Voiceover audio';
}
audio.addEventListener('loadedmetadata', () => { renderer.audioDuration = Number.isFinite(audio.duration) ? audio.duration : 0; });
$('audioFile').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  setAudio(f, f.name);
  await store.set('audio', f);
  await store.set('audioName', f.name);
  e.target.value = '';
  toast('Voiceover जुड़ गया ✓');
});

// ------------------------------------------------------------------ STEP 2: master prompt
$('style').innerHTML = Object.entries(STYLES).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('');
function refreshPrompt() {
  if (!state.cues.length) { $('promptOut').value = 'पहले Step 1 में timestamps डालें।'; return; }
  $('promptOut').value = buildMasterPrompt({
    cues: state.cues, styleKey: $('style').value, aspect: $('aspect').value, topic: $('topic').value.trim(),
  });
}
for (const id of ['topic', 'style', 'aspect']) {
  $(id).addEventListener('input', () => {
    refreshPrompt();
    store.set('settings', { topic: $('topic').value, style: $('style').value, aspect: $('aspect').value });
  });
}
$('copyPrompt').addEventListener('click', () => {
  if (!state.cues.length) { toast('पहले timestamps डालें'); return; }
  copy($('promptOut').value, 'Prompt copy हो गया ✓ अब Claude में paste करें');
});

// ------------------------------------------------------------------ STEP 3: plan
function totalDuration() {
  return Math.max(state.cues.length ? state.cues[state.cues.length - 1].end : 0, renderer.audioDuration || 0);
}

async function applyPlan(plan) {
  state.plan = plan;
  renderer.plan = plan;
  // load stored images for these ids
  state.imageBlobs.clear();
  renderer.images.clear();
  for (const url of state.thumbs.values()) URL.revokeObjectURL(url);
  state.thumbs.clear();
  await Promise.all(plan.scenes.map(async (s) => {
    const blob = await store.get(`img:${s.id}`);
    if (blob) await setImage(s.id, blob, false);
  }));
  renderCards();
  markDone();
}

$('parsePlan').addEventListener('click', async () => {
  const raw = $('planInput').value;
  const box = $('planMsg');
  store.set('planText', raw);
  try {
    const { plan, warnings } = parsePlan(raw, totalDuration());
    await store.set('plan', plan);
    await applyPlan(plan);
    box.innerHTML = `<div class="msg ok">✓ ${plan.scenes.length} scenes बने${plan.title ? `: <b>${esc(plan.title)}</b>` : ''}</div>`
      + (warnings.length ? `<div class="msg warn">${warnings.map(esc).join('<br>')}</div>` : '');
    setTimeout(() => go(4), 600);
  } catch (e) {
    box.innerHTML = `<div class="msg err"><b>गड़बड़:</b> ${esc(e.message)}
      <button id="fixPrompt" class="small">📋 सुधार prompt copy करें</button>
      <span class="muted">इसे उसी Claude chat में भेजें, फिर नया जवाब यहाँ paste करें।</span></div>`;
    $('fixPrompt').addEventListener('click', () => copy(buildFixPrompt(raw, e.message)));
  }
});

// ------------------------------------------------------------------ STEP 4: scene cards
const STYLE_LABEL = { none: '', title: 'Title', keyword: 'Keyword', rolling: 'Rolling', lower_third: 'Lower third', counter: 'Counter' };
const opt = (list, v) => list.map((x) => `<option ${x === v ? 'selected' : ''}>${x}</option>`).join('');

function renderCards() {
  const plan = state.plan;
  if (!plan) { $('cards').innerHTML = '<p class="muted">पहले Step 3 में Scene Plan paste करें।</p>'; return; }
  const portrait = $('aspect').value === '9:16';
  $('cards').innerHTML = plan.scenes.map((s) => `
    <article class="card" data-id="${s.id}">
      <div class="media ${portrait ? 'portrait' : ''}">
        <span class="badge">Scene ${s.id} · ${fmt(s.start)}–${fmt(s.end)}s</span>
        ${state.thumbs.has(s.id) ? `<img src="${state.thumbs.get(s.id)}" alt="">` : '<span>Image नहीं है</span>'}
        <div class="tags">${[STYLE_LABEL[s.text_style], s.motion, s.transition !== 'cut' ? s.transition : ''].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join('')}</div>
      </div>
      <div class="body">
        <div class="vo">${esc(s.text || '')}</div>
        ${s.headline ? `<div><b style="color:var(--accent)">Screen text:</b> ${esc(s.headline)}</div>` : ''}
        <div class="prompt">${esc(s.image_prompt || '(image prompt नहीं है)')}</div>
        <div class="btns">
          <button data-act="img">🖼 Image prompt</button>
          <button data-act="vid">🎥 Flow prompt</button>
          <button data-act="attach" class="attach">${state.thumbs.has(s.id) ? '↻ बदलें' : '＋ Attach'}</button>
        </div>
        <details>
          <summary>✏️ Edit (text, animation)</summary>
          <div class="edit">
            <label class="full">Screen text (headline)<input data-k="headline" type="text" value="${esc(s.headline)}"></label>
            <label>Graphic<select data-k="text_style">${opt(TEXT_STYLES, s.text_style)}</select></label>
            <label>Motion<select data-k="motion">${opt(MOTIONS, s.motion)}</select></label>
            <label>Transition<select data-k="transition">${opt(TRANSITIONS, s.transition)}</select></label>
            <label>Subtext (lower third)<input data-k="subtext" type="text" value="${esc(s.subtext)}"></label>
            <label class="full">Rolling शब्द (comma से)<input data-k="rolling_words" type="text" value="${esc(s.rolling_words.join(', '))}"></label>
            <label>Highlight शब्द<input data-k="highlight" type="text" value="${esc(s.highlight)}"></label>
            <label>Counter तक<input data-k="counter_to" type="number" value="${s.counter ? s.counter.to : ''}"></label>
            <label>Counter suffix<input data-k="counter_suffix" type="text" value="${esc(s.counter ? s.counter.suffix : '')}"></label>
            ${state.thumbs.has(s.id) ? '<button data-act="remove" class="small full">🗑 Image हटाएँ</button>' : ''}
          </div>
        </details>
      </div>
    </article>`).join('');
  const have = plan.scenes.filter((s) => state.imageBlobs.has(s.id)).length;
  $('imgCount').textContent = `${have}/${plan.scenes.length} images`;
  $('imgCount').classList.toggle('full', have === plan.scenes.length);
}

let attachFor = null;
$('cards').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const id = Number(btn.closest('.card').dataset.id);
  const s = state.plan.scenes.find((x) => x.id === id);
  if (btn.dataset.act === 'img') copy(s.image_prompt, `Scene ${id} image prompt copy ✓`);
  if (btn.dataset.act === 'vid') copy(s.video_prompt, `Scene ${id} Flow prompt copy ✓`);
  if (btn.dataset.act === 'attach') { attachFor = id; $('hiddenImg').click(); }
  if (btn.dataset.act === 'remove') removeImage(id);
});
$('cards').addEventListener('change', (e) => {
  const el = e.target.closest('[data-k]');
  if (!el) return;
  const id = Number(el.closest('.card').dataset.id);
  const s = state.plan.scenes.find((x) => x.id === id);
  const k = el.dataset.k;
  const v = el.value;
  if (k === 'rolling_words') s.rolling_words = v.split(/[,،]/).map((x) => x.trim()).filter(Boolean);
  else if (k === 'counter_to') s.counter = { from: 0, prefix: '', suffix: '', ...(s.counter || {}), to: Number(v) || 0 };
  else if (k === 'counter_suffix') s.counter = { from: 0, to: 0, prefix: '', ...(s.counter || {}), suffix: v };
  else s[k] = v;
  store.set('plan', state.plan);
  const open = el.closest('details').open;
  renderCards();
  if (open) document.querySelector(`.card[data-id="${id}"] details`).open = true;
  toast('बदलाव save ✓');
});
$('hiddenImg').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f || attachFor == null) return;
  try {
    await setImage(attachFor, f, true);
    renderCards();
    markDone();
    toast(`Scene ${attachFor} में image लग गई ✓`);
  } catch (err) {
    toast(`Image नहीं खुली: ${err.message}`);
  }
});
$('copyAllPrompts').addEventListener('click', () => {
  if (state.plan) copy(allImagePrompts(state.plan), 'सभी image prompts copy ✓');
});

async function setImage(id, blob, save) {
  const bmp = await loadImage(blob);
  renderer.images.get(id)?.close?.();
  renderer.images.set(id, bmp);
  state.imageBlobs.set(id, blob);
  if (state.thumbs.has(id)) URL.revokeObjectURL(state.thumbs.get(id));
  state.thumbs.set(id, URL.createObjectURL(blob));
  if (save) await store.set(`img:${id}`, blob);
}
async function removeImage(id) {
  renderer.images.get(id)?.close?.();
  renderer.images.delete(id);
  state.imageBlobs.delete(id);
  if (state.thumbs.has(id)) URL.revokeObjectURL(state.thumbs.get(id));
  state.thumbs.delete(id);
  await store.del(`img:${id}`);
  renderCards();
  markDone();
}

// ------------------------------------------------------------------ STEP 5: preview
function sizeRenderer() {
  const q = Number($('quality').value);
  const portrait = $('aspect').value === '9:16';
  const long = Math.round((q * 16) / 9);
  const [W, H] = portrait ? [q, long] : [long, q];
  if (renderer.W !== W || renderer.H !== H) renderer.setSize(W, H);
}
function drawNow() { renderer.draw(state.t); updateClock(); }
function updateClock() {
  const d = renderer.duration();
  $('seek').value = String(Math.round((state.t / d) * 1000));
  $('clock').textContent = fmtClock(state.t);
}
function setPlaying(p) {
  state.playing = p;
  $('play').textContent = p ? '❚❚' : '▶';
  if (state.audioBlob) {
    if (p) { audio.currentTime = state.t; audio.play().catch(() => {}); } else audio.pause();
  }
}
$('play').addEventListener('click', () => {
  if (!state.plan) { toast('पहले Scene Plan डालें'); return; }
  if (state.t >= renderer.duration() - 0.05) state.t = 0;
  setPlaying(!state.playing);
});
$('seek').addEventListener('input', (e) => {
  state.t = (Number(e.target.value) / 1000) * renderer.duration();
  if (state.playing && state.audioBlob) audio.currentTime = state.t;
  drawNow();
});
for (const id of ['quality', 'aspect']) $(id).addEventListener('change', () => { sizeRenderer(); drawNow(); renderCards(); });
$('optCaptions').addEventListener('change', (e) => { renderer.opts.captions = e.target.checked; drawNow(); });
$('optWatermark').addEventListener('change', (e) => { renderer.opts.watermark = e.target.checked; drawNow(); });

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (state.playing && !state.exporting) {
    const d = renderer.duration();
    state.t = state.audioBlob && !audio.paused ? audio.currentTime : state.t + dt;
    if (state.t >= d) { state.t = d; setPlaying(false); }
    drawNow();
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// ------------------------------------------------------------------ export
let wakeLock = null;
$('exportBtn').addEventListener('click', async () => {
  if (!state.plan) { toast('पहले Scene Plan डालें'); return; }
  const missing = state.plan.scenes.filter((s) => !state.imageBlobs.has(s.id)).length;
  if (missing && !confirm(`${missing} scenes में image नहीं है (वहाँ खाली background आएगा)। फिर भी export करें?`)) return;

  setPlaying(false);
  sizeRenderer();
  state.exporting = true;
  state.cancel = false;
  $('exportBtn').disabled = true;
  $('exportBox').hidden = false;
  $('resultBox').hidden = true;
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { wakeLock = null; }
  const fps = Number($('fps').value);
  const duration = renderer.duration();
  const t0 = performance.now();
  const status = (msg, frac) => {
    $('exportStatus').textContent = msg;
    if (frac != null) $('pbarFill').style.width = `${Math.min(100, frac * 100).toFixed(1)}%`;
  };
  try {
    const blob = await exportMP4({
      drawFrame: (t) => renderer.draw(t),
      canvas: renderer.canvas, duration, fps, audio: state.audioBlob,
      onStatus: status, isCancelled: () => state.cancel,
    });
    const secs = Math.round((performance.now() - t0) / 1000);
    showResult(blob, `${renderer.W}×${renderer.H} · ${fps}fps · ${fmtClock(duration)} · ${secs}s में बना`);
  } catch (e) {
    if (e.message !== 'cancelled' && !state.cancel) alert(`Export fail: ${e.message}`);
  } finally {
    state.exporting = false;
    $('exportBtn').disabled = false;
    $('exportBox').hidden = true;
    wakeLock?.release?.().catch(() => {});
    drawNow();
  }
});
$('cancelExport').addEventListener('click', () => { state.cancel = true; cancelExport(); });

function fileName() {
  const t = (state.plan?.title || $('topic').value || 'video').trim();
  const slug = t.replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40) || 'video';
  return `process-bharat-${slug}.mp4`;
}
function showResult(blob, info) {
  if (state.result) URL.revokeObjectURL(state.result.url);
  const name = fileName();
  state.result = { url: URL.createObjectURL(blob), file: new File([blob], name, { type: 'video/mp4' }) };
  $('resultVideo').src = state.result.url;
  $('downloadLink').href = state.result.url;
  $('downloadLink').download = name;
  $('resultInfo').textContent = `${name} · ${(blob.size / 1e6).toFixed(1)} MB · ${info}`;
  $('shareBtn').hidden = !(navigator.canShare && navigator.canShare({ files: [state.result.file] }));
  $('resultBox').hidden = false;
  markDone();
  $('resultBox').scrollIntoView({ behavior: 'smooth' });
}
$('shareBtn').addEventListener('click', async () => {
  try { await navigator.share({ files: [state.result.file], title: state.plan?.title || 'Process Bharat' }); } catch { /* closed */ }
});

// ------------------------------------------------------------------ demo
$('demoBtn').addEventListener('click', async () => {
  if ((state.cues.length || state.plan) && !confirm('अभी का काम demo से बदल जाएगा। ठीक है?')) return;
  for (const k of await store.keys()) if (String(k).startsWith('img:')) await store.del(k);
  $('srtInput').value = DEMO_SRT;
  applyTimestamps(DEMO_SRT);
  $('topic').value = 'ब्रेड कैसे बनती है';
  store.set('settings', { topic: $('topic').value, style: 'process', aspect: $('aspect').value });
  const planText = JSON.stringify(DEMO_PLAN, null, 2);
  $('planInput').value = planText;
  store.set('planText', planText);
  const { plan } = parsePlan(planText, totalDuration());
  await store.set('plan', plan);
  await applyPlan(plan);
  toast('Demo भर गया। Step 5 में preview देखें');
});

// ------------------------------------------------------------------ boot
(async () => {
  const [srt, settings, planText, plan, audioBlob, audioName, step] = await Promise.all(
    ['srt', 'settings', 'planText', 'plan', 'audio', 'audioName', 'step'].map((k) => store.get(k)),
  );
  if (settings) {
    $('topic').value = settings.topic || '';
    if (settings.style) $('style').value = settings.style;
    if (settings.aspect) $('aspect').value = settings.aspect;
  }
  if (srt) { $('srtInput').value = srt; applyTimestamps(srt, false); }
  if (planText) $('planInput').value = planText;
  if (audioBlob) setAudio(audioBlob, audioName);
  if (plan?.scenes?.length) await applyPlan(plan); else renderCards();
  document.fonts?.load('800 40px "Noto Sans Devanagari"').then(() => drawNow()).catch(() => {});
  go(step || 1);
})();
