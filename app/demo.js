// Demo data so the whole flow can be tried without Claude.

export const DEMO_SRT = `1
00:00:00,000 --> 00:00:03,400
हर सुबह करोड़ों लोग ब्रेड खाते हैं

2
00:00:03,400 --> 00:00:07,000
लेकिन क्या आपने सोचा है कि ये बनती कैसे है?

3
00:00:07,000 --> 00:00:10,600
इसकी शुरुआत होती है गेहूँ के आटे से

4
00:00:10,600 --> 00:00:14,200
मैदा, सूजी, बेसन नहीं, असली राज़ है गेहूँ

5
00:00:14,200 --> 00:00:17,800
आटे को मशीन में पानी और यीस्ट के साथ गूंधा जाता है

6
00:00:17,800 --> 00:00:21,400
फिर ओवन में 220 डिग्री पर बेक किया जाता है

7
00:00:21,400 --> 00:00:25,000
और आखिर में काटकर पैक कर दिया जाता है
`;

export const DEMO_PLAN = {
  title: 'ब्रेड कैसे बनती है?',
  scenes: [
    {
      start: 0, end: 3.4, type: 'image', text: 'हर सुबह करोड़ों लोग ब्रेड खाते हैं',
      headline: 'ब्रेड कैसे बनती है?', text_style: 'title', motion: 'zoom_in', transition: 'fade',
      image_prompt: 'Freshly baked bread loaves on a stainless steel factory conveyor belt, steam rising, golden crust, cinematic industrial documentary photography, warm tungsten factory lighting with orange highlights, shallow depth of field, 35mm lens, vertical 9:16 composition',
      video_prompt: 'Slow dolly forward along a bread factory conveyor belt, steam gently rising from golden loaves, warm tungsten light, cinematic documentary style, 6 seconds',
    },
    {
      start: 3.4, end: 7.0, type: 'image', text: 'लेकिन क्या आपने सोचा है कि ये बनती कैसे है?',
      headline: '', text_style: 'none', motion: 'pan_left', transition: 'cut',
      image_prompt: 'Wide shot of a modern Indian bread factory floor, workers in white uniforms and hairnets, long production lines, cinematic industrial documentary photography, warm tungsten lighting with orange highlights, 35mm lens, vertical 9:16 composition',
      video_prompt: 'Slow pan left across a busy bread factory floor, workers moving between production lines, cinematic documentary, 6 seconds',
    },
    {
      start: 7.0, end: 10.6, type: 'image', text: 'इसकी शुरुआत होती है गेहूँ के आटे से',
      headline: 'गेहूँ का आटा', text_style: 'keyword', motion: 'zoom_out', transition: 'cut',
      image_prompt: 'Close-up of fine wheat flour pouring from a steel hopper into a large industrial mixer, flour dust in the air catching light, cinematic industrial documentary photography, warm tungsten lighting, vertical 9:16 composition',
      video_prompt: 'Macro shot of wheat flour pouring in slow motion into an industrial mixer, dust particles floating in warm light, 6 seconds',
    },
    {
      start: 10.6, end: 14.2, type: 'image', text: 'मैदा, सूजी, बेसन नहीं, असली राज़ है गेहूँ',
      headline: 'असली राज़', text_style: 'rolling', rolling_words: ['मैदा', 'सूजी', 'बेसन', 'चावल', 'गेहूँ'], highlight: 'गेहूँ',
      motion: 'static', transition: 'flash',
      image_prompt: 'Golden wheat ears and a bowl of wheat flour on a dark wooden table, dramatic side light, cinematic documentary still, vertical 9:16 composition',
      video_prompt: 'Slow push-in on golden wheat ears beside a bowl of flour, dramatic side light, 5 seconds',
    },
    {
      start: 14.2, end: 17.8, type: 'image', text: 'आटे को मशीन में पानी और यीस्ट के साथ गूंधा जाता है',
      headline: 'Spiral Mixer', subtext: '300 किलो आटा एक बार में', text_style: 'lower_third', motion: 'pan_right', transition: 'cut',
      image_prompt: 'Industrial spiral dough mixer kneading a large mass of dough, stainless steel bowl, cinematic industrial documentary photography, warm tungsten lighting with orange highlights, vertical 9:16 composition',
      video_prompt: 'Industrial spiral mixer kneading dough, the hook rotating, camera slowly orbiting, 6 seconds',
    },
    {
      start: 17.8, end: 21.4, type: 'image', text: 'फिर ओवन में 220 डिग्री पर बेक किया जाता है',
      headline: 'ओवन का तापमान', text_style: 'counter', counter: { from: 0, to: 220, prefix: '', suffix: '°C' },
      motion: 'zoom_in', transition: 'fade',
      image_prompt: 'Bread tins moving through a long industrial tunnel oven, glowing orange heating elements, cinematic industrial documentary photography, vertical 9:16 composition',
      video_prompt: 'Bread tins sliding into a glowing tunnel oven, heat shimmer, slow dolly in, 6 seconds',
    },
    {
      start: 21.4, end: 25.0, type: 'image', text: 'और आखिर में काटकर पैक कर दिया जाता है',
      headline: '', text_style: 'none', motion: 'pan_up', transition: 'slide',
      image_prompt: 'Sliced bread loaves being packed into printed plastic bags by an automatic packing machine, cinematic industrial documentary photography, warm tungsten lighting, vertical 9:16 composition',
      video_prompt: 'Automatic slicer cutting a loaf and pushing it into a bag, close-up, 6 seconds',
    },
  ],
};
