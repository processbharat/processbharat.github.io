// On-device MP4 export with ffmpeg.wasm.
// Frames are rendered in chunks (default 5 s), each chunk is encoded and its JPEGs deleted,
// so memory stays small even for long videos. Chunks are joined at the end and the voiceover is muxed in.

import { FFmpeg } from '../studio/vendor/ffmpeg/index.js';
import { toBlobURL } from '../studio/vendor/util/index.js';

const CORE_VERSION = '0.12.10';
const CORE_BASES = [
  `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${CORE_VERSION}/dist/esm`,
  `https://unpkg.com/@ffmpeg/core@${CORE_VERSION}/dist/esm`,
];

let ffmpeg = null;

export async function getFFmpeg(onStatus) {
  if (ffmpeg) return ffmpeg;
  const ff = new FFmpeg();
  let lastErr;
  for (const base of CORE_BASES) {
    try {
      onStatus?.('Video engine load हो रहा है (पहली बार ~30MB)…', 0);
      const coreURL = await toBlobURL(`${base}/ffmpeg-core.js`, 'text/javascript');
      const wasmURL = await toBlobURL(`${base}/ffmpeg-core.wasm`, 'application/wasm', true, ({ received, total }) => {
        if (total > 0) onStatus?.(`Video engine download: ${(received / 1e6).toFixed(1)} / ${(total / 1e6).toFixed(1)} MB`, received / total * 0.05);
      });
      await ff.load({ coreURL, wasmURL });
      ffmpeg = ff;
      return ff;
    } catch (e) {
      lastErr = e;
      console.warn('ffmpeg core load failed from', base, e);
    }
  }
  throw new Error(`Video engine load नहीं हुआ: ${lastErr?.message || lastErr}`);
}

export function cancelExport() {
  if (ffmpeg) { ffmpeg.terminate(); ffmpeg = null; }
}

async function del(ff, name) { try { await ff.deleteFile(name); } catch { /* ignore */ } }

/**
 * @param {object} o
 * @param {(t:number)=>void} o.drawFrame  draws time t onto o.canvas
 * @param {HTMLCanvasElement} o.canvas
 * @param {number} o.duration seconds
 * @param {number} o.fps
 * @param {Blob|null} o.audio voiceover
 * @param {Blob|null} o.music optional music bed (looped, 20 dB under the voice)
 * @param {Blob|null} o.sfx optional sound-effects track (already timed, full length)
 * @param {(msg:string, frac:number)=>void} o.onStatus
 * @param {()=>boolean} o.isCancelled
 */
export async function exportMP4({ drawFrame, canvas, duration, fps, audio, music = null, sfx = null, onStatus, isCancelled, chunkSeconds = 5 }) {
  const ff = await getFFmpeg(onStatus);
  const total = Math.ceil(duration * fps);
  const perChunk = Math.max(1, Math.round(chunkSeconds * fps));
  const chunks = Math.ceil(total / perChunk);
  const segs = [];
  const jpeg = () => new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('frame capture fail'))), 'image/jpeg', 0.9));
  const check = () => { if (isCancelled()) throw new Error('cancelled'); };

  try {
    for (let c = 0; c < chunks; c++) {
      const from = c * perChunk;
      const to = Math.min(total, from + perChunk);
      for (let f = from; f < to; f++) {
        check();
        drawFrame(f / fps);
        const data = new Uint8Array(await (await jpeg()).arrayBuffer());
        await ff.writeFile(`f${String(f - from).padStart(5, '0')}.jpg`, data);
        if (f % 4 === 0) onStatus(`Frame ${f + 1} / ${total} बन रहा है`, 0.05 + (f / total) * 0.9);
      }
      check();
      const seg = `seg${String(c).padStart(4, '0')}.mp4`;
      const code = await ff.exec([
        '-framerate', String(fps), '-i', 'f%05d.jpg',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p',
        '-r', String(fps), '-video_track_timescale', String(fps * 1000), seg,
      ]);
      for (let f = 0; f < to - from; f++) await del(ff, `f${String(f).padStart(5, '0')}.jpg`);
      if (code !== 0) throw new Error(`encode fail (chunk ${c + 1})`);
      segs.push(seg);
    }

    check();
    onStatus('Video जोड़ा जा रहा है + आवाज़ (-14 LUFS)…', 0.96);
    await ff.writeFile('list.txt', new TextEncoder().encode(segs.map((s) => `file '${s}'`).join('\n')));
    const args = ['-f', 'concat', '-safe', '0', '-i', 'list.txt'];
    const tmpAudio = [];
    // inputs in this order: voice, sfx, music (the first one decides the length for amix)
    const ins = [];
    if (audio) ins.push({ blob: audio, name: 'voice', loop: false, gain: 0 });
    if (sfx) ins.push({ blob: sfx, name: 'sfx', loop: false, gain: 0 });
    if (music) ins.push({ blob: music, name: 'music', loop: true, gain: -20 });
    for (const a of ins) {
      const ext = (a.blob.type.split('/')[1] || 'mp3').replace(/[^a-z0-9]/gi, '').slice(0, 5) || 'mp3';
      const file = `${a.name}.${ext}`;
      await ff.writeFile(file, new Uint8Array(await a.blob.arrayBuffer()));
      tmpAudio.push(file);
      if (a.loop) args.push('-stream_loop', '-1');
      args.push('-i', file);
    }
    // music bed 20 dB under the voice, master to -14 LUFS / -1 dBTP
    // (without a voice, loudnorm would blow tiny SFX up to full loudness, so skip it then)
    const norm = !audio && sfx ? 'anull' : 'loudnorm=I=-14:TP=-1.0:LRA=7';
    if (ins.length > 1) {
      const pre = ins.map((a, i) => `[${i + 1}:a]volume=${a.gain}dB[a${i}]`).join(';');
      const tags = ins.map((_, i) => `[a${i}]`).join('');
      args.push('-filter_complex', `${pre};${tags}amix=inputs=${ins.length}:duration=first:dropout_transition=0:normalize=0,${norm}[a]`, '-map', '0:v', '-map', '[a]');
    } else if (ins.length === 1) {
      args.push('-map', '0:v', '-map', '1:a', '-af', norm);
    }
    if (ins.length) args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '48000');
    args.push('-c:v', 'copy', '-t', duration.toFixed(3), '-movflags', '+faststart', 'out.mp4');
    const code = await ff.exec(args);
    if (code !== 0) throw new Error('final join fail');
    const out = await ff.readFile('out.mp4');
    await del(ff, 'out.mp4');
    for (const f of tmpAudio) await del(ff, f);
    return new Blob([out.buffer], { type: 'video/mp4' });
  } finally {
    if (ffmpeg) {
      for (const s of segs) await del(ffmpeg, s);
      await del(ffmpeg, 'list.txt');
    }
  }
}
