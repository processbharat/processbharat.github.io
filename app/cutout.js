// On-phone cut-outs and image prep (ports of the skill's white_key.py + shadow + grade).

/** Decode a Blob to a canvas, downscaled so phones don't run out of memory. */
async function toCanvas(blob, maxSide) {
  const bmp = await createImageBitmap(blob);
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * s));
  c.height = Math.max(1, Math.round(bmp.height * s));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c;
}

/**
 * White key: remove only the near-white region connected to the image border, so white parts
 * inside the object survive. holes=true also clears enclosed pure-white gaps.
 * Returns a trimmed canvas with a soft baked shadow (offset 16/24, blur 14, 42%).
 */
export async function cutoutWhite(blob, { tol = 60, holes = true, maxSide = 1400 } = {}) {
  const src = await toCanvas(blob, maxSide);
  const { width: w, height: h } = src;
  const ctx = src.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, w, h);
  const px = img.data;
  const N = w * h;
  const d = new Uint8Array(N); // distance from white
  for (let i = 0; i < N; i++) {
    const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
    d[i] = 255 - Math.min(r, g, b);
  }
  // flood fill from every border pixel through near-white pixels
  const bg = new Uint8Array(N);
  const stack = new Int32Array(N);
  let sp = 0;
  const seed = (i) => { if (!bg[i] && d[i] < tol) { bg[i] = 1; stack[sp++] = i; } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  while (sp) {
    const i = stack[--sp];
    const x = i % w, y = (i / w) | 0;
    if (x > 0) seed(i - 1);
    if (x < w - 1) seed(i + 1);
    if (y > 0) seed(i - w);
    if (y < h - 1) seed(i + w);
  }
  if (holes) for (let i = 0; i < N; i++) if (d[i] < 10) bg[i] = 1;

  // soft edge: 3x3 box blur of the mask, fringe pixels faded by how white they are
  const a = new Float32Array(N);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          s += bg[yy * w + xx] ? 0 : 255; c++;
        }
      }
      a[y * w + x] = s / c;
    }
  }
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let i = 0; i < N; i++) {
    let al = a[i];
    if (al > 0 && al < 255) al *= Math.min(1, Math.max(0.35, d[i] / (tol * 1.5)));
    px[i * 4 + 3] = al;
    if (al > 12) {
      const x = i % w, y = (i / w) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  ctx.putImageData(img, 0, 0);
  if (x1 < 0) throw new Error('object नहीं मिला (पूरी image सफ़ेद है?)');
  const pad = 10;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const trimmed = document.createElement('canvas');
  trimmed.width = x1 - x0 + 1; trimmed.height = y1 - y0 + 1;
  trimmed.getContext('2d').drawImage(src, x0, y0, trimmed.width, trimmed.height, 0, 0, trimmed.width, trimmed.height);
  const cover = (() => {
    const data = trimmed.getContext('2d').getImageData(0, 0, trimmed.width, trimmed.height).data;
    let on = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 12) on++;
    return on / (data.length / 4);
  })();
  return { canvas: withShadow(trimmed), cover };
}

/** Keep the image as it is (already transparent PNG, or a photo print) but add the baked shadow. */
/**
 * Already-cut images (transparent PNG / WebP, e.g. from the phone gallery's "cut out subject"):
 * use their own transparency, trim the empty border. Returns null when the image has no real transparency.
 */
export async function cutoutAlpha(blob, maxSide = 1400) {
  const c = await toCanvas(blob, maxSide);
  const { width: w, height: h } = c;
  const d = c.getContext('2d').getImageData(0, 0, w, h).data;
  let clear = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = d[(y * w + x) * 4 + 3];
      if (a < 16) clear++;
      else if (a > 96) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
  }
  if (clear < w * h * 0.02 || x1 < 0) return null;
  const cw = x1 - x0 + 3, ch = y1 - y0 + 3;
  const crop = document.createElement('canvas');
  crop.width = cw; crop.height = ch;
  crop.getContext('2d').drawImage(c, x0 - 1, y0 - 1, cw, ch, 0, 0, cw, ch);
  return { canvas: withShadow(crop), cover: 1 - clear / (w * h) };
}

export async function cutoutNone(blob, maxSide = 1400) {
  return { canvas: withShadow(await toCanvas(blob, maxSide)), cover: 1 };
}

/** Bake the skill's soft shadow into the PNG: offset 16/24 px, blur 14, 42 % (at ~700 px object width). */
function withShadow(c) {
  const k = Math.max(c.width, c.height) / 700;
  const ox = 16 * k, oy = 24 * k, blur = 14 * k;
  const m = Math.ceil(blur * 2 + Math.max(ox, oy));
  const out = document.createElement('canvas');
  out.width = c.width + m * 2;
  out.height = c.height + m * 2;
  const ctx = out.getContext('2d');
  ctx.shadowColor = 'rgba(0,0,0,0.42)';
  ctx.shadowBlur = blur;
  ctx.shadowOffsetX = ox;
  ctx.shadowOffsetY = oy;
  ctx.drawImage(c, m, m);
  out.pad = m; // margin around the object, so placement uses the object's own size
  out.inner = [c.width, c.height];
  return out;
}

/**
 * Backdrops / scenes: downscale, bake the cinematic grade (darker, contrastier, more saturated),
 * and a blurred copy for the back layer (depth of field). Also returns the top-band luma for the scrim.
 */
export async function prepBackdrop(blob, { maxSide = 2400, blurPx = 6 } = {}) {
  const src = await toCanvas(blob, maxSide);
  const graded = document.createElement('canvas');
  graded.width = src.width; graded.height = src.height;
  const g = graded.getContext('2d', { willReadFrequently: true });
  if ('filter' in g) g.filter = 'brightness(0.94) contrast(1.15) saturate(1.15)';
  g.drawImage(src, 0, 0);
  g.filter = 'none';
  const blurred = document.createElement('canvas');
  blurred.width = src.width; blurred.height = src.height;
  const b = blurred.getContext('2d');
  const k = src.width / 1080;
  b.drawImage(graded, 0, 0); // under the blur so the edges stay opaque
  if ('filter' in b) b.filter = `blur(${Math.max(1, blurPx * k).toFixed(1)}px)`;
  b.drawImage(graded, 0, 0);
  b.filter = 'none';
  // top 46 % luma
  const sample = g.getImageData(0, 0, src.width, Math.round(src.height * 0.46)).data;
  let sum = 0, cnt = 0;
  for (let i = 0; i < sample.length; i += 4 * 37) { sum += 0.2126 * sample[i] + 0.7152 * sample[i + 1] + 0.0722 * sample[i + 2]; cnt++; }
  return { canvas: graded, blurred, topLuma: cnt ? sum / cnt : 0 };
}
