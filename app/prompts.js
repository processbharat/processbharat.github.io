// Master Prompt + fix prompt templates (Process Bharat Scene Plan v1)

import { fmt } from './parse.js';

export const STYLES = {
  process: {
    label: 'Process / Factory (कैसे बनता है)',
    desc: 'Manufacturing documentary: फ़ैक्ट्री, मशीनें, कच्चे माल से तैयार product तक का सफ़र',
    lock: 'cinematic industrial documentary photography, realistic, warm tungsten factory lighting with orange highlights, shallow depth of field, 35mm lens, high detail, subtle film grain',
  },
  history: {
    label: 'History Documentary',
    desc: 'इतिहास की documentary: पुराने दौर, लोग, जगहें, घटनाएँ',
    lock: 'cinematic historical documentary still, realistic, period-accurate costumes and architecture, soft volumetric light, muted earthy color grading, 50mm lens, film grain',
  },
  science: {
    label: 'Science Explainer',
    desc: 'विज्ञान explainer: अंदर क्या होता है, close-up, cross-section, macro shots',
    lock: 'clean scientific visualization, photoreal macro and cutaway shots, dark background, cool teal and orange accent lighting, high detail, studio quality',
  },
  news: {
    label: 'News / Current Affairs',
    desc: 'News explainer: शहर, लोग, नक्शे, आंकड़े',
    lock: 'photojournalistic documentary photography, realistic, natural daylight, Indian locations, candid, 35mm lens, crisp detail',
  },
};

const EXAMPLE = {
  title: 'ब्रेड कैसे बनती है?',
  scenes: [
    {
      start: 0.0, end: 3.4, type: 'image',
      text: 'हर सुबह करोड़ों लोग ब्रेड खाते हैं',
      headline: 'ब्रेड कैसे बनती है?', text_style: 'title',
      motion: 'zoom_in', transition: 'fade',
      image_prompt: 'Freshly baked bread loaves on a factory conveyor belt, steam rising, ...',
      video_prompt: 'Slow dolly forward along a bread conveyor belt, steam rising from loaves, ...',
    },
    {
      start: 3.4, end: 7.9, type: 'image',
      text: 'इसकी शुरुआत होती है गेहूँ के आटे से',
      headline: 'आटा', subtext: '', text_style: 'keyword',
      motion: 'pan_left', transition: 'cut',
      image_prompt: '...', video_prompt: '...',
    },
    {
      start: 7.9, end: 12.0, type: 'image',
      text: 'ओवन का तापमान होता है 220 डिग्री',
      headline: 'ओवन का तापमान', text_style: 'counter',
      counter: { from: 0, to: 220, prefix: '', suffix: '°C' },
      motion: 'zoom_out', transition: 'flash',
      image_prompt: '...', video_prompt: '...',
    },
    {
      start: 12.0, end: 16.5, type: 'image',
      text: 'मैदा, सूजी, बेसन या गेहूँ, असली राज़ है गेहूँ',
      headline: 'असली राज़', text_style: 'rolling',
      rolling_words: ['मैदा', 'सूजी', 'बेसन', 'चावल', 'गेहूँ'], highlight: 'गेहूँ',
      motion: 'static', transition: 'cut',
      image_prompt: '...', video_prompt: '...',
    },
  ],
};

export function buildMasterPrompt({ cues, styleKey, aspect, topic }) {
  const style = STYLES[styleKey] || STYLES.process;
  const portrait = aspect === '9:16';
  const dur = cues.length ? cues[cues.length - 1].end : 0;
  const transcript = cues.map((c) => `[${fmt(c.start)} - ${fmt(c.end)}] ${c.text}`).join('\n');
  const approxScenes = Math.max(1, Math.round(dur / 4));

  return `तुम एक अनुभवी हिंदी documentary video editor और motion graphics director हो।
नीचे एक voiceover का timestamped transcript है। इस voiceover के लिए एक "Scene Plan" JSON बनाओ, जिसे मेरा video app सीधे video में बदलेगा।

## Video की जानकारी
- विषय: ${topic || '(transcript से समझो)'}
- Style: ${style.desc}
- Format: ${aspect} (${portrait ? 'vertical, Shorts/Reels' : 'horizontal, YouTube'})
- कुल अवधि: ${fmt(dur)} सेकंड (लगभग ${approxScenes} scenes)

## नियम
1. Scenes पूरे voiceover को 0 से ${fmt(dur)} सेकंड तक बिना gap के cover करें। हर scene का "start" पिछले scene के "end" के बराबर हो।
2. हर scene 2.5 से 6 सेकंड का हो। Scene की सीमा transcript की line या वाक्य की सीमा पर रखो, ताकि cut बोलने के साथ लगे।
3. "text": उस scene में बोला जा रहा voiceover (transcript से)।
4. "image_prompt": English में, detailed: subject, setting, action, lighting, camera angle, lens, mood। हर prompt के अंत में यह style जोड़ो: "${style.lock}, ${portrait ? 'vertical 9:16 composition' : 'wide 16:9 composition'}"। Image में कोई text, letters, logo या watermark न हो। Main subject frame के बीच में रहे ताकि zoom/pan में न कटे।
5. पूरे video की images एक series लगें: एक ही color grading और lighting। कोई मशीन, जगह या व्यक्ति बार-बार आए तो हर बार उसका बिल्कुल वही description दोहराओ (character consistency)।
6. "video_prompt": Google Flow/Veo के लिए English prompt: एक camera movement, 5-8 सेकंड, क्या चीज़ हिलती है साफ़ लिखो, वही style।
7. "motion" (image पर camera movement): ${['zoom_in', 'zoom_out', 'pan_left', 'pan_right', 'pan_up', 'pan_down', 'static'].join(', ')}। लगातार दो scenes में एक ही motion मत रखो।
8. "text_style" (on-screen motion graphic):
   - "none": सिर्फ़ image। ज़्यादातर scenes ऐसे ही रखो।
   - "title": बड़ा हिंदी heading। Video की शुरुआत या नया section।
   - "keyword": एक बड़ा शब्द pop होकर highlight हो। सबसे ज़रूरी शब्द पर।
   - "rolling": कई शब्द rolling होकर एक शब्द पर रुकें (विकल्पों में से सही चुनना)। "rolling_words" में 5-8 छोटे शब्द और "highlight" में रुकने वाला शब्द दो।
   - "lower_third": नीचे label (जगह, मशीन, व्यक्ति, कंपनी का नाम)। "headline" में नाम, "subtext" में छोटी जानकारी।
   - "counter": संख्या गिनती (तापमान, मात्रा, साल, कीमत)। "counter": {"from": 0, "to": 220, "prefix": "", "suffix": "°C"}। "headline" में label।
   सिर्फ़ 30-40% scenes में motion graphic रखो, बाकी "none"।
9. "headline": on-screen हिंदी text, देवनागरी में, अधिकतम 5 शब्द। "none" वाले scene में "" रखो।
10. "transition": cut, fade, flash, slide। ज़्यादातर "cut"। नया section हो तो "fade" या "flash"।
11. "type": अभी हमेशा "image"।
12. जवाब में सिर्फ़ एक JSON code block दो, उसके पहले या बाद कोई बात नहीं। JSON valid हो: double quotes, कोई trailing comma नहीं, कोई comment नहीं। समय सेकंड में number हो (जैसे 3.4)।

## JSON का format (उदाहरण, "..." की जगह पूरा prompt लिखना)
\`\`\`json
${JSON.stringify(EXAMPLE, null, 2)}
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
- top level: {"title": "...", "scenes": [ ... ]}
- हर scene में number वाले "start" और "end" (सेकंड), बिना gap के
- अगर जवाब लंबा है और कट जाए, तो मैं "continue" लिखूँगा, तब ठीक वहीं से आगे लिखना

मेरा पिछला paste (शुरुआत):
${raw.slice(0, 1500)}`;
}

export function allImagePrompts(plan) {
  return plan.scenes
    .map((s) => `Scene ${s.id} (${fmt(s.start)}-${fmt(s.end)}s):\n${s.image_prompt}`)
    .join('\n\n');
}
