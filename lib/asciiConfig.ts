export type CharMode =
  | 'classic'
  | 'blocks'
  | 'hearts'
  | 'multilingual'
  | 'custom';

export type AnimationMode =
  | 'shimmer'
  | 'wave'
  | 'decode'
  | 'heartbeat'
  | 'static';

export type PointerEffect = 'hearts' | 'ripple' | 'repel' | 'reveal' | 'off';

export type ThemeId =
  | 'white'
  | 'rose'
  | 'cyan'
  | 'matrix'
  | 'gold'
  | 'photo';

export type CaptionFont = 'serif' | 'sans' | 'mono';

export interface ColorTheme {
  id: ThemeId;
  label: string;
  bg: string;
  /** Primary bright foreground RGB [r, g, b] */
  fg: [number, number, number];
  /** Mid-tone tint RGB [r, g, b] for rich studio depth */
  mid: [number, number, number];
  /** Peak specular highlight RGB [r, g, b] */
  highlight: [number, number, number];
  accentHex: string;
  glowRgba: string;
  swatchGradient: string;
  isPhotoColor?: boolean;
}

export interface SamplePortrait {
  id: string;
  label: string;
  src: string;
  subtitle: string;
  recommendedTheme: ThemeId;
  recommendedCaption: string;
}

export interface StudioSettings {
  charMode: CharMode;
  customText: string;
  animationMode: AnimationMode;
  pointerEffect: PointerEffect;
  themeId: ThemeId;
  cols: number;
  contrast: number;
  gamma: number;
  fontSize: number;
  lineHeight: number;
  invert: boolean;
  autoContrast: boolean;
  speed: number;
  isPlaying: boolean;
  caption: string;
  captionSubtext: string;
  captionFont: CaptionFont;
}

export const CLASSIC_RAMP =
  " .'^\",:;Il!i><~+_-?][}{1)(|/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$";

export const BLOCKS_RAMP = ' ░▒▓█';

export const HEARTS_RAMP = ' ·♡♥❤♥❤';

export const MULTILINGUAL_LOVE_PHRASES: string[] = [
  'I Love You',
  'Te Amo',
  "Je t'aime",
  'Ich liebe dich',
  'Ti amo',
  'Aishiteru',
  'Saranghae',
  'Main Tumse Pyaar Karta Hoon',
  'Eu te amo',
  'Ya tebya lyublyu',
  'Ana behibek',
  'Wo ai ni',
  'Ik hou van jou',
  'Seni seviyorum',
  'Jag älskar dig',
];

export const MULTILINGUAL_STREAM =
  MULTILINGUAL_LOVE_PHRASES.join(' · ') + ' · ';

export const DECODE_GLYPHS =
  '01♡♥*+#@%&/\\><^~:;A-Z♡LOVE'.replace('-', '');

export const HEART_BURST_CHARS = ['♡', '♥', '❤', '✦', '·'];

export const CHAR_MODE_OPTIONS: {
  id: CharMode;
  label: string;
  preview: string;
  description: string;
}[] = [
  {
    id: 'multilingual',
    label: 'I Love You',
    preview: 'Te Amo · Je t\'aime',
    description: 'Repeating multilingual love phrases flowing across tones',
  },
  {
    id: 'classic',
    label: 'Classic ASCII',
    preview: '.:-=+*#%@$',
    description: 'Full tonal ramp for sharp photographic portraits',
  },
  {
    id: 'hearts',
    label: 'Hearts',
    preview: '· ♡ ♥ ❤',
    description: 'Romantic heart glyphs scaled by brightness',
  },
  {
    id: 'blocks',
    label: 'Dots & Blocks',
    preview: '░▒▓█',
    description: 'Minimalist halftone Unicode density blocks',
  },
  {
    id: 'custom',
    label: 'Custom Text',
    preview: 'Your phrase',
    description: 'Spell out a name, date, or dedication line',
  },
];

export const ANIMATION_OPTIONS: {
  id: AnimationMode;
  label: string;
  description: string;
}[] = [
  { id: 'shimmer', label: 'Shimmer', description: 'Soft twinkling sparkle' },
  { id: 'wave', label: 'Wave', description: 'Diagonal light ripple' },
  { id: 'decode', label: 'Decode', description: 'Matrix character reveal' },
  { id: 'heartbeat', label: 'Heartbeat', description: 'Rhythmic romantic pulse' },
  { id: 'static', label: 'Static', description: 'Still high-contrast frame' },
];

export const POINTER_OPTIONS: {
  id: PointerEffect;
  label: string;
}[] = [
  { id: 'hearts', label: 'Hearts' },
  { id: 'ripple', label: 'Ripple' },
  { id: 'repel', label: 'Repel' },
  { id: 'reveal', label: 'Reveal' },
  { id: 'off', label: 'Off' },
];

export const COLOR_THEMES: ColorTheme[] = [
  {
    id: 'rose',
    label: 'Soft Rose',
    bg: '#09090b',
    fg: [251, 113, 133],
    mid: [225, 29, 72],
    highlight: [255, 228, 232],
    accentHex: '#f43f5e',
    glowRgba: 'rgba(244, 63, 94, 0.22)',
    swatchGradient: 'linear-gradient(135deg, #ffe4e8 0%, #fb7185 45%, #881337 100%)',
  },
  {
    id: 'white',
    label: 'Pure White',
    bg: '#09090b',
    fg: [244, 244, 245],
    mid: [161, 161, 170],
    highlight: [255, 255, 255],
    accentHex: '#e4e4e7',
    glowRgba: 'rgba(255, 255, 255, 0.14)',
    swatchGradient: 'linear-gradient(135deg, #ffffff 0%, #a1a1aa 60%, #27272a 100%)',
  },
  {
    id: 'photo',
    label: 'Photo Color',
    bg: '#09090b',
    fg: [244, 244, 245],
    mid: [180, 180, 190],
    highlight: [255, 255, 255],
    accentHex: '#f43f5e',
    glowRgba: 'rgba(244, 63, 94, 0.18)',
    swatchGradient:
      'conic-gradient(from 45deg, #f43f5e, #fbbf24, #34d399, #38bdf8, #a78bfa, #f43f5e)',
    isPhotoColor: true,
  },
  {
    id: 'gold',
    label: 'Golden Glow',
    bg: '#09090b',
    fg: [251, 191, 36],
    mid: [217, 119, 6],
    highlight: [254, 243, 199],
    accentHex: '#f59e0b',
    glowRgba: 'rgba(245, 158, 11, 0.2)',
    swatchGradient: 'linear-gradient(135deg, #fef3c7 0%, #fbbf24 50%, #78350f 100%)',
  },
  {
    id: 'cyan',
    label: 'Neon Cyan',
    bg: '#09090b',
    fg: [34, 211, 238],
    mid: [8, 145, 178],
    highlight: [207, 250, 254],
    accentHex: '#06b6d4',
    glowRgba: 'rgba(6, 182, 212, 0.2)',
    swatchGradient: 'linear-gradient(135deg, #cffafe 0%, #22d3ee 50%, #164e63 100%)',
  },
  {
    id: 'matrix',
    label: 'Matrix Green',
    bg: '#09090b',
    fg: [74, 222, 128],
    mid: [22, 163, 74],
    highlight: [220, 252, 231],
    accentHex: '#22c55e',
    glowRgba: 'rgba(34, 197, 94, 0.2)',
    swatchGradient: 'linear-gradient(135deg, #dcfce7 0%, #4ade80 50%, #14532d 100%)',
  },
];

export const SAMPLE_PORTRAITS: SamplePortrait[] = [
  {
    id: 'couple',
    label: 'Couple',
    src: '/samples/couple.jpg',
    subtitle: 'Chiaroscuro studio',
    recommendedTheme: 'rose',
    recommendedCaption: 'For My Favorite Person',
  },
  {
    id: 'portrait',
    label: 'Portrait',
    src: '/samples/portrait.jpg',
    subtitle: 'Rembrandt light',
    recommendedTheme: 'white',
    recommendedCaption: 'Always & Forever',
  },
  {
    id: 'rose',
    label: 'Velvet Rose',
    src: '/samples/rose.jpg',
    subtitle: 'Botanical study',
    recommendedTheme: 'photo',
    recommendedCaption: 'In Every Language',
  },
];

export const DEFAULT_SETTINGS: StudioSettings = {
  charMode: 'multilingual',
  customText: 'HAPPY ANNIVERSARY · 2026 · ',
  animationMode: 'heartbeat',
  pointerEffect: 'hearts',
  themeId: 'rose',
  cols: 120,
  contrast: 1.25,
  gamma: 0.95,
  fontSize: 10,
  lineHeight: 1.05,
  invert: false,
  autoContrast: true,
  speed: 1.0,
  isPlaying: true,
  caption: 'For My Favorite Person',
  captionSubtext: 'Made with love, character by character',
  captionFont: 'serif',
};

export function getThemeById(id: ThemeId): ColorTheme {
  return COLOR_THEMES.find((t) => t.id === id) || COLOR_THEMES[0];
}
