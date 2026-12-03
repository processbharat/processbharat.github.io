// Process Bharat Studio
// three.js scene + text layers, rendered frame-by-frame ("HyperFrames" style:
// every frame is a pure function of time) and encoded to MP4 with ffmpeg.wasm,
// fully inside the phone's browser.

import * as THREE from 'three';
import { FFmpeg } from './vendor/ffmpeg/index.js';
import { toBlobURL, fetchFile } from './vendor/util/index.js';

const CORE_VERSION = '0.12.10';
const CORE_BASES = [
  `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${CORE_VERSION}/dist/esm`,
  `https://unpkg.com/@ffmpeg/core@${CORE_VERSION}/dist/esm`,
];
const FONT = '"Noto Sans Devanagari", Arial, sans-serif';
const ORANGE = '#ff6b00';

const $ = (id) => document.getElementById(id);
const out = $('out');
const ctx = out.getContext('2d');

// ---------------------------------------------------------------- state
const state = {
  W: 720, H: 1280, duration: 10, fps: 30,
  t: 0, playing: true, busy: false, cancel: false,
  resultURL: null, resultFile: null,
};

// ---------------------------------------------------------------- helpers
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const easeOut = (x) => 1 - Math.pow(1 - clamp01(x), 3);
const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const mod = (a, n) => ((a % n) + n) % n;

function setStatus(text, frac) {
  $('status').textContent = text;
  if (frac != null) $('bar').style.width = `${(clamp01(frac) * 100).toFixed(1)}%`;
}

// ---------------------------------------------------------------- three.js scene
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#0a0e13');
scene.fog = new THREE.Fog('#0a0e13', 14, 30);

const camera = new THREE.PerspectiveCamera(45, 9 / 16, 0.1, 100);

scene.add(new THREE.HemisphereLight('#bcd4ff', '#1a120a', 0.9));
const key = new THREE.DirectionalLight('#ffe2c4', 2.2);
key.position.set(5, 9, 6);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9 });
scene.add(key);
const machineGlow = new THREE.PointLight(ORANGE, 8, 7, 1.6);
machineGlow.position.set(0, 2.2, 0.8);
scene.add(machineGlow);

// floor
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(60, 60),
  new THREE.MeshStandardMaterial({ color: '#12171d', roughness: 0.95 }),
);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

// conveyor belt with scrolling stripe texture
const BELT_LEN = 14, BELT_Y = 0.9, SPEED = 1.3;
const stripeCanvas = document.createElement('canvas');
stripeCanvas.width = 64; stripeCanvas.height = 8;
{
  const c = stripeCanvas.getContext('2d');
  c.fillStyle = '#23292f'; c.fillRect(0, 0, 64, 8);
  c.fillStyle = '#323a42'; c.fillRect(0, 0, 10, 8);
}
const beltTex = new THREE.CanvasTexture(stripeCanvas);
beltTex.wrapS = THREE.RepeatWrapping;
beltTex.repeat.set(BELT_LEN, 1);
beltTex.colorSpace = THREE.SRGBColorSpace;

const belt = new THREE.Mesh(
  new THREE.BoxGeometry(BELT_LEN, 0.18, 1.6),
  [null, null, new THREE.MeshStandardMaterial({ map: beltTex, roughness: 0.8 }), null, null, null]
    .map((m) => m || new THREE.MeshStandardMaterial({ color: '#1b2026', roughness: 0.7 })),
);
belt.position.y = BELT_Y - 0.09;
belt.castShadow = belt.receiveShadow = true;
scene.add(belt);

const steel = new THREE.MeshStandardMaterial({ color: '#7d8791', metalness: 0.8, roughness: 0.35 });
const rollers = [];
for (let i = 0; i <= 14; i++) {
  const r = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.75, 16), steel);
  r.rotation.x = Math.PI / 2;
  r.position.set(-BELT_LEN / 2 + i, BELT_Y - 0.22, 0);
  scene.add(r);
  rollers.push(r);
}
for (const z of [-0.9, 0.9]) {
  const rail = new THREE.Mesh(new THREE.BoxGeometry(BELT_LEN, 0.25, 0.08), steel);
  rail.position.set(0, BELT_Y - 0.2, z);
  scene.add(rail);
  for (let x = -6; x <= 6; x += 3) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, BELT_Y - 0.3, 0.12), steel);
    leg.position.set(x, (BELT_Y - 0.3) / 2, z);
    leg.castShadow = true;
    scene.add(leg);
  }
}

// machine arch + press head
const machineMat = new THREE.MeshStandardMaterial({ color: '#2a3138', metalness: 0.4, roughness: 0.5 });
const accentMat = new THREE.MeshStandardMaterial({ color: ORANGE, emissive: ORANGE, emissiveIntensity: 0.35 });
for (const z of [-1.1, 1.1]) {
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.9, 3.4, 0.3), machineMat);
  post.position.set(0, 1.7, z);
  post.castShadow = true;
  scene.add(post);
}
const top = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.7, 2.6), machineMat);
top.position.set(0, 3.6, 0);
top.castShadow = true;
scene.add(top);
const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.12, 2.62), accentMat);
stripe.position.set(0, 3.45, 0);
scene.add(stripe);
const press = new THREE.Group();
const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.2, 12), steel);
rod.position.y = 0.6;
const head = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.22, 1.2), accentMat);
press.add(rod, head);
scene.add(press);

// gears on the back wall
function makeGear(radius, teeth, color) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, metalness: 0.7, roughness: 0.35 });
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.25, 40), mat);
  disc.rotation.x = Math.PI / 2;
  g.add(disc);
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2;
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.28, radius * 0.32, 0.25), mat);
    tooth.position.set(Math.cos(a) * radius, Math.sin(a) * radius, 0);
    tooth.rotation.z = a - Math.PI / 2;
    g.add(tooth);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.25, radius * 0.25, 0.32, 20), accentMat);
  hub.rotation.x = Math.PI / 2;
  g.add(hub);
  return g;
}
const wall = new THREE.Mesh(
  new THREE.PlaneGeometry(40, 14),
  new THREE.MeshStandardMaterial({ color: '#0f1419', roughness: 1 }),
);
wall.position.set(0, 7, -4);
wall.receiveShadow = true;
scene.add(wall);
const gearA = makeGear(1.4, 14, '#59626b');
gearA.position.set(-2.1, 5.2, -3.8);
const gearB = makeGear(0.9, 9, '#6f7a85');
gearB.position.set(-0.05, 6.15, -3.8);
const gearC = makeGear(1.1, 11, '#4b535b');
gearC.position.set(2.6, 4.7, -3.8);
scene.add(gearA, gearB, gearC);

// products: raw dough balls before the machine, finished loaves after
const rawMat = new THREE.MeshStandardMaterial({ color: '#e8d6b5', roughness: 0.9 });
const doneMat = new THREE.MeshStandardMaterial({ color: '#c8742c', roughness: 0.6 });
const rawGeo = new THREE.SphereGeometry(0.38, 24, 16);
const doneGeo = new THREE.BoxGeometry(0.95, 0.55, 0.65);
const N_ITEMS = 7, GAP = BELT_LEN / N_ITEMS;
const items = [];
for (let i = 0; i < N_ITEMS; i++) {
  const raw = new THREE.Mesh(rawGeo, rawMat);
  const done = new THREE.Mesh(doneGeo, doneMat);
  raw.castShadow = done.castShadow = true;
  scene.add(raw, done);
  items.push({ raw, done });
}

// sparks at the machine
const N_SPARKS = 80;
const sparkGeo = new THREE.BufferGeometry();
sparkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N_SPARKS * 3), 3));
const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({
  color: '#ffb36b', size: 0.07, transparent: true, opacity: 0.9, depthWrite: false,
}));
scene.add(sparks);

/** Place everything for time t (seconds). Pure function of t → deterministic frames. */
function updateScene(t) {
  const travel = t * SPEED;
  beltTex.offset.x = -travel; // one stripe per world unit
  for (const r of rollers) r.rotation.y = -travel / 0.1;

  for (let i = 0; i < N_ITEMS; i++) {
    const x = -BELT_LEN / 2 + 0.5 + mod(travel + i * GAP, BELT_LEN - 1);
    const { raw, done } = items[i];
    const finished = x > 0.1;
    raw.visible = !finished;
    done.visible = finished;
    raw.position.set(x, BELT_Y + 0.38, 0);
    raw.rotation.z = -travel / 0.38;
    done.position.set(x, BELT_Y + 0.28, 0);
  }

  const stroke = Math.abs(Math.sin(t * Math.PI * SPEED / GAP));
  press.position.set(0, 1.85 + stroke * 0.95, 0);
  machineGlow.intensity = 4 + (1 - stroke) * 10;

  gearA.rotation.z = t * 0.8;
  gearB.rotation.z = -t * 0.8 * (1.4 / 0.9);
  gearC.rotation.z = -t * 0.8 * (1.4 / 1.1);

  const p = sparkGeo.attributes.position.array;
  for (let i = 0; i < N_SPARKS; i++) {
    const life = mod(t * 1.6 + hash(i), 1);
    const a = hash(i + 7) * Math.PI * 2;
    const v = 0.8 + hash(i + 13) * 1.6;
    p[i * 3] = 0.45 + Math.cos(a) * 0.3 + life * v * 0.9;
    p[i * 3 + 1] = BELT_Y + 0.9 + life * v * 1.2 - life * life * 2.5;
    p[i * 3 + 2] = Math.sin(a) * 0.6 * life * v;
  }
  sparkGeo.attributes.position.needsUpdate = true;

  // slow cinematic camera move, framed for the chosen aspect ratio
  const portrait = state.H > state.W;
  const square = state.H === state.W;
  const base = portrait ? 0.62 : square ? 0.45 : 0.28;
  const ang = base + Math.sin(t * 0.35) * 0.18;
  const R = portrait ? 15 : square ? 13 : 11;
  camera.position.set(Math.sin(ang) * R, portrait ? 6.5 : 5, Math.cos(ang) * R);
  camera.lookAt(0, portrait ? 2.6 : 1.8, 0);
}

// ---------------------------------------------------------------- text layers (2D)
function wrapLines(text, maxW) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

function getSteps() {
  const s = $('steps').value.split('\n').map((x) => x.trim()).filter(Boolean);
  return s.length ? s : [' '];
}

function drawOverlay(t) {
  const { W, H, duration } = state;
  const u = Math.min(W, H) / 720;
  const portrait = H > W;
  const pad = 40 * u;

  // legibility gradients
  let g = ctx.createLinearGradient(0, 0, 0, H * 0.35);
  g.addColorStop(0, 'rgba(8,11,15,0.85)'); g.addColorStop(1, 'rgba(8,11,15,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H * 0.35);
  g = ctx.createLinearGradient(0, H * 0.6, 0, H);
  g.addColorStop(0, 'rgba(8,11,15,0)'); g.addColorStop(1, 'rgba(8,11,15,0.9)');
  ctx.fillStyle = g; ctx.fillRect(0, H * 0.6, W, H * 0.4);

  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  // brand
  const brandY = (portrait ? 70 : 52) * u;
  ctx.font = `800 ${22 * u}px ${FONT}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText('PROCESS', pad, brandY);
  ctx.fillStyle = ORANGE;
  ctx.fillText(' BHARAT', pad + ctx.measureText('PROCESS').width, brandY);

  // title
  const a = easeOut(t / 0.8);
  ctx.save();
  ctx.globalAlpha = a;
  const titleSize = (portrait ? 58 : 50) * u;
  ctx.font = `800 ${titleSize}px ${FONT}`;
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 12 * u;
  const lines = wrapLines($('title').value, W - pad * 2).slice(0, 3);
  lines.forEach((l, i) => ctx.fillText(l, pad, brandY + (20 * u) + titleSize * (1.25 * i + 1) + (1 - a) * 30 * u));
  ctx.restore();

  // step caption
  const steps = getSteps();
  const per = duration / steps.length;
  const idx = Math.min(steps.length - 1, Math.floor(t / per));
  const local = t - idx * per;
  let ca = easeOut(local / 0.35);
  if (idx < steps.length - 1) ca *= clamp01((per - local) / 0.25);

  const capSize = (portrait ? 40 : 34) * u;
  ctx.font = `700 ${capSize}px ${FONT}`;
  const capLines = wrapLines(steps[idx], W - pad * 2 - 40 * u).slice(0, 3);
  const boxH = 54 * u + capLines.length * capSize * 1.3;
  const bottom = H - (portrait ? 150 : 50) * u;
  const boxY = bottom - boxH + (1 - ca) * 20 * u;

  ctx.save();
  ctx.globalAlpha = ca;
  ctx.fillStyle = 'rgba(17,22,28,0.88)';
  roundRect(pad, boxY, W - pad * 2, boxH, 16 * u); ctx.fill();
  ctx.fillStyle = ORANGE;
  roundRect(pad, boxY, 8 * u, boxH, 4 * u); ctx.fill();
  ctx.font = `800 ${20 * u}px ${FONT}`;
  ctx.fillText(`STEP ${idx + 1}/${steps.length}`, pad + 28 * u, boxY + 36 * u);
  ctx.font = `700 ${capSize}px ${FONT}`;
  ctx.fillStyle = '#ffffff';
  capLines.forEach((l, i) => ctx.fillText(l, pad + 28 * u, boxY + 40 * u + capSize * (1.3 * i + 1.05)));
  ctx.restore();

  // timeline bar
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  ctx.fillRect(0, H - 6 * u, W, 6 * u);
  ctx.fillStyle = ORANGE;
  ctx.fillRect(0, H - 6 * u, W * clamp01(t / duration), 6 * u);
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Render the full composition (3D + text) for time t onto the output canvas. */
function renderFrame(t) {
  updateScene(t);
  renderer.render(scene, camera);
  ctx.drawImage(renderer.domElement, 0, 0, state.W, state.H);
  drawOverlay(t);
}

// ---------------------------------------------------------------- settings / preview loop
function applySettings() {
  const [w, h] = $('format').value.split('x').map(Number);
  state.W = w; state.H = h;
  state.duration = Number($('duration').value);
  state.fps = Number($('fps').value);
  out.width = w; out.height = h;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  state.t = Math.min(state.t, state.duration);
  if (!state.playing) renderFrame(state.t);
}
for (const id of ['format', 'duration', 'fps']) $(id).addEventListener('change', applySettings);
for (const id of ['title', 'steps']) $(id).addEventListener('input', () => { if (!state.playing) renderFrame(state.t); });

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!state.busy) {
    if (state.playing) state.t = mod(state.t + dt, state.duration);
    if (state.playing) renderFrame(state.t);
    $('seek').value = String(Math.round((state.t / state.duration) * 1000));
    $('clock').textContent = `${state.t.toFixed(1)}s`;
  }
  requestAnimationFrame(loop);
}

function setPlaying(p) {
  state.playing = p;
  $('playBtn').textContent = p ? '❚❚' : '▶';
}
$('playBtn').addEventListener('click', () => setPlaying(!state.playing));
$('seek').addEventListener('input', (e) => {
  setPlaying(false);
  state.t = (Number(e.target.value) / 1000) * state.duration;
  renderFrame(state.t);
});

// ---------------------------------------------------------------- ffmpeg.wasm
let ffmpeg = null;
async function getFFmpeg() {
  if (ffmpeg) return ffmpeg;
  const ff = new FFmpeg();
  let lastErr;
  for (const base of CORE_BASES) {
    try {
      setStatus('ffmpeg load ho raha hai (pehli baar ~30MB)…', 0);
      const coreURL = await toBlobURL(`${base}/ffmpeg-core.js`, 'text/javascript');
      const wasmURL = await toBlobURL(`${base}/ffmpeg-core.wasm`, 'application/wasm', true, ({ received, total }) => {
        if (total > 0) setStatus(`ffmpeg download: ${(received / 1e6).toFixed(1)} / ${(total / 1e6).toFixed(1)} MB`, received / total);
      });
      await ff.load({ coreURL, wasmURL });
      ffmpeg = ff;
      return ff;
    } catch (e) {
      lastErr = e;
      console.warn('ffmpeg core load failed from', base, e);
    }
  }
  throw new Error(`ffmpeg load nahi hua: ${lastErr?.message || lastErr}`);
}

async function safeDelete(ff, name) { try { await ff.deleteFile(name); } catch { /* ignore */ } }

function musicArgs(name, duration) {
  if (!name) return { inputs: [], outputs: ['-an'] };
  return {
    inputs: ['-stream_loop', '-1', '-i', name],
    outputs: ['-map', '0:v', '-map', '1:a', '-c:a', 'aac', '-b:a', '128k',
      '-af', `afade=t=out:st=${Math.max(0, duration - 1)}:d=1`],
  };
}

async function writeMusic(ff) {
  const file = $('music').files[0];
  if (!file) return null;
  const ext = (file.name.split('.').pop() || 'mp3').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp3';
  const name = `music.${ext}`;
  await ff.writeFile(name, await fetchFile(file));
  return name;
}

// ---------------------------------------------------------------- busy UI
let wakeLock = null;
async function beginBusy() {
  state.busy = true;
  state.cancel = false;
  setPlaying(false);
  for (const id of ['renderBtn', 'quickBtn', 'format', 'duration', 'fps']) $(id).disabled = true;
  $('progressWrap').hidden = false;
  $('result').hidden = true;
  setStatus('Taiyari…', 0);
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { wakeLock = null; }
}
function endBusy() {
  state.busy = false;
  for (const id of ['renderBtn', 'quickBtn', 'format', 'duration', 'fps']) $(id).disabled = false;
  $('progressWrap').hidden = true;
  wakeLock?.release?.().catch(() => {});
  wakeLock = null;
}
$('cancelBtn').addEventListener('click', () => {
  state.cancel = true;
  if (ffmpeg) { ffmpeg.terminate(); ffmpeg = null; }
});

function showResult(blob, name, info) {
  if (state.resultURL) URL.revokeObjectURL(state.resultURL);
  state.resultURL = URL.createObjectURL(blob);
  state.resultFile = new File([blob], name, { type: blob.type });
  $('resultVideo').src = state.resultURL;
  $('downloadBtn').href = state.resultURL;
  $('downloadBtn').download = name;
  $('resultInfo').textContent = `${name} · ${(blob.size / 1e6).toFixed(2)} MB · ${info}`;
  $('shareBtn').hidden = !(navigator.canShare && navigator.canShare({ files: [state.resultFile] }));
  $('result').hidden = false;
  $('result').scrollIntoView({ behavior: 'smooth', block: 'center' });
}
$('shareBtn').addEventListener('click', async () => {
  try { await navigator.share({ files: [state.resultFile], title: $('title').value }); } catch { /* user closed */ }
});

function fileBase() {
  const slug = $('title').value.trim().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40);
  return `process-bharat-${slug || 'video'}`;
}

const canvasJPEG = () => new Promise((res, rej) =>
  out.toBlob((b) => (b ? res(b) : rej(new Error('frame capture fail'))), 'image/jpeg', 0.92));

// ---------------------------------------------------------------- HyperFrame render (deterministic)
async function hyperRender() {
  await beginBusy();
  const { fps, duration, W, H } = state;
  const total = Math.round(fps * duration);
  const t0 = performance.now();
  let ff;
  try {
    ff = await getFFmpeg();
    for (let i = 0; i < total; i++) {
      if (state.cancel) throw new Error('cancelled');
      renderFrame(i / fps);
      const jpg = new Uint8Array(await (await canvasJPEG()).arrayBuffer());
      await ff.writeFile(`f${String(i).padStart(5, '0')}.jpg`, jpg);
      if (i % 3 === 0 || i === total - 1) setStatus(`Frames render: ${i + 1} / ${total}`, ((i + 1) / total) * 0.6);
    }

    const music = await writeMusic(ff);
    const m = musicArgs(music, duration);
    const onProgress = ({ progress }) => setStatus(`MP4 encode ho raha hai… ${Math.round(clamp01(progress) * 100)}%`, 0.6 + clamp01(progress) * 0.4);
    ff.on('progress', onProgress);
    setStatus('MP4 encode ho raha hai…', 0.6);
    const code = await ff.exec([
      '-framerate', String(fps), '-i', 'f%05d.jpg', ...m.inputs,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p',
      '-r', String(fps), '-t', String(duration), ...m.outputs,
      '-movflags', '+faststart', 'out.mp4',
    ]);
    ff.off('progress', onProgress);
    if (state.cancel) throw new Error('cancelled');
    if (code !== 0) throw new Error(`ffmpeg exit code ${code}`);

    const data = await ff.readFile('out.mp4');
    const secs = ((performance.now() - t0) / 1000).toFixed(0);
    showResult(new Blob([data.buffer], { type: 'video/mp4' }), `${fileBase()}.mp4`,
      `${W}×${H} · ${fps}fps · ${duration}s · ${secs}s mein bana`);
  } catch (e) {
    if (e.message !== 'cancelled' && !state.cancel) alert(`Render fail: ${e.message}`);
  } finally {
    if (ffmpeg) {
      for (let i = 0; i < total; i++) await safeDelete(ffmpeg, `f${String(i).padStart(5, '0')}.jpg`);
      for (const n of ['out.mp4', 'music.mp3', 'music.m4a', 'music.aac', 'music.wav', 'music.ogg']) await safeDelete(ffmpeg, n);
    }
    endBusy();
    setPlaying(true);
  }
}

// ---------------------------------------------------------------- Quick record (real-time)
function pickMime() {
  const opts = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  return opts.find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || '';
}

async function quickRecord() {
  if (!window.MediaRecorder || !out.captureStream) { alert('Is browser mein MediaRecorder nahi hai. HyperFrame Render use karo.'); return; }
  await beginBusy();
  const { fps, duration, W, H } = state;
  try {
    const mime = pickMime();
    const stream = out.captureStream(fps);
    const rec = new MediaRecorder(stream, { ...(mime && { mimeType: mime }), videoBitsPerSecond: 6_000_000 });
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const stopped = new Promise((r) => { rec.onstop = r; });

    rec.start(250);
    const start = performance.now();
    await new Promise((resolve) => {
      const tick = () => {
        const t = (performance.now() - start) / 1000;
        if (state.cancel || t >= duration) { renderFrame(Math.min(t, duration)); resolve(); return; }
        renderFrame(t);
        setStatus(`Recording… ${t.toFixed(1)} / ${duration}s`, (t / duration) * 0.7);
        requestAnimationFrame(tick);
      };
      tick();
    });
    rec.stop();
    await stopped;
    stream.getTracks().forEach((tr) => tr.stop());
    if (state.cancel) throw new Error('cancelled');

    const type = rec.mimeType || mime || 'video/webm';
    let blob = new Blob(chunks, { type });
    const music = $('music').files[0];

    // Convert WebM → MP4 (and/or add music) with ffmpeg.wasm so it plays everywhere.
    if (!type.includes('mp4') || music) {
      try {
        const ff = await getFFmpeg();
        const inName = type.includes('mp4') ? 'rec.mp4' : 'rec.webm';
        await ff.writeFile(inName, new Uint8Array(await blob.arrayBuffer()));
        const musicName = await writeMusic(ff);
        const m = musicArgs(musicName, duration);
        const onProgress = ({ progress }) => setStatus(`MP4 convert… ${Math.round(clamp01(progress) * 100)}%`, 0.7 + clamp01(progress) * 0.3);
        ff.on('progress', onProgress);
        const code = await ff.exec([
          '-i', inName, ...m.inputs,
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p', '-r', String(fps),
          '-t', String(duration), ...m.outputs, '-movflags', '+faststart', 'out.mp4',
        ]);
        ff.off('progress', onProgress);
        if (code === 0) blob = new Blob([(await ff.readFile('out.mp4')).buffer], { type: 'video/mp4' });
        for (const n of [inName, 'out.mp4', musicName].filter(Boolean)) await safeDelete(ff, n);
      } catch (e) {
        if (state.cancel) throw new Error('cancelled');
        console.warn('MP4 convert skipped', e);
      }
    }
    const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
    showResult(blob, `${fileBase()}.${ext}`, `${W}×${H} · real-time · ${duration}s`);
  } catch (e) {
    if (e.message !== 'cancelled') alert(`Recording fail: ${e.message}`);
  } finally {
    endBusy();
    setPlaying(true);
  }
}

$('renderBtn').addEventListener('click', hyperRender);
$('quickBtn').addEventListener('click', quickRecord);

// ---------------------------------------------------------------- boot
applySettings();
setPlaying(true);
document.fonts?.load(`800 40px ${FONT}`).catch(() => {});
requestAnimationFrame(loop);

// test hook
window.__studio = { state, renderFrame, hyperRender, quickRecord };
