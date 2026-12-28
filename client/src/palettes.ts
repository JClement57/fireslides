/** The colours people can choose from. Each has a version for light and dark screens, listed in the order of COLOURS. */
export const COLOURS = ['bg', 'card', 'text', 'muted', 'line', 'accent', 'on-accent', 'chord'] as const;
export const PALETTES: { id: string; name: string; light: string; dark: string }[] = [
  // Matches the colours in style.css
  { id: 'original', name: 'Original',
    light: '#f6f6f4 #ffffff #1c1a18 #625c55 #d8d4cd #a83a08 #ffffff #a83a08', dark: '#12100e #1f1b18 #f5eee5 #b3a89b #3d362f #ffad52 #231200 #ffb964' },
  { id: 'blackout', name: 'Blackout',
    light: '#ffffff #f7f5f2 #0f0d0b #57514a #cfc9c0 #963206 #ffffff #963206', dark: '#000000 #14110f #ebe3d9 #a3988b #2e2823 #ff9f3d #1f0f00 #ffab52' },
  { id: 'charcoal', name: 'Charcoal',
    light: '#ebe8e3 #f8f6f2 #24201c #5a534b #c6bfb4 #983508 #ffffff #983508', dark: '#292522 #38332e #f7f1e9 #c4b9ac #574f47 #ffb25c #231200 #ffc07a' },
  { id: 'candlelight', name: 'Candlelight',
    light: '#fbf3e2 #fffaf0 #33210f #6f5639 #e3d2b3 #9c4206 #ffffff #9c4206', dark: '#241810 #33241a #fbeedb #ccb497 #533d2d #ffbf69 #2b1600 #ffcb85' },
  { id: 'hot-coals', name: 'Hot Coals',
    light: '#f9f4f2 #ffffff #211614 #6a5651 #e0d0cb #b3230f #ffffff #b3230f', dark: '#150c0b #241614 #f8ebe7 #bda39d #45302c #ff7a5c #2a0600 #ff9279' },
  { id: 'golden-hour', name: 'Golden Hour',
    light: '#faf7ec #ffffff #1f1c10 #625b43 #ddd6bd #7d5700 #ffffff #7d5700', dark: '#14120a #221f14 #f6f1df #b8af94 #403a28 #f7cf4a #231b00 #fad966' },
  { id: 'ash', name: 'Ash',
    light: '#f4f4f4 #ffffff #1d1d1d #5e5e5e #d5d5d5 #85492a #ffffff #85492a', dark: '#161616 #232323 #ececec #a9a9a9 #3b3b3b #d9a27c #20120a #e0b090' },
  { id: 'midnight', name: 'Midnight',
    light: '#f1f5fb #ffffff #0f1b2e #4c5c75 #cbd6e6 #1257b0 #ffffff #1257b0', dark: '#0a1222 #14203a #e8effa #9fb0cb #2a3a5a #6db8ff #001a33 #8cc7ff' },
  { id: 'evergreen', name: 'Evergreen',
    light: '#f0f6f1 #ffffff #10201a #4a6055 #c8d9ce #14694a #ffffff #14694a', dark: '#0b1612 #15241e #e6f2eb #9cb5a8 #2a4037 #6fdba8 #00251a #8ee5bc' },
  { id: 'northern-lights', name: 'Northern Lights',
    light: '#f8f2fb #ffffff #241430 #655270 #dfcfe8 #9a1f7c #ffffff #0b6670', dark: '#170d20 #251733 #f4eafa #b9a4c8 #432f55 #ff8fd8 #33002a #5fe0d8' },
  { id: 'stage', name: 'Stage',
    light: '#ffffff #ffffff #000000 #3d3d3d #8a8a8a #0000c8 #ffffff #0000c8', dark: '#000000 #0d0d0d #ffffff #d0d0d0 #6e6e6e #ffe600 #000000 #ffe600' },
];
/** The original colours if a saved choice no longer exists. */
export const paletteOf = (id: string) => PALETTES.find((p) => p.id === id) ?? PALETTES[0];
