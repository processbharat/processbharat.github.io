# Process Bharat Studio — mobile pe three.js + FFmpeg + HyperFrames

Live: **https://processbharat.github.io/studio/**

## 1. Sabse aasaan: browser mein (Android + iPhone)

Phone ke Chrome/Safari mein `/studio/` kholo, kuch install nahi karna.

1. Title aur steps likho (ek line = ek step).
2. Format chuno: Shorts 9:16, YouTube 16:9 ya Square.
3. **🎬 HyperFrame Render → MP4** dabao.
   - Har frame time ke hisaab se alag render hota hai (HyperFrames wala deterministic tareeka).
   - Frames browser ke andar **ffmpeg.wasm** se H.264 MP4 mein jod diye jaate hain.
   - Pehli baar ~30MB ffmpeg download hota hai, uske baad wo cache ho jata hai.
4. **Download** ya **Share** karke seedha YouTube/WhatsApp pe bhejo.

**⚡ Quick Record** real-time recording karta hai, isliye fast hai. Slow phone pe frames drop ho sakte hain.

Tips: render ke time screen on rakho aur tab mat badlo. Purane phone pe "9:16 Light" aur 24 FPS lo.

## 2. Android power-user: Termux

[Termux](https://f-droid.org/packages/com.termux/) F-Droid se install karo, phir:

```bash
curl -fsSL https://processbharat.github.io/studio/termux-setup.sh -o setup.sh
bash setup.sh          # ffmpeg + node + studio offline
bash setup.sh --full   # + Debian + Chromium (HyperFrames CLI ke liye, ~1.5GB, 6GB+ RAM phone)
```

- `~/studio.sh` se studio offline chalta hai: `http://localhost:8080/studio/`
- `~/hyperframes.sh` ek Debian shell kholta hai jisme headless Chromium + ffmpeg ready hain. HyperFrames ke official docs ke commands wahan chalao.

## 3. iPhone

Option 1 (browser) hi use karo. iOS pe Termux/Chromium nahi chalta.

## Files

| File | Kaam |
|---|---|
| `index.html`, `studio.css` | UI |
| `studio.js` | three.js factory scene, text layers, frame renderer, ffmpeg.wasm encode |
| `vendor/three/` | three.js r170 |
| `vendor/ffmpeg/`, `vendor/util/` | ffmpeg.wasm 0.12 wrapper (same-origin, taaki worker GitHub Pages pe chale). Core (~30MB) CDN se aata hai. |
| `termux-setup.sh` | Android Termux setup |

Apna scene banana hai? `studio.js` mein `updateScene(t)` badlo. Bas dhyan rahe ki wo sirf `t` pe depend kare (random/`Date.now()` nahi), tabhi har render same aayega.
