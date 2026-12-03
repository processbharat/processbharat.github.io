#!/data/data/com.termux/files/usr/bin/bash
# Process Bharat Studio — Android (Termux) setup
# Installs: ffmpeg, Node.js, git  (+ optional Debian with Chromium for HyperFrames CLI)
#
# Usage (Termux app, F-Droid version):
#   curl -fsSL https://processbharat.github.io/studio/termux-setup.sh -o setup.sh
#   bash setup.sh            # basic: ffmpeg + node + studio local server
#   bash setup.sh --full     # also: Debian + Chromium for the HyperFrames CLI (~1.5GB)
set -e

echo "==> Termux packages update"
pkg update -y && pkg upgrade -y
pkg install -y ffmpeg nodejs-lts git python
termux-setup-storage || true   # allow saving videos to /sdcard

echo "==> ffmpeg check"
ffmpeg -hide_banner -version | head -1

echo "==> Studio (three.js + ffmpeg.wasm) local copy"
if [ ! -d "$HOME/processbharat" ]; then
  git clone --depth 1 https://github.com/processbharat/processbharat.github.io "$HOME/processbharat"
fi
cat > "$HOME/studio.sh" <<'EOS'
#!/data/data/com.termux/files/usr/bin/bash
cd "$HOME/processbharat" && git pull -q || true
echo "Chrome mein kholo: http://localhost:8080/studio/"
python -m http.server 8080
EOS
chmod +x "$HOME/studio.sh"

if [ "$1" = "--full" ]; then
  echo "==> Debian (proot) + Chromium + Node for HyperFrames CLI"
  pkg install -y proot-distro
  proot-distro install debian || true
  proot-distro login debian -- bash -c '
    apt-get update &&
    apt-get install -y chromium ffmpeg nodejs npm git ca-certificates &&
    node -v && ffmpeg -hide_banner -version | head -1 && chromium --version'
  cat > "$HOME/hyperframes.sh" <<'EOS'
#!/data/data/com.termux/files/usr/bin/bash
# Opens a Debian shell where headless Chromium + ffmpeg are available.
proot-distro login debian --bind /sdcard:/sdcard -- bash -c '
  export PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
  export CHROME_PATH=/usr/bin/chromium
  echo "HyperFrames ke docs ke hisaab se project banao/render karo (npx hyperframes ...)."
  echo "Videos /sdcard/ mein save karo taaki Gallery mein dikhe."
  exec bash'
EOS
  chmod +x "$HOME/hyperframes.sh"
fi

echo
echo "Done!"
echo "  Studio chalane ke liye:      ~/studio.sh"
[ "$1" = "--full" ] && echo "  HyperFrames shell ke liye:   ~/hyperframes.sh"
echo "  Kisi video ko MP4 banane ke liye:"
echo "    ffmpeg -i input.webm -c:v libx264 -pix_fmt yuv420p /sdcard/Download/out.mp4"
