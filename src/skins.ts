// Skinning engine: skin = a set of design token values. The tokens of theme.ts are all
// var(--cc-*) indirect reference, the true value is the SKINS registry here; when booting, initSkins() puts all
// The skin is generated into a <style> and injected into the head, switch = change an attribute of <html data-cc-skin>,
// Hundreds of inline styles with zero changes and zero re-rendering. Persistence localStorage('cc.skin').
// Security boundary (audited): The theme token is not consumed in synthesis/GL/canvas, and export and burning are not affected by the skin;
// Full position without hex splicing (`${theme.x}22`) and SVG attribute bit (fill= attribute does not parse var).
// Translucent "ink" (--cc-ink-rgb) and accent glow (--cc-accent-rgb) with R,G,B bare triples
// Stored for use by rgba(var(--cc-ink-rgb), α) of index.css - white ink for dark skin and black ink for light skin.

export interface SkinTokens {
  bg: string;          // Editor void/timeline bottom
  inset: string;       // Inner groove (input well, bottom one level deeper)
  panel: string;       // Bottom of panel
  panelAlt: string;    // Card/Elastic Layer/Suspended Bottom
  hover: string;       // Row hover / activate fill
  border: string;
  borderLight: string;
  text: string;
  textMuted: string;   // Secondary text (lighter than text, brighter than dim)
  textDim: string;
  textStrong: string;  // Hover to highlight text (dark skin #fff, light skin almost black)
  accent: string;
  accentDeep: string;  // accent press / bottom of main button (#c45c26 file)
  accentRgb: string;   // "R,G,B" for glow rgba()
  /** Text color on accent filling: white text on dark skin; pastel accent (mocha peach/arctic ice blue)
   * The contrast of white characters is only ~2:1, and dark characters must be used (≥4.5:1, which has been asserted skin by skin). */
  onAccent: string;
  inkRgb: string;      // "R,G,B" translucent ink base color (dark skin 255,255,255)
  shadowRgb: string;   // "R,G,B" floating layer shadow/mask base color
  colorScheme: 'dark' | 'light';
  gold: string;
  select: string;
  success: string;
  danger: string;
  tlTrack: string;
  tlSidePanel: string;
  trackVideo: string;
  trackAudioA1: string;
  trackAudioA2: string;
  trackCaption: string;
  clipVideo: string;
  clipAudio: string;
  clipMg: string;
  clipText: string;
}

export interface SkinDef {
  id: string;
  nameZh: string;
  tokens: SkinTokens;
}

// Graphite = default skin (consistent with the look and feel before the skin-changing system was implemented).
// Neutral graphite panels framed by a near-black gutter (the look every pro NLE
// uses) with one flat blue accent, the dark-surface sibling of the system's blue.
const GRAPHITE: SkinTokens = {
  bg: '#0b0b0c', inset: '#121214', panel: '#19191b', panelAlt: '#222225', hover: '#2c2c30',
  border: '#2c2c30', borderLight: '#424248',
  text: '#e9e9ec', textMuted: '#b3b3ba', textDim: '#8a8a93', textStrong: '#ffffff',
  accent: '#4f7df0', accentDeep: '#3c66d6', accentRgb: '79,125,240', onAccent: '#ffffff',
  inkRgb: '255,255,255', shadowRgb: '0,0,0', colorScheme: 'dark',
  gold: '#e9c45c', select: '#38bdf8', success: '#3db57f', danger: '#ec6a5e',
  tlTrack: '#141416', tlSidePanel: '#19191b',
  trackVideo: '#4f74e0', trackAudioA1: '#e0973c', trackAudioA2: '#38a878', trackCaption: '#a46ad2',
  clipVideo: '#3a6fbf', clipAudio: '#2c8a68', clipMg: '#a9527e', clipText: '#b5862f',
};

// Color source (the user named the GitHub theme, the value is the official color palette, MIT):
// Mocha/Latte = Catppuccin(github.com/catppuccin/palette,palette.json check),
// Arctic = Nord(nordtheme.com), Tokyo Night = Tokyo Night. Graphite/Jet Black = homemade dark color.
// Discipline (impeccable colorize): Only official neutral gradients are used for surface elevation; track/fragment/select/
// success is **semantic color**, unified across skins (inherited from graphite); text comparison text/panel ≥ 7,
// textDim/panel ≥ 4.5, onAccent/accent ≥ 4.5 (script skin-by-skin assertion, individual official grayscale
// Fine-tune L to meet the standard). Pastel accent skin (Mocha/Arctic/Tokyo Night/Latte) onAccent uses dark fonts.
export const SKINS: readonly SkinDef[] = [
  { id: 'graphite', nameZh: '石墨', tokens: GRAPHITE },
  {
    id: 'midnight', nameZh: '墨黑',
    tokens: {
      ...GRAPHITE,
      bg: '#000000', inset: '#070707', panel: '#0b0b0b', panelAlt: '#161616', hover: '#212121',
      border: '#282828', borderLight: '#3d3d3d',
      text: '#e6e6e6', textMuted: '#ababab', textDim: '#7d7d7d',
      tlTrack: '#131417', tlSidePanel: '#0e0f11',
    },
  },
  // Catppuccin Mocha:crust/mantle/base/surface level,accent = peach color (warm tone)
  {
    id: 'mocha', nameZh: '摩卡',
    tokens: {
      ...GRAPHITE,
      bg: '#11111b', inset: '#181825', panel: '#1e1e2e', panelAlt: '#313244', hover: '#45475a',
      border: '#45475a', borderLight: '#585b70',
      text: '#cdd6f4', textMuted: '#a6adc8', textDim: '#868ba4', textStrong: '#ffffff',
      accent: '#fab387', accentDeep: '#dc976b', accentRgb: '250,179,135', onAccent: '#11111b',
      gold: '#f9e2af', select: '#89b4fa', success: '#a6e3a1', danger: '#f38ba8',
      tlTrack: '#242436', tlSidePanel: '#1b1b2c',
    },
  },
  // Nord: polar night level, accent = frost ice blue
  {
    id: 'nord', nameZh: '北极',
    tokens: {
      ...GRAPHITE,
      bg: '#252b37', inset: '#2a2f3b', panel: '#2e3440', panelAlt: '#3b4252', hover: '#434c5e',
      border: '#4c566a', borderLight: '#626d81',
      text: '#eceff4', textMuted: '#d8dee9', textDim: '#919cb3', textStrong: '#ffffff',
      accent: '#88c0d0', accentDeep: '#5e81ac', accentRgb: '136,192,208', onAccent: '#2e3440',
      gold: '#ebcb8b', select: '#81a1c1', success: '#a3be8c', danger: '#ef9aa2',
      tlTrack: '#3d4557', tlSidePanel: '#303745',
    },
  },
  // Tokyo Night:night level (storm as card surface), accent = logo blue
  {
    id: 'tokyo', nameZh: '东京夜',
    tokens: {
      ...GRAPHITE,
      bg: '#16161e', inset: '#1a1a22', panel: '#1a1b26', panelAlt: '#24283b', hover: '#292e42',
      border: '#3b4261', borderLight: '#545c7e',
      text: '#c0caf5', textMuted: '#a9b1d6', textDim: '#7f86af', textStrong: '#ffffff',
      accent: '#7aa2f7', accentDeep: '#3d59a1', accentRgb: '122,162,247', onAccent: '#16161e',
      gold: '#e0af68', select: '#7dcfff', success: '#9ece6a', danger: '#f7768e',
      tlTrack: '#1f202e', tlSidePanel: '#1c1d2a',
    },
  },
  // Catppuccin Latte: official light color (blue-gray neutral, non-cream beige), accent = peach orange
  {
    id: 'latte', nameZh: '拿铁(浅色)',
    tokens: {
      ...GRAPHITE,
      bg: '#dce0e8', inset: '#d3d7df', panel: '#eff1f5', panelAlt: '#e6e9ef', hover: '#d8dce4',
      // Under light color, 0.5px thin lines need to be deeper to be readable: border=surface2, borderLight=overlay1 (official level)
      border: '#acb0be', borderLight: '#8c8fa1',
      text: '#4c4f69', textMuted: '#5c5f77', textDim: '#62657b', textStrong: '#282a42',
      accent: '#fe640b', accentDeep: '#e54c00', accentRgb: '254,100,11', onAccent: '#282a42',
      inkRgb: '40,42,66', colorScheme: 'light',
      gold: '#df8e1d', select: '#1e66f5', success: '#40a02b', danger: '#b00020',
      tlTrack: '#d8dde8', tlSidePanel: '#e3e7ef',
    },
  },
];

// The editor is always dark, like every other video editor; its skin picker only
// offers these.
export const EDITOR_SKINS: readonly SkinDef[] = SKINS.filter((s) => s.tokens.colorScheme === 'dark');

// ── System modes ──
// Everything outside the editor (home, scripts, production) has its own light
// and dark mode: paper, ballpoint blue and sticky-note yellow. The dark one is a
// soft slate, deliberately not the editor's near-black.
export type SystemMode = 'claro' | 'escuro';
export const SYSTEM_MODES: readonly (SkinDef & { id: SystemMode })[] = [
  {
    id: 'claro', nameZh: '浅色',
    tokens: {
      ...GRAPHITE,
      bg: '#f3f5f7', inset: '#f3f5f7', panel: '#ffffff', panelAlt: '#edf0f3', hover: '#e3e8ed',
      border: '#d5dce3', borderLight: '#a9b4bf',
      text: '#29323a', textMuted: '#4a5661', textDim: '#626e79', textStrong: '#151b21',
      accent: '#2456c7', accentDeep: '#1b44a3', accentRgb: '36,86,199', onAccent: '#ffffff',
      inkRgb: '21,27,33', shadowRgb: '38,52,70', colorScheme: 'light',
      gold: '#ffd35c', select: '#2456c7', success: '#1d7f53', danger: '#c0352a',
      tlTrack: '#e3e8ed', tlSidePanel: '#edf0f3',
    },
  },
  {
    id: 'escuro', nameZh: '深色',
    tokens: {
      ...GRAPHITE,
      bg: '#272b30', inset: '#22262a', panel: '#31363c', panelAlt: '#3b4148', hover: '#474e56',
      border: '#474e56', borderLight: '#69727c',
      text: '#eceef0', textMuted: '#c5cbd1', textDim: '#a8b0b8', textStrong: '#ffffff',
      accent: '#8fb4ff', accentDeep: '#6f9af2', accentRgb: '143,180,255', onAccent: '#132040',
      shadowRgb: '10,13,17',
      gold: '#ffd35c', select: '#8fb4ff', success: '#6cc79b', danger: '#ff9187',
      tlTrack: '#22262a', tlSidePanel: '#31363c',
    },
  },
];

const STORAGE_KEY = 'cc.skin';
const MODE_KEY = 'cc.mode';
export const DEFAULT_SKIN = 'graphite';

const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

function skinBlock(tokens: SkinTokens): string {
  return (Object.entries(tokens) as [string, string][])
    .map(([name, value]) => `  --cc-${kebab(name)}: ${value};`)
    .join('\n');
}

/** CSS text of all skins::root = default skin, the rest are covered by data-cc-skin.*/
export function buildSkinsCss(): string {
  const base = SKINS.find((s) => s.id === DEFAULT_SKIN) ?? SKINS[0];
  const overrides = [...SKINS, ...SYSTEM_MODES].filter((s) => s.id !== base.id)
    .map((s) => `html[data-cc-skin='${s.id}'] {\n${skinBlock(s.tokens)}\n}`)
    .join('\n');
  return `:root {\n${skinBlock(base.tokens)}\n}\n${overrides}\n` +
    // The body follows the skin background color + the color direction of the native control (the select/scroll bar goes light under light skin)
    'body { background: var(--cc-bg); color-scheme: var(--cc-color-scheme); }\n';
}

export function getSkin(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && EDITOR_SKINS.some((s) => s.id === saved)) return saved;
  } catch { /* If storage is not available, use the default*/ }
  return DEFAULT_SKIN;
}

/** Until the user picks a mode, follow the computer's own setting. */
export function getSystemMode(): SystemMode {
  try {
    const saved = localStorage.getItem(MODE_KEY);
    if (saved === 'claro' || saved === 'escuro') return saved;
  } catch { /* If storage is not available, follow the computer*/ }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'escuro' : 'claro';
}

export type Surface = 'system' | 'editor';

/** Paints the screen being shown: the editor with its dark skin, the rest with the system mode. */
export function applySurface(surface: Surface): void {
  const root = document.documentElement;
  root.dataset.ccSurface = surface;
  const id = surface === 'system' ? getSystemMode() : getSkin();
  if (id === DEFAULT_SKIN) delete root.dataset.ccSkin;
  else root.dataset.ccSkin = id;
}

export function applySkin(id: string): void {
  const skin = EDITOR_SKINS.some((s) => s.id === id) ? id : DEFAULT_SKIN;
  try { localStorage.setItem(STORAGE_KEY, skin); } catch { /* neglect*/ }
  applySurface('editor');
}

export function applySystemMode(mode: SystemMode): void {
  try { localStorage.setItem(MODE_KEY, mode); } catch { /* neglect*/ }
  applySurface('system');
}

/** Boot injection (main.tsx rendering pre-tuning): Create a style sheet + apply persistent skin to avoid flashing default colors.*/
export function initSkins(): void {
  if (!document.getElementById('cc-skins')) {
    const style = document.createElement('style');
    style.id = 'cc-skins';
    style.textContent = buildSkinsCss();
    document.head.appendChild(style);
  }
  const isEditor = window.location.hash.startsWith('#/editor/')
    || new URLSearchParams(window.location.search).has('transcript-window');
  applySurface(isEditor ? 'editor' : 'system');
}
