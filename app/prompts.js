// Master Prompt for Scene Plan v2: the "shorts-explainer" diorama style, fixed.
// Claude makes every editing decision; the app only draws what the plan says.

import { fmt } from './parse.js';

const O_TAIL = 'top-down product photo shot from directly above, soft warm studio light from the top left, soft natural shadow, isolated on a plain pure white background, photorealistic, high detail, no text';
const S_TAIL = 'Close-up camera view from inside, the scene fills the whole frame edge to edge with no white or empty background, dark moody cinematic lighting with deep shadows and a warm golden glow in the center, blurry soft edges, like a scene from a science documentary';

export const CAPTION_LANGS = {
  en: { label: 'English (reference जैसा)', rule: 'Captions अंग्रेज़ी में, ALL CAPS (जैसे "PLUCK ONE" / "5 MORE GROW?")। Voice हिंदी है, फिर भी caption अंग्रेज़ी keyword summary है।' },
  hinglish: { label: 'Hinglish (Roman)', rule: 'Captions Hinglish में, Roman letters में, ALL CAPS (जैसे "SACH YA JHOOTH?")।' },
  hindi: { label: 'हिंदी (देवनागरी)', rule: 'Captions हिंदी देवनागरी में (जैसे "सच या झूठ?")। छोटे शब्द चुनो।' },
};

const EXAMPLE = {
  title: 'Doodh ke saath namak se safed daag?',
  images: [
    { id: 'B01-teal', kind: 'B', prompt: 'Photorealistic top-down view of an empty teal-green woven cotton tablecloth filling the entire frame, color around #167A78, fine fabric texture, soft warm studio light from the top left, gentle darker vignette at the edges, absolutely no objects, no text, vertical 9:16, high detail.' },
    { id: 'O01-thali', kind: 'O', key: 'white', prompt: `A steel thali with rice, dal and fish curry, ${O_TAIL}.` },
    { id: 'O02-milk-glass', kind: 'O', key: 'white', prompt: `A tall glass of milk, ${O_TAIL}.` },
    { id: 'O03-hand', kind: 'O', key: 'white', prompt: `An Indian adult hand reaching in from the bottom with the index finger raised as if wagging "no", seen from above, ${O_TAIL}.` },
    { id: 'S01-cells', kind: 'S', prompt: `A friendly 3D educational science illustration: round soft orange cells packed together with tiny golden granules inside, ${S_TAIL}, vertical 9:16.` },
  ],
  worlds: [
    {
      id: 'W1', start: 0.0, end: 13.8, backdrop: 'B01-teal', color: '#0B6D71', size: [2160, 3840],
      enter: 'cut', exit: 'zoom', exit_at: [1500, 2500],
      objects: [
        { img: 'O01-thali', layer: 'mid', x: 1080, y: 2300, w: 820, rot: -4, in: 0.0, anim: 'none' },
        { img: 'O02-milk-glass', layer: 'mid', x: 1600, y: 2050, w: 300, in: 2.3, anim: 'drop' },
        { img: 'O03-hand', layer: 'front', x: 900, y: 2700, w: 520, in: 0.9, anim: 'slide_up', out: 2.2 },
      ],
      drawn: [
        { kind: 'tag', text: 'ALLERGY', x: 1350, y: 1900, w: 320, in: 9.4 },
        { kind: 'thread', x: 1080, y: 2300, to: [1600, 2050], in: 6.8 },
      ],
      camera: [
        { t: 0.0, x: 1080, y: 2300, zoom: 2.8 },
        { t: 0.05, x: 1080, y: 2300, zoom: 1.0, move: 0.6, ease: 'out' },
        { t: 2.3, x: 1600, y: 2100, zoom: 1.3, move: 0.75 },
        { t: 6.6, x: 1300, y: 2200, zoom: 0.95, move: 0.8 },
      ],
    },
    {
      id: 'W2', start: 13.8, end: 30.0, backdrop: 'S01-cells', color: '#AE5510', size: [2160, 3840],
      enter: 'zoom', enter_at: [1080, 2200], exit: 'cut',
      objects: [],
      drawn: [{ kind: 'counter', x: 1080, y: 2300, size: 170, from: 0, value: 100, prefix: '1 IN ', in: 18.0, dur: 1.2 }],
      camera: [
        { t: 13.8, x: 1080, y: 2200, zoom: 1.1 },
        { t: 20.5, x: 1200, y: 2600, zoom: 1.5, move: 0.8 },
      ],
    },
  ],
  captions: [
    { t: 4.7, label: 'MILK + FISH', accent: '', color: 'gold' },
    { t: 6.7, label: 'OR ELSE...', accent: 'WHITE PATCHES', accent_t: 7.4, color: 'gold' },
    { t: 15.2, label: 'THIS IS', accent: 'VITILIGO', accent_t: 16.1, color: 'cyan' },
  ],
  sfx: [
    { t: 2.7, kind: 'thud', vol: 0.7 },
    { t: 13.8, kind: 'whoosh', vol: 0.8 },
    { t: 18.0, kind: 'ticks', dur: 1.2, vol: 0.5 },
  ],
};

export function buildMasterPrompt({ cues, topic, lang }) {
  const dur = cues.length ? cues[cues.length - 1].end : 0;
  const transcript = cues.map((c) => `[${fmt(c.start)} - ${fmt(c.end)}] ${c.text}`).join('\n');
  const L = CAPTION_LANGS[lang] || CAPTION_LANGS.en;

  return `तुम "Process Bharat" के vertical explainer Shorts के editor और motion designer हो। Style हमेशा एक ही है: "myth-buster diorama", यानी ऊपर से दिखती tabletop दुनिया, जिसमें cut-out objects रखे हों और camera उनके बीच घूमे। नीचे voiceover का timestamped transcript है। इसके लिए एक पूरा "Scene Plan" JSON बनाओ। मेरा app इस JSON को बिना किसी बदलाव के, ज्यों का त्यों video में बदलेगा, इसलिए हर फ़ैसला (कौन सी image, कहाँ रखनी है, कब आएगी, camera कहाँ जाएगा, caption क्या होगा) तुम्हें ही लेना है।

## Video
- विषय: ${topic || '(transcript से समझो)'}
- Format: 9:16, 1080×1920, कुल ${fmt(dur)} सेकंड
- सिर्फ़ 2D: AI images, cut-out objects, camera moves। कोई 3D नहीं।

## Look (fixed)
- पूरी screen पर stylised, top-down "tabletop diorama" visuals। कोई talking head नहीं, पूरे script के subtitles नहीं।
- Backdrops section के हिसाब से रंग बदलते हैं: teal tablecloth (#0B6D71, myth और शुरुआत/अंत), mustard paper (#B5841A–#DFAF4A, explanation), deep cell interior orange/maroon (#AE5510, शरीर/चीज़ के "अंदर"), steel-blue wall (#386C95, लोग)। Video जिस world से शुरू हो, उसी पर ख़त्म हो (loop)।
- Paper overlay, grain, vignette और binder holes app खुद लगाता है। उन्हें image में मत माँगो।

## Worlds और camera (सबसे ज़रूरी नियम)
1. एक section = एक बड़ी "world"। उसके सारे objects एक बड़े backdrop पर अपनी जगह पर रखे होते हैं, और "shots" सिर्फ़ camera का उस world में घूमना है। Hard cut सिर्फ़ तब, जब world बदले।
2. World coordinates pixels में हैं। "size" आमतौर पर [2160, 3840] (frame का दोगुना)। zoom 1.0 पर camera 1080×1920 का हिस्सा दिखाता है, zoom 0.6 पर लगभग पूरी world।
3. Camera key {"t", "x", "y", "zoom", "move", "ease"}: समय t पर camera चलना शुरू करता है और "move" सेकंड में (default 0.75, gentle, 0.6–0.9) world के point (x, y) को screen पर नीचे के हिस्से (y≈1150) में ले आता है। "ease": "inout" (default), "out" (pull-back), "in"। उसके बाद अगली key तक camera धीरे-धीरे drift करता है (zoom +5%)। Camera कभी पूरी तरह रुकता नहीं।
4. Camera move breath pauses में हों (वाक्य ख़त्म होने के 0.2–0.4 s बाद) और अगले subject पर तब पहुँचे जब उसका वाक्य शुरू हो। हर लगभग 1.3 सेकंड में screen पर कुछ बदले: camera move, कोई object आना, caption, या कोई drawn चीज़।
5. Hook (पहले 3 सेकंड): frame 1 से motion। Scene camera पर बनता है: ज़्यादा zoom (≈2.8) से तेज़ pull-back (move 0.6, ease "out"), फिर बोले गए शब्दों पर objects एक-एक करके आएँ, और camera हर object की तरफ़ चले।
6. World बदलने पर: "go inside" वाले पल (skin → cells, बीज → अंदर) पर पिछली world का "exit": "zoom" + "exit_at" (जिस detail में घुसना है) और नई world का "enter": "zoom" + "enter_at"। बाकी सब world changes पर "cut"।
7. Subjects frame के निचले 55% में रहें (ऊपर का 46% captions के लिए है)। Objects इतनी जगह पर हों कि camera के frame में x 60–1020 के अंदर दिखें।

## Objects (cut-outs) और layers
- हर world में 3 layers: "back" (backdrop के साथ लगभग स्थिर, धुंधला), "mid" (मुख्य objects), "front" (हाथ, किसी व्यक्ति की पीठ, खिड़की का frame, भाप: camera से 2× तेज़ चलते हैं)।
- Object: {"img", "layer", "x", "y", "w", "rot", "in", "anim", "out"}। x, y = object का center (world px), w = चौड़ाई (world px)। "in" = आने का समय (सेकंड)। "anim": drop (ऊपर से गिरकर उछलना, भारी चीज़ें), slide_left / slide_right / slide_up (हाथ नीचे से) / slide_down, pop, swing, fade, none (शुरू से मौजूद)।
- "front" layer object के x, y वहाँ दो जहाँ वह आने के समय camera में दिखे।
- Object image बदलनी हो (ताज़ा → सड़ा): "swap": {"t": 12.3, "img": "O05b-..."}। Backdrop बदलना हो: world में "swaps": [{"t": 12.3, "backdrop": "S02b-..."}]।
- Code से बनने वाली चीज़ें ("drawn", इनकी image मत माँगो): tag (कागज़ का luggage tag, red marker text), check (✓), cross (✗), thread (दो चीज़ों को जोड़ता लाल धागा: "x","y" से "to"), ring (लाल गोला: "r"), counter (split-flap गिनती: "from","value","prefix","suffix","size","dur")। Tag लगभग 30 सेकंड में एक बार।

## Captions
- ${L.rule}
- दो lines: "label" (छोटी, cream रंग, setup) और "accent" (बड़ी, रंगीन, payoff)। कुल 2–5 शब्द, label 1–5 शब्द, accent 1–3 शब्द। ये बोले गए वाक्य का keyword summary हैं, subtitle नहीं।
- "t" = label आने का समय, बोले गए keyword पर (shot/move शुरू होने के लगभग 1 सेकंड बाद)। "accent_t" = accent का keyword बोले जाने का समय (label के 0.7–2 सेकंड बाद)। Caption अगले caption या world बदलने पर अपने आप हटता है।
- "color" (accent का रंग), backdrop से contrast में: gold या pink teal पर, cyan orange/maroon cells पर, rose mustard पर, green blue पर। cyan = science/immune, gold = myth/warning, pink/rose = emotion/सच्चाई। बाकी: lavender, periwinkle, cream।
- पहले लगभग 4–5 सेकंड caption नहीं। सिर्फ़ visual वाले पलों पर caption नहीं। अंत में CTA (जैसे "TELL US IN THE COMMENTS")।

## Sound effects ("sfx", बहुत कम)
- SFX app खुद code से बनाता है, तुम्हें सिर्फ़ समय और प्रकार बताना है: {"t", "kind", "vol"}। "vol" 0.3–1.0।
- "kind": whoosh (zoom-through पर, "t" = नई world का start), swish (slide से आता object), pop, thud (drop वाला object ज़मीन छूए: "in" + 0.4), tick, ticks (counter पर, साथ में "dur"), ding (✓), buzz (✗)।
- बहुत कम रखो: औसतन 2–3 सेकंड में एक से ज़्यादा नहीं, सिर्फ़ असली action पर। Voice के ज़रूरी शब्दों को मत दबाओ। Music नहीं, वो मैं अलग से लगाऊँगा।

## Images (मैं इन्हें ChatGPT/Gemini/Flow में बनाऊँगा)
- "images" में हर image: {"id", "kind", "prompt", "key"}। id = नाम (जैसे "O02-milk-glass"), उसी नाम से file save होगी।
  - B = खाली backdrop (9:16, उस पर कुछ नहीं रखा)। S = पूरा scene (9:16, camera उस पर घूमता है)। O = अकेला object (1:1)।
- Prompts English में। हर O prompt के अंत में: "${O_TAIL}"। हर S prompt के अंत में: "${S_TAIL}"।
- O images हमेशा plain pure white background पर (app खुद background काटेगा)। "key": "white" (default) या "white_soft" (अगर object का सफ़ेद हिस्सा उसकी border को छूता है, जैसे calendar page)।
- Layers के लिए अलग images माँगो: B/S plate ख़ाली हो, objects अलग O images में, सामने वाली चीज़ें (हाथ, पीठ) भी अलग O images में। पूरी finished picture मत माँगो।
- लोग: सिर्फ़ पीठ, सिर का पिछला हिस्सा या हाथ। चेहरे नहीं।
- शरीर/medical विषयों पर ये शब्द मत लिखो: skin cross-section, inflamed, damaged tissue, dead, scarred, cracked, wound, blood। उनकी जगह आकार और रंग बताओ ("a friendly 3D school-science illustration ... a cutaway like a slice of cake")।
- पतली चीज़ें (एक बाल, धागा), ✓/✗, labels और captions की image मत माँगो। ये code बनाता है।
- एक scene के variants (healthy/grey/red) में पूरा description दोहराओ और "the same ... illustration" लिखो, ताकि swap पर मेल खाएँ।
- कम images में ज़्यादा काम: एक world के objects बार-बार इस्तेमाल करो।

## सच्चाई
- सिर्फ़ वही तारीख़, संख्या, जगह और नाम इस्तेमाल करो जो voiceover में है। कुछ नया मत जोड़ो। Medical सलाह voiceover से आगे नहीं।

## Output
- सिर्फ़ एक \`\`\`json code block दो, उसके पहले या बाद कोई बात नहीं। Valid JSON: double quotes, कोई trailing comma नहीं, कोई comment नहीं, समय सेकंड में number।
- Worlds 0 से ${fmt(dur)} तक बिना gap के: हर world का "start" पिछली world के "end" के बराबर।
- जवाब लंबा होकर कट जाए, तो मैं "continue" लिखूँगा, तब ठीक वहीं से आगे लिखना।

## JSON format (उदाहरण, असली video के लिए पूरा और ज़्यादा detailed बनाना)
\`\`\`json
${JSON.stringify(EXAMPLE, null, 1)}
\`\`\`

## Transcript (समय सेकंड में)
${transcript}
`;
}

export function buildFixPrompt(raw, error) {
  return `तुमने जो Scene Plan JSON दिया था, वह मेरे app में नहीं चल रहा।
Error: ${error}

इसे ठीक करके पूरा JSON दोबारा दो। नियम:
- सिर्फ़ एक \`\`\`json code block, कोई और बात नहीं
- valid JSON: double quotes, कोई trailing comma नहीं, कोई comment नहीं
- top level: {"title", "images": [...], "worlds": [...], "captions": [...], "sfx": [...]}
- हर world में number वाले "start" और "end" (सेकंड), बिना gap के
- अगर जवाब लंबा है और कट जाए, तो मैं "continue" लिखूँगा, तब ठीक वहीं से आगे लिखना

मेरा पिछला paste (शुरुआत):
${raw.slice(0, 1500)}`;
}

export function imagePromptList(plan) {
  return plan.images
    .map((im) => `${im.id}.png  (${im.kind === 'O' ? '1:1, सफ़ेद background' : '9:16'})\n${im.prompt}`)
    .join('\n\n');
}
