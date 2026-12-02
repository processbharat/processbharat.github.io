// Demo: a short myth-buster in the diorama style, so the flow can be tried without Claude.
// No images are attached in the demo; the app shows labelled placeholders where they go.

export const DEMO_SRT = `1
00:00:00,000 --> 00:00:03,200
क्या दूध के साथ मछली खाने से सफ़ेद दाग होते हैं?

2
00:00:03,200 --> 00:00:07,600
भारत में ये बात लगभग हर घर में कही जाती है

3
00:00:07,600 --> 00:00:11,400
लेकिन असल में ये vitiligo नाम की बीमारी है

4
00:00:11,400 --> 00:00:15,800
हमारी त्वचा के अंदर melanocytes नाम की cells रंग बनाती हैं

5
00:00:15,800 --> 00:00:20,000
दुनिया में लगभग 100 में से 1 इंसान को ये होता है

6
00:00:20,000 --> 00:00:24,000
और इसका दूध या मछली से कोई लेना देना नहीं है
`;

export const DEMO_PLAN = {
  title: 'Doodh aur machhli se safed daag?',
  images: [
    { id: 'B01-teal', kind: 'B', prompt: 'Photorealistic top-down view of an empty teal-green woven cotton tablecloth filling the entire frame, color around #167A78, fine fabric texture, soft warm studio light from the top left, gentle darker vignette at the edges, absolutely no objects, no text, vertical 9:16, high detail.' },
    { id: 'O01-thali', kind: 'O', key: 'white', prompt: 'A steel thali with rice, dal and fish curry, top-down product photo shot from directly above, soft warm studio light from the top left, soft natural shadow, isolated on a plain pure white background, photorealistic, high detail, no text.' },
    { id: 'O02-milk-glass', kind: 'O', key: 'white', prompt: 'A tall glass of milk, top-down product photo shot from directly above, soft warm studio light from the top left, soft natural shadow, isolated on a plain pure white background, photorealistic, high detail, no text.' },
    { id: 'O03-hand', kind: 'O', key: 'white', prompt: 'An Indian adult hand reaching in from the bottom with the index finger raised as if wagging no, seen from above, top-down product photo shot from directly above, soft warm studio light from the top left, soft natural shadow, isolated on a plain pure white background, photorealistic, high detail, no text.' },
    { id: 'S01-cells', kind: 'S', prompt: 'A friendly 3D educational science illustration: round soft orange cells packed together with tiny golden granules inside, Close-up camera view from inside, the scene fills the whole frame edge to edge with no white or empty background, dark moody cinematic lighting with deep shadows and a warm golden glow in the center, blurry soft edges, like a scene from a science documentary, vertical 9:16.' },
  ],
  worlds: [
    {
      id: 'W1', start: 0, end: 11.4, backdrop: 'B01-teal', color: '#0B6D71', size: [2160, 3840],
      enter: 'cut', exit: 'zoom', exit_at: [1080, 2300],
      objects: [
        { img: 'O01-thali', layer: 'mid', x: 1080, y: 2300, w: 820, rot: -4, in: 0, anim: 'none' },
        { img: 'O02-milk-glass', layer: 'mid', x: 1620, y: 1980, w: 320, in: 1.6, anim: 'drop' },
        { img: 'O03-hand', layer: 'front', x: 820, y: 2650, w: 480, in: 0.8, anim: 'slide_up', out: 3.0 },
      ],
      drawn: [
        { kind: 'thread', x: 1080, y: 2300, to: [1620, 1980], in: 4.2 },
        { kind: 'tag', text: 'MYTH?', x: 1380, y: 2560, w: 330, in: 5.2 },
        { kind: 'cross', x: 1350, y: 2150, size: 260, in: 8.6 },
      ],
      camera: [
        { t: 0, x: 1080, y: 2300, zoom: 2.8 },
        { t: 0.05, x: 1080, y: 2300, zoom: 1.0, move: 0.6, ease: 'out' },
        { t: 1.6, x: 1560, y: 2050, zoom: 1.35, move: 0.75 },
        { t: 3.6, x: 1300, y: 2200, zoom: 0.95, move: 0.8 },
        { t: 7.8, x: 1300, y: 2200, zoom: 1.25, move: 0.7 },
      ],
    },
    {
      id: 'W2', start: 11.4, end: 20, backdrop: 'S01-cells', color: '#AE5510', size: [2160, 3840],
      enter: 'zoom', enter_at: [1080, 2200], exit: 'cut',
      objects: [],
      drawn: [
        { kind: 'ring', x: 1080, y: 2350, r: 220, in: 12.6 },
        { kind: 'counter', x: 1080, y: 2350, size: 170, from: 0, value: 100, prefix: '1/', in: 16.0, dur: 1.2 },
      ],
      camera: [
        { t: 11.4, x: 1080, y: 2300, zoom: 1.1 },
        { t: 15.8, x: 1080, y: 2350, zoom: 1.45, move: 0.8 },
      ],
    },
    {
      id: 'W3', start: 20, end: 24, backdrop: 'B01-teal', color: '#0B6D71', size: [2160, 3840],
      enter: 'cut', exit: 'cut',
      objects: [
        { img: 'O01-thali', layer: 'mid', x: 1080, y: 2300, w: 820, rot: -4, in: 20, anim: 'none' },
        { img: 'O02-milk-glass', layer: 'mid', x: 1620, y: 1980, w: 320, in: 20, anim: 'none' },
      ],
      drawn: [{ kind: 'check', x: 1250, y: 2150, size: 260, in: 21.4 }],
      camera: [
        { t: 20, x: 1250, y: 2200, zoom: 1.4 },
        { t: 20.6, x: 1250, y: 2200, zoom: 1.0, move: 0.8, ease: 'out' },
      ],
    },
  ],
  captions: [
    { t: 3.8, label: 'MILK + FISH', color: 'gold' },
    { t: 5.4, label: 'OR ELSE...', accent: 'WHITE PATCHES', accent_t: 6.2, color: 'gold' },
    { t: 8.6, label: 'THIS IS', accent: 'VITILIGO', accent_t: 9.6, color: 'pink' },
    { t: 12.8, label: 'MELANOCYTES', color: 'cyan' },
    { t: 16.4, label: 'WORLDWIDE', accent: '1 IN 100', accent_t: 17.6, color: 'cyan' },
    { t: 21.2, label: 'NO LINK', accent: 'WITH MILK OR FISH', accent_t: 22.0, color: 'gold' },
  ],
};
