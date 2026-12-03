import { parseTimestamps, fmt, fmtClock } from './parse.js';
import { parsePlan, serializePlan } from './plan.js';
import { renderSfxTrack, autoSfx } from './sfx.js';
import { createEditor } from './editor.js';
import { CAPTION_LANGS, buildMasterPrompt, buildFixPrompt, imagePromptList } from './prompts.js';
import { DioramaRenderer } from './diorama.js';
import { cutoutWhite, cutoutNone, cutoutAlpha, prepBackdrop } from './cutout.js';
import { exportMP4, cancelExport } from './export.js';
import * as store from './store.js';
import { DEMO_SRT, DEMO_PLAN } from './demo.js';
import { STYLES, DEFAULT_STYLE, TUTORIAL_URL } from './styles.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const state = {
  step: 1,
  cues: [],
  plan: null,
  audioBlob: null,
  musicBlob: null,
  sfxBlob: null,
  sfxVol: 1,
  thumbs: new Map(),   // image id -> object URL of the prepared preview (cut-out / graded)
  status: new Map(),
  cutMode: new Map(),  // image id -> 'alpha' when the user's file was already cut out   // image id -> 'ok' | 'busy' | error text
  t: 0,
  playing: false,
  exporting: false,
  cancel: false,
  result: null,
};

const renderer = new DioramaRenderer($('canvas'));
const audio = $('audio');
const music = $('music');
music.volume = 0.1;
const sfxEl = $('sfxAudio');

// ------------------------------------------------------------------ UI helpers
let toastTimer;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2400);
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
  state.step = Math.min(5, Math.max(0, step));
  const home = state.step === 0;
  document.body.classList.toggle('at-home', home);
  document.querySelectorAll('section.step').forEach((s) => { s.hidden = Number(s.dataset.step) !== state.step; });
  document.querySelectorAll('.steps button').forEach((b) => b.classList.toggle('active', Number(b.dataset.step) === state.step));
  $('prevBtn').textContent = state.step === 1 ? '🏠 Home' : '← पीछे';
  $('nextBtn').textContent = state.step === 5 ? 'Export ↓' : 'आगे →';
  if (home) renderHome();
  if (state.step === 2) refreshPrompt();
  if (state.step === 5) { sizeRenderer(); drawNow(); }
  if (state.step !== 5) { setPlaying(false); if (state.editing) setEditing(false); }
  window.scrollTo({ top: 0 });
  if (!home) { state.lastStep = state.step; store.set('step', state.step); }
}

// ------------------------------------------------------------------ HOME
function renderHome() {
  const has = state.cues.length || state.plan;
  $('continueBtn').hidden = !has;
  $('continueBtn').textContent = state.plan?.title ? `▶ जारी रखें: ${state.plan.title}` : '▶ जारी रखें';
  $('newBtn').classList.toggle('primary', !has);
  $('newBtn').textContent = has ? '＋ नया video' : '＋ नया video शुरू करें';
  $('newBtn').parentElement.classList.toggle('one', !has);
  const cur = state.style || DEFAULT_STYLE;
  $('styleList').innerHTML = STYLES.map((st) => `
    <button class="style-card ${st.id === cur ? 'on' : ''}" data-style="${st.id}" ${st.ready ? '' : 'disabled'}>
      <span class="swatch">${st.swatch.map((c) => `<i style="background:${c}"></i>`).join('')}</span>
      <b>${esc(st.name)}</b><span class="muted">${esc(st.desc)}</span>
      <span class="badge-s">${st.id === cur ? '✓ चुना हुआ' : st.ready ? 'चुनें' : 'जल्द'}</span>
    </button>`).join('') + `
    <div class="style-card soon"><span class="swatch"><i></i><i></i><i></i><i></i></span>
      <b>और styles</b><span class="muted">नए video styles जल्द आ रहे हैं।</span><span class="badge-s">जल्द</span></div>`;
}
// Tutorial = our YouTube video (thumbnail; tap plays it right here)
function youtubeId(url) {
  const m = String(url).match(/(?:youtu\.be\/|v=|shorts\/|embed\/|live\/)([\w-]{11})/);
  return m ? m[1] : '';
}
function renderTutorial() {
  const id = youtubeId(TUTORIAL_URL);
  $('tutorial').innerHTML = id
    ? `<button class="yt-thumb" data-yt="${id}" aria-label="Tutorial video चलाएँ">
         <img src="https://i.ytimg.com/vi/${id}/hqdefault.jpg" alt="">
         <span class="yt-play">▶</span><span class="yt-label">पूरा tutorial देखें</span></button>
       <a class="yt-open" href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener">YouTube app में खोलें ↗</a>`
    : '<div class="yt-soon"><span>▶</span><b>Tutorial video जल्द आ रहा है</b><p class="muted">Process Bharat YouTube channel पर पूरा तरीका दिखाया जाएगा।</p></div>';
}
$('tutorial').addEventListener('click', (e) => {
  const b = e.target.closest('[data-yt]');
  if (!b) return;
  b.outerHTML = `<div class="yt-frame"><iframe src="https://www.youtube-nocookie.com/embed/${b.dataset.yt}?autoplay=1&rel=0&playsinline=1"
    title="Tutorial" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>`;
});
renderTutorial();
// ------------------------------------------------------------------ install (PWA)
let installEvt = null;
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
function showInstall() {
  const box = $('installBox');
  if (standalone() || window.PB_PREVIEW) { box.hidden = true; return; }
  if (installEvt) { box.hidden = false; $('installBtn').hidden = false; return; }
  if (isIOS) {
    box.hidden = false;
    $('installBtn').hidden = true;
    $('installText').textContent = 'Safari में नीचे Share (⬆️) दबाएँ, फिर "Add to Home Screen" चुनें।';
  }
}
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; showInstall(); });
window.addEventListener('appinstalled', () => { installEvt = null; $('installBox').hidden = true; toast('App install हो गया ✓ Home screen पर "PB Video" देखें'); });
$('installBtn').addEventListener('click', async () => {
  if (!installEvt) return;
  installEvt.prompt();
  const { outcome } = await installEvt.userChoice.catch(() => ({}));
  if (outcome === 'accepted') $('installBox').hidden = true;
  installEvt = null;
});
if ('serviceWorker' in navigator && !window.PB_PREVIEW && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('sw', e));
}
showInstall();

$('homeBtn').addEventListener('click', () => go(0));
$('continueBtn').addEventListener('click', () => go(state.lastStep || 1));
$('newBtn').addEventListener('click', async () => {
  if ((state.cues.length || state.plan) && !state.newOk) {
    state.newOk = true;
    $('newBtn').textContent = 'पक्का? अभी का project हट जाएगा। दोबारा दबाएँ';
    setTimeout(() => { state.newOk = false; renderHome(); }, 4000);
    return;
  }
  state.newOk = false;
  for (const k of await store.keys()) {
    if (String(k).startsWith('asset:') || ['srt', 'planText', 'plan', 'planEdit', 'audio', 'audioName', 'step'].includes(k)) await store.del(k);
  }
  await store.set('step', 1);
  await store.set('openStep', 1);
  location.reload();
});
$('styleList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-style]');
  if (!b || b.disabled) return;
  state.style = b.dataset.style;
  store.set('style', state.style);
  renderHome();
});
$('tutDemo').addEventListener('click', () => $('demoBtn').click());

const haveImage = (id) => state.status.get(id) === 'ok';

function markDone() {
  const done = {
    1: state.cues.length > 0,
    2: state.cues.length > 0,
    3: !!state.plan,
    4: !!state.plan && state.plan.images.every((im) => haveImage(im.id)),
    5: !!state.result,
  };
  document.querySelectorAll('.steps button').forEach((b) => b.classList.toggle('done', done[b.dataset.step]));
}

document.querySelectorAll('.steps button').forEach((b) => b.addEventListener('click', () => go(Number(b.dataset.step))));
$('prevBtn').addEventListener('click', () => go(state.step - 1));   // step 1 → home
$('nextBtn').addEventListener('click', () => {
  if (state.step === 1 && !state.cues.length) { toast('पहले timestamps डालें'); return; }
  if (state.step === 3 && !state.plan) { toast('पहले "Scenes बनाओ" दबाएँ'); return; }
  if (state.step === 5) { $('exportBtn').scrollIntoView({ behavior: 'smooth' }); return; }
  go(state.step + 1);
});

// ------------------------------------------------------------------ STEP 1: timestamps + voiceover
function applyTimestamps(text, save = true) {
  state.cues = parseTimestamps(text);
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
  checkSync();
  markDone();
}

// SRT और voiceover की लंबाई मिलाओ: गलत SRT होगी तो video आवाज़ से नहीं मिलेगा
function checkSync() {
  const box = $('srtWarn');
  const a = renderer.audioDuration || 0;
  const s = state.cues.length ? state.cues[state.cues.length - 1].end : 0;
  if (!a || !s || Math.abs(a - s) <= 2) { box.hidden = true; return; }
  box.hidden = false;
  box.innerHTML = `⚠️ <b>SRT और voiceover मेल नहीं खाते।</b><br>
    Voiceover: <b>${fmtClock(a)}</b> · SRT का आख़िरी समय: <b>${fmtClock(s)}</b><br>
    ${s < a ? 'SRT छोटी है, शायद किसी और audio की है या अधूरी है।' : 'SRT voiceover से लंबी है, शायद किसी और audio की है।'}
    इसी voiceover की सही SRT डालें, वरना scenes आवाज़ से आगे-पीछे चलेंगे।`;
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

/** Copy a picked file into memory, so the saved copy stays readable after the tab reloads (Android pickers). */
async function keepCopy(f) {
  const buf = await f.arrayBuffer();
  return new Blob([buf], { type: f.type || '' });
}
/** A saved blob that can no longer be read (moved/deleted on the phone) is useless: check before using it. */
async function readable(blob) {
  try { await blob.slice(0, 64).arrayBuffer(); return blob.size > 0; } catch { return false; }
}

function setFileLabel(input, text) { input.parentElement.firstChild.textContent = text; }

function setAudio(blob, name) {
  state.audioBlob = blob;
  if (audio.src) URL.revokeObjectURL(audio.src);
  audio.src = blob ? URL.createObjectURL(blob) : '';
  renderer.audioDuration = 0;
  setFileLabel($('audioFile'), blob ? `🎙️ ${name || 'Voiceover'} ✓` : '🎙️ Voiceover audio');
  setFileLabel($('audioFile5'), blob ? `🎙️ Voiceover ✓ (बदलें)` : '🎙️ Voiceover जोड़ें');
}
audio.addEventListener('loadedmetadata', () => { renderer.audioDuration = Number.isFinite(audio.duration) ? audio.duration : 0; checkSync(); if (state.plan) rebuildSfx(); });
async function pickVoice(e) {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  let blob;
  try { blob = await keepCopy(f); } catch { toast('ये file पढ़ी नहीं जा सकी, दोबारा चुनें'); return; }
  setAudio(blob, f.name);
  await store.set('audio', blob);
  await store.set('audioName', f.name);
  toast('Voiceover जुड़ गया ✓');
  if (state.editing) editor.render();
}
$('audioFile').addEventListener('change', pickVoice);
$('audioFile5').addEventListener('change', pickVoice);
audio.addEventListener('error', () => {
  if (!state.audioBlob) return;
  toast('Voiceover चल नहीं रहा। 🎙️ से दोबारा डालें');
});

function setMusic(blob, name) {
  state.musicBlob = blob;
  if (music.src) URL.revokeObjectURL(music.src);
  music.src = blob ? URL.createObjectURL(blob) : '';
  setFileLabel($('musicFile'), blob ? `🎵 ${name || 'Music'} ✓ (धीमा, पीछे बजेगा)` : '🎵 Background music (optional, voice नहीं)');
}
$('musicFile').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  let blob;
  try { blob = await keepCopy(f); } catch { toast('ये file पढ़ी नहीं जा सकी, दोबारा चुनें'); return; }
  setMusic(blob, f.name);
  await store.set('music', blob);
  await store.set('musicName', f.name);
  toast('Background music जुड़ गया ✓');
});

// ------------------------------------------------------------------ STEP 2: master prompt
$('lang').innerHTML = Object.entries(CAPTION_LANGS).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('');
function refreshPrompt() {
  if (!state.cues.length) { $('promptOut').value = 'पहले Step 1 में timestamps डालें।'; return; }
  $('promptOut').value = buildMasterPrompt({ cues: state.cues, topic: $('topic').value.trim(), lang: $('lang').value });
}
for (const id of ['topic', 'lang']) {
  $(id).addEventListener('input', () => {
    refreshPrompt();
    store.set('settings', { topic: $('topic').value, lang: $('lang').value });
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
  renderer.setPlan(plan);
  renderer.assets.clear();
  for (const url of state.thumbs.values()) URL.revokeObjectURL(url);
  state.thumbs.clear();
  state.status.clear();
  renderCards();
  for (const im of plan.images) {
    const blob = await store.get(`asset:${im.id}`);
    if (blob) await prepareImage(im, blob, false);
  }
  renderCards();
  markDone();
  rebuildSfx();
  editor.clear();
  if (state.editing) editor.render();
}

$('parsePlan').addEventListener('click', async () => {
  const raw = $('planInput').value;
  const box = $('planMsg');
  store.set('planText', raw);
  try {
    const { plan, warnings } = parsePlan(raw, totalDuration());
    await store.set('plan', raw);
    await store.del('planEdit');
    await applyPlan(plan);
    const objs = plan.worlds.reduce((a, w) => a + w.objects.length, 0);
    box.innerHTML = `<div class="msg ok">✓ ${plan.worlds.length} worlds · ${objs} objects · ${plan.captions.length} captions · ${plan.images.length} images${plan.title ? `<br><b>${esc(plan.title)}</b>` : ''}</div>`
      + (warnings.length ? `<div class="msg warn">${warnings.map(esc).join('<br>')}</div>` : '');
    setTimeout(() => go(4), 700);
  } catch (e) {
    box.innerHTML = `<div class="msg err"><b>गड़बड़:</b> ${esc(e.message)}
      <button id="fixPrompt" class="small">📋 सुधार prompt copy करें</button>
      <span class="muted">इसे उसी Claude chat में भेजें, फिर नया जवाब यहाँ paste करें।</span></div>`;
    $('fixPrompt').addEventListener('click', () => copy(buildFixPrompt(raw, e.message)));
  }
});

// ------------------------------------------------------------------ STEP 4: images + automatic cut-outs
const KIND_LABEL = { B: 'Backdrop · 9:16', S: 'Scene · 9:16', O: 'Object · 1:1 · सफ़ेद background' };

function renderCards() {
  const plan = state.plan;
  if (!plan) { $('cards').innerHTML = '<p class="muted">पहले Step 3 में Scene Plan paste करें।</p>'; $('imgCount').textContent = '0/0'; return; }
  $('cards').innerHTML = plan.images.map((im) => {
    const st = state.status.get(im.id);
    const thumb = state.thumbs.get(im.id);
    let media;
    if (st === 'busy') media = '<span>✂️ तैयार हो रहा है…</span>';
    else if (thumb) media = `<img src="${thumb}" alt="" class="${im.kind === 'O' ? 'cut' : ''}">`;
    else media = `<span>${st && st !== 'ok' ? `⚠️ ${esc(st)}` : 'Image नहीं है'}</span>`;
    return `
    <article class="card" data-id="${esc(im.id)}">
      <div class="media ${im.kind === 'O' ? 'navy' : 'portrait'}">
        <span class="badge">${esc(im.id)}</span>
        ${media}
        <div class="tags"><span>${KIND_LABEL[im.kind]}</span>${im.kind === 'O' && st === 'ok' ? (state.cutMode.get(im.id) === 'alpha' ? '<span>✓ आपका cut</span>' : im.key === 'none' ? '<span>बिना cut</span>' : '<span>✂️ cut-out</span>') : ''}</div>
      </div>
      <div class="body">
        <div class="prompt">${esc(im.prompt || '(prompt नहीं है)')}</div>
        ${im.kind === 'O' ? cutControls(im) : ''}
        <div class="btns two">
          <button data-act="copy">📋 Prompt copy</button>
          <label class="button attach filebtn">${thumb ? '↻ बदलें' : '＋ Attach'}<input type="file" accept="image/*" data-attach="${esc(im.id)}"></label>
        </div>
      </div>
    </article>`;
  }).join('');
  const have = plan.images.filter((im) => haveImage(im.id)).length;
  $('imgCount').textContent = `${have}/${plan.images.length} images`;
  $('imgCount').classList.toggle('full', have === plan.images.length);
}

const CUT_MODES = [
  ['white', '✂️ Auto: सफ़ेद background हटाओ'],
  ['white_soft', '✂️ नरम: हल्के रंग की चीज़ें (दूध, कागज़)'],
  ['none', '🖼️ बिना cut: पूरी image वैसी ही'],
];
function cutControls(im) {
  if (state.cutMode.get(im.id) === 'alpha') {
    return '<p class="cut-note ok">✓ आपकी कटी हुई (transparent) image है, वैसी ही लगी है।</p>';
  }
  return `<label class="cut-mode"><span>Cut ठीक नहीं लगा? तरीका बदलें:</span>
      <select data-cut="${esc(im.id)}">${CUT_MODES.map(([k, t]) => `<option value="${k}"${k === im.key ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
    <details class="cut-help"><summary>या phone से ख़ुद काटकर डालें (मुफ़्त)</summary>
      <ol>
        <li><b>Android (Samsung/Pixel/अधिकतर नए phone):</b> Gallery या Google Photos में image खोलें, object पर देर तक दबाएँ, फिर "Copy" या "Save as image" चुनें।</li>
        <li><b>iPhone:</b> Photos में object पर देर तक दबाएँ, फिर "Share" से "Save Image" चुनें।</li>
        <li>वो कटी हुई PNG यहाँ <b>"↻ बदलें"</b> से डालें। App उसे पहचानकर बिना दोबारा काटे लगा देगा।</li>
      </ol></details>`;
}

async function prepareImage(im, blob, save) {
  state.status.set(im.id, 'busy');
  if (save) renderCards();
  try {
    let asset;
    if (im.kind === 'O') {
      // an image that is already cut out (transparent PNG) is used as it is
      let r = await cutoutAlpha(blob).catch(() => null);
      if (r) state.cutMode.set(im.id, 'alpha');
      else state.cutMode.delete(im.id);
      if (r) { /* done */ } else if (im.key === 'none') r = await cutoutNone(blob);
      else {
        const soft = { tol: 22, holes: false };
        try {
          r = await cutoutWhite(blob, im.key === 'white_soft' ? soft : { tol: 60, holes: true });
        } catch { r = null; }
        // pale objects (milk, paper, glass) vanish at tol 60: retry with the gentle key
        if ((!r || r.cover < 0.08) && im.key !== 'white_soft') {
          try { const r2 = await cutoutWhite(blob, soft); if (!r || r2.cover > r.cover) r = r2; } catch { /* keep r */ }
        }
        if (!r) throw new Error('object नहीं मिला (पूरी image सफ़ेद है?)');
      }
      asset = { canvas: r.canvas, pad: r.canvas.pad, inner: r.canvas.inner };
      if (r.cover < 0.08 && !state.cutMode.has(im.id)) toast(`${im.id}: cut-out बहुत पतला लग रहा है, image check करें`);
    } else {
      asset = await prepBackdrop(blob);
    }
    renderer.assets.set(im.id, asset);
    const url = await new Promise((res) => asset.canvas.toBlob((b) => res(b ? URL.createObjectURL(b) : ''), 'image/png'));
    if (state.thumbs.has(im.id)) URL.revokeObjectURL(state.thumbs.get(im.id));
    if (url) state.thumbs.set(im.id, url);
    state.status.set(im.id, 'ok');
    if (save) await store.set(`asset:${im.id}`, await keepCopy(blob));
  } catch (e) {
    state.status.set(im.id, `नहीं खुली: ${e.message}`);
  }
}

$('cards').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const id = btn.closest('.card').dataset.id;
  const im = state.plan.images.find((x) => x.id === id);
  if (btn.dataset.act === 'copy') copy(im.prompt, `${id} prompt copy ✓`);
});
$('cards').addEventListener('change', async (e) => {
  const cut = e.target.closest('select[data-cut]');
  if (cut) {
    const id = cut.dataset.cut;
    const im0 = state.plan.images.find((x) => x.id === id);
    if (!im0) return;
    im0.key = cut.value;
    commitEdit();                                   // saves the choice with the plan
    const im = state.plan.images.find((x) => x.id === id);
    const blob = await store.get(`asset:${id}`);
    if (blob) { await prepareImage(im, blob, false); drawNow(); }
    renderCards();
    toast(blob ? `${id}: नया cut लग गया` : `${id}: तरीका save हुआ, image डालने पर लगेगा`);
    return;
  }
  const input = e.target.closest('input[data-attach]');
  if (!input) return;
  const f = input.files[0];
  const im = state.plan.images.find((x) => x.id === input.dataset.attach);
  input.value = '';
  if (!f || !im) return;
  await prepareImage(im, f, true);
  renderCards();
  markDone();
  toast(haveImage(im.id) ? `${im.id} लग गई ✓` : `${im.id}: ${state.status.get(im.id)}`);
});

/** Match files to image ids by name: exact id, or its code ("O02") at a word boundary. */
function matchImage(name) {
  const base = name.toLowerCase().replace(/\.[a-z0-9]+$/, '');
  const ims = state.plan.images;
  const exact = ims.find((im) => base === im.id.toLowerCase() || base.startsWith(`${im.id.toLowerCase()}`));
  if (exact) return exact;
  return ims.find((im) => {
    const code = im.id.split(/[-_ ]/)[0].toLowerCase();
    return new RegExp(`(^|[^a-z0-9])${code}([^0-9]|$)`).test(base);
  });
}
$('bulkImgs').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!state.plan || !files.length) return;
  const used = new Set();
  const pairs = [];
  const rest = [];
  for (const f of files) {
    const im = matchImage(f.name);
    if (im && !used.has(im.id)) { used.add(im.id); pairs.push([f, im, true]); } else rest.push(f);
  }
  // files whose name doesn't say where they go: fill the empty slots in list order
  const empty = state.plan.images.filter((im) => !used.has(im.id) && !haveImage(im.id));
  rest.forEach((f, i) => { if (empty[i]) { used.add(empty[i].id); pairs.push([f, empty[i], false]); } });
  const extra = rest.length - Math.min(rest.length, empty.length);
  const box = $('bulkMsg');
  box.hidden = false;
  box.className = 'msg warn';
  box.textContent = `${pairs.length} images तैयार हो रही हैं…`;
  const lines = [];
  for (const [f, im, byName] of pairs) {
    await prepareImage(im, f, true);
    renderCards();
    lines.push(`${haveImage(im.id) ? '✓' : '⚠️'} ${f.name} → ${im.id}${byName ? '' : ' (क्रम से)'}`);
  }
  markDone();
  const byOrder = pairs.some((p) => !p[2]);
  box.className = 'msg ok';
  box.innerHTML = `<b>${pairs.length} images लगीं।</b>${byOrder ? ' जिन files के नाम में id नहीं था, वे खाली जगहों में क्रम से लगाई गईं। कोई गलत जगह लगी हो तो उस card पर "बदलें" दबाएँ।' : ''}`
    + `${extra > 0 ? ` ${extra} files ज़्यादा थीं, वे नहीं लगीं।` : ''}<br><span class="muted">${lines.map(esc).join('<br>')}</span>`;
});
$('copyAllPrompts').addEventListener('click', () => {
  if (state.plan) copy(imagePromptList(state.plan), 'सभी prompts copy ✓');
});

// ------------------------------------------------------------------ STEP 5: preview
function sizeRenderer() {
  const q = Number($('quality').value);
  const [W, H] = [q, Math.round((q * 16) / 9)];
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
  for (const el of [audio, music, sfxEl]) {
    if (!el.src) continue;
    if (p) { el.currentTime = el === music && el.duration ? state.t % el.duration : state.t; el.play().catch(() => {}); } else el.pause();
  }
}
function seekTo(t) {
  state.t = Math.max(0, Math.min(renderer.duration(), t));
  if (state.playing) for (const el of [audio, sfxEl]) if (el.src) el.currentTime = state.t;
  drawNow();
}
$('play').addEventListener('click', () => {
  if (state.exporting) { toast('Export चल रहा है, पूरा होने दें। Preview बाद में देखें'); return; }
  if (!state.plan) { toast('पहले Scene Plan डालें'); return; }
  if (state.t >= renderer.duration() - 0.05) state.t = 0;
  setPlaying(!state.playing);
});
$('seek').addEventListener('input', (e) => {
  seekTo((Number(e.target.value) / 1000) * renderer.duration());
  if (state.editing) editor.follow(state.t);
});
$('quality').addEventListener('change', () => { sizeRenderer(); drawNow(); });

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (state.playing && !state.exporting) {
    const d = renderer.duration();
    // the picture follows its own clock; the voice only corrects it while it is really playing
    state.t += dt;
    if (state.audioBlob && !audio.paused && audio.readyState >= 3 && audio.currentTime > 0.05) {
      if (Math.abs(audio.currentTime - state.t) > 0.15) state.t = audio.currentTime;
    } else if (state.audioBlob && !audio.paused && audio.readyState >= 2 && Math.abs(audio.currentTime - state.t) > 0.3) {
      try { audio.currentTime = state.t; } catch { /* not seekable yet */ }
    }
    if (state.t >= d) { state.t = d; setPlaying(false); }
    drawNow();
    if (state.editing) editor.follow(state.t);
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// ------------------------------------------------------------------ SFX track (code-made sounds)
let sfxJob = null;
let sfxTimer = 0;
function rebuildSfx() {
  clearTimeout(sfxTimer);
  sfxTimer = setTimeout(() => { sfxJob = buildSfx(); }, 250);
}
async function buildSfx() {
  const plan = state.plan;
  let blob = null;
  try { blob = plan ? await renderSfxTrack(plan.sfx, renderer.duration(), state.sfxVol) : null; } catch (e) { console.warn('sfx', e); }
  state.sfxBlob = blob;
  if (sfxEl.src) URL.revokeObjectURL(sfxEl.src);
  if (blob) sfxEl.src = URL.createObjectURL(blob); else sfxEl.removeAttribute('src');
  if (state.playing && blob) { sfxEl.currentTime = state.t; sfxEl.play().catch(() => {}); }
  return blob;
}
async function sfxReady() {
  clearTimeout(sfxTimer);
  sfxJob = buildSfx();
  return sfxJob;
}

// ------------------------------------------------------------------ Layers / edit panel
function commitEdit() {
  const { plan } = parsePlan(serializePlan(state.plan), totalDuration());
  state.plan = plan;
  renderer.setPlan(plan);
  store.set('planEdit', serializePlan(plan));
  rebuildSfx();
  drawNow();
}
const editor = createEditor({ timeline: $('timeline'), props: $('props'), canvas: renderer.canvas, tools: $('tlTools') }, {
  plan: () => state.plan,
  commit: commitEdit,
  time: () => state.t,
  seek: (t) => { seekTo(t); },
  pause: () => { if (state.playing) setPlaying(false); },
  live: () => { renderer.setPlan(state.plan); drawNow(); },
  duration: () => renderer.duration(),
  thumb: (id) => state.thumbs.get(id) || '',
  audioBlob: () => state.audioBlob,
  toast,
  reset: async () => {
    const raw = await store.get('plan');
    await store.del('planEdit');
    if (typeof raw !== 'string') return;
    state.plan = parsePlan(raw, totalDuration()).plan;
    renderer.setPlan(state.plan);
      rebuildSfx();
    drawNow();
    if (state.editing) editor.render();
    toast('Claude वाला plan वापस आ गया');
  },
  resetSfx: () => { state.plan.sfx = autoSfx(state.plan); commitEdit(); toast('SFX दोबारा लग गए'); },
  sfxVol: () => state.sfxVol,
  setSfxVol: (v) => { state.sfxVol = v; store.set('sfxVol', v); rebuildSfx(); },
});
function setEditing(on) {
  state.editing = on;
  document.body.classList.toggle('editing', on);
  $('timeline').hidden = !on;
  $('props').hidden = !on;
  $('tlTools').hidden = !on;
  $('editToggle').textContent = on ? '✓ Done' : '✂️ Edit';
  if (on) { if (!state.plan) { toast('पहले Scene Plan डालें'); setEditing(false); return; } editor.render(); }
  else drawNow();
}
$('editToggle').addEventListener('click', () => {
  if (state.exporting) { toast('Export चल रहा है, पूरा होने दें'); return; }
  setEditing(!state.editing);
});

// ------------------------------------------------------------------ export
let wakeLock = null;
$('exportBtn').addEventListener('click', async () => {
  if (!state.plan) { toast('पहले Scene Plan डालें'); return; }
  const missing = state.plan.images.filter((im) => !haveImage(im.id)).map((im) => im.id);
  if (missing.length && !state.exportOk) {
    state.exportOk = true;
    toast(`${missing.length} images नहीं लगीं (${missing.slice(0, 4).join(', ')}${missing.length > 4 ? '…' : ''})। फिर भी export के लिए दोबारा दबाएँ`);
    return;
  }
  state.exportOk = false;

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
      canvas: renderer.canvas, duration, fps,
      audio: state.audioBlob, music: state.musicBlob, sfx: await sfxReady(),
      onStatus: status, isCancelled: () => state.cancel,
    });
    const secs = Math.round((performance.now() - t0) / 1000);
    showResult(blob, `${renderer.W}×${renderer.H} · ${fps}fps · ${fmtClock(duration)} · ${secs}s में बना`);
  } catch (e) {
    if (e.message !== 'cancelled' && !state.cancel) toast(`Export fail: ${e.message}`);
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
  if ((state.cues.length || state.plan) && !state.demoOk) {
    state.demoOk = true;
    toast('अभी का काम demo से बदल जाएगा। पक्का हो तो दोबारा दबाएँ');
    setTimeout(() => { state.demoOk = false; }, 4000);
    return;
  }
  state.demoOk = false;
  for (const k of await store.keys()) if (String(k).startsWith('asset:')) await store.del(k);
  $('srtInput').value = DEMO_SRT;
  applyTimestamps(DEMO_SRT);
  $('topic').value = 'दूध और मछली से सफ़ेद दाग: सच या झूठ';
  store.set('settings', { topic: $('topic').value, lang: $('lang').value });
  const planText = JSON.stringify(DEMO_PLAN, null, 1);
  $('planInput').value = planText;
  store.set('planText', planText);
  store.set('plan', planText);
  await store.del('planEdit');
  const { plan } = parsePlan(planText, totalDuration());
  await applyPlan(plan);
  toast('Demo भर गया। ▶ दबाकर देखें');
  go(5);
});

// ------------------------------------------------------------------ boot
(async () => {
  const keys = ['srt', 'settings', 'planText', 'plan', 'audio', 'audioName', 'music', 'musicName', 'step', 'planEdit', 'sfxVol', 'style', 'openStep'];
  const [srt, settings, planText, planRaw, audioBlob, audioName, musicBlob, musicName, step, planEdit, sfxVol, style, openStep] = await Promise.all(keys.map((k) => store.get(k)));
  if (settings) {
    $('topic').value = settings.topic || '';
    if (settings.lang && CAPTION_LANGS[settings.lang]) $('lang').value = settings.lang;
  }
  if (srt) { $('srtInput').value = srt; applyTimestamps(srt, false); }
  if (planText) $('planInput').value = planText;
  if (audioBlob) {
    if (await readable(audioBlob)) setAudio(audioBlob, audioName);
    else { store.del('audio'); setTimeout(() => toast('पुराना voiceover phone से हट गया है। 🎙️ से दोबारा डालें'), 800); }
  }
  if (musicBlob) { if (await readable(musicBlob)) setMusic(musicBlob, musicName); else store.del('music'); }
  if (typeof sfxVol === 'number') state.sfxVol = sfxVol;
  const saved = typeof planEdit === 'string' ? planEdit : planRaw;   // the user's edits win over Claude's original
  if (typeof saved === 'string') {
    try { await applyPlan(parsePlan(saved, totalDuration()).plan); } catch { renderCards(); }
  } else renderCards();
  if (document.fonts) {
    Promise.all(['40px "Anton"', '600 40px "Teko"', '40px "Permanent Marker"'].map((f) => document.fonts.load(f)))
      .then(() => drawNow()).catch(() => {});
  }
  state.style = style || DEFAULT_STYLE;
  state.lastStep = step || 1;
  if (openStep) { store.del('openStep'); go(openStep); } else go(0);   // the app opens on Home
})();
