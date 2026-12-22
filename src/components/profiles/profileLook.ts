import { fontFamilyCss } from '../../fonts/googleFontCatalog';

const HEX = /#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi;
const FALLBACK = ['#dfe5ea', '#29323a'];

/** The palette is free text; its hex codes are what the cover and swatches show. */
export function paletteOf(colors: string): string[] {
  return [...colors.matchAll(HEX)].map(([hex]) => hex.length === 4
    ? '#' + [...hex.slice(1)].map((c) => c + c).join('').toLowerCase()
    : hex.toLowerCase());
}

/** Replaces, adds or removes one colour without touching the rest of the text. */
export function withColor(colors: string, index: number, hex: string | null): string {
  let i = -1;
  if (index >= paletteOf(colors).length) return hex ? [colors.trim().replace(/,$/, ''), hex].filter(Boolean).join(', ') : colors;
  const next = colors.replace(HEX, (found) => (++i === index ? hex ?? '\0' : found));
  return hex ? next : next.replace(/\s*,?\s*\0/, '').replace(/^\s*,\s*/, '').trim();
}

function luminance(hex: string): number {
  const f = (i: number) => {
    const x = parseInt(hex.slice(i, i + 2), 16) / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(1) + 0.7152 * f(3) + 0.0722 * f(5);
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Cover: first colour as background, the most readable colour of the palette as text. */
export function coverOf(colors: string): { background: string; text: string; chips: string[] } {
  const palette = paletteOf(colors);
  const background = palette[0] ?? FALLBACK[0]!;
  const best = palette.slice(1).sort((a, b) => contrast(b, background) - contrast(a, background))[0];
  const text = best && contrast(best, background) >= 4.5
    ? best
    : contrast('#ffffff', background) >= contrast('#161c22', background) ? '#ffffff' : '#161c22';
  return { background, text, chips: palette.slice(1, 6) };
}

export function coverFont(font: string): string {
  return font.trim() ? fontFamilyCss(font.trim(), 'var(--occ-sans)') : 'var(--occ-sans)';
}
