// What a reference video's editing measures as. Pure: shared by the server that
// measures and the browser that explains, stores and combines the numbers.

export interface ScenePoint { timeMs: number; score: number }
export interface TimeSpan { startMs: number; endMs: number }

export interface EditMeasures {
  /** Length that was analyzed (long videos are capped, see totalMs). */
  durationMs: number;
  totalMs: number;
  width: number;
  height: number;
  cuts: number;
  cutsPerMinute: number;
  avgShotMs: number;
  medianShotMs: number;
  shortestShotMs: number;
  longestShotMs: number;
  /** Average shot in the first 30 s, where most channels cut faster. */
  openingShotMs: number;
  /** Cuts per minute in ten equal slices of the video. */
  pace: number[];
  fadesToBlack: number;
  hasAudio: boolean;
  /** 0..1 of the time without sound. */
  silenceShare: number | null;
  loudnessLufs: number | null;
  loudnessRange: number | null;
  /** 0..100. */
  brightness: number;
  saturation: number;
  /** Dominant colours, most present first. */
  palette: string[];
}

export interface FrameSheet { label: string; base64: string }
export interface EditStudyResult { title: string; url?: string; measures: EditMeasures; sheets: FrameSheet[] }

export type EditStudyPhase = 'queued' | 'downloading' | 'cuts' | 'sound' | 'frames' | 'done' | 'failed' | 'cancelled';
export interface EditStudyJob { id: string; phase: EditStudyPhase; progress: number; error?: string; result?: EditStudyResult }

/** Longest stretch analyzed; the start of a video already shows how it is edited. */
export const STUDY_LIMIT_MS = 30 * 60_000;
const MIN_SHOT_MS = 200;
const OPENING_MS = 30_000;

/** The canonical watch URL for any YouTube link, or null for anything else. */
export function youtubeUrl(input: string): string | null {
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`); } catch { return null; }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = url.pathname.slice(1).split('/')[0] ?? null;
  else if (host === 'youtube.com') {
    const [, kind, value] = url.pathname.split('/');
    id = kind === 'watch' ? url.searchParams.get('v') : kind === 'shorts' || kind === 'live' || kind === 'embed' ? value ?? null : null;
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? `https://www.youtube.com/watch?v=${id}` : null;
}

const NEIGHBOUR_MS = 1_000;

/**
 * Picks the cuts out of frame-to-frame change scores. A fixed threshold misses cuts
 * between dark shots and invents them in shaky ones, so a frame counts when it changes
 * far more than the frames around it.
 */
export function cutPoints(scores: readonly ScenePoint[]): ScenePoint[] {
  let from = 0;
  let to = 0;
  return scores.filter((point, i) => {
    while (scores[from]!.timeMs < point.timeMs - NEIGHBOUR_MS) from += 1;
    while (to < scores.length && scores[to]!.timeMs <= point.timeMs + NEIGHBOUR_MS) to += 1;
    if (point.score < 0.05) return false;
    const usual = median([...scores.slice(from, i), ...scores.slice(i + 1, to)].map((p) => p.score));
    return point.score >= Math.max(usual * 4 + 0.015, Math.min(0.3, usual * 8));
  });
}

/** Keeps the strongest change of each burst so a flash or a fast wipe counts once. */
export function cutTimes(points: readonly ScenePoint[], durationMs: number): number[] {
  const kept: ScenePoint[] = [];
  for (const point of [...points].sort((a, b) => a.timeMs - b.timeMs)) {
    if (point.timeMs < MIN_SHOT_MS || point.timeMs > durationMs - MIN_SHOT_MS) continue;
    const last = kept[kept.length - 1];
    if (!last || point.timeMs - last.timeMs >= MIN_SHOT_MS) kept.push(point);
    else if (point.score > last.score) kept[kept.length - 1] = point;
  }
  return kept.map((point) => point.timeMs);
}

export function shotLengths(cuts: readonly number[], durationMs: number): number[] {
  const edges = [0, ...cuts, durationMs];
  return edges.slice(1).map((edge, i) => edge - edges[i]!);
}

export function median(values: readonly number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export function cutMeasures(cuts: readonly number[], durationMs: number) {
  const shots = shotLengths(cuts, durationMs);
  const minutes = durationMs / 60_000;
  const slice = durationMs / 10;
  const opening = Math.min(OPENING_MS, durationMs);
  return {
    cuts: cuts.length,
    cutsPerMinute: round(cuts.length / minutes, 1),
    avgShotMs: Math.round(durationMs / shots.length),
    medianShotMs: Math.round(median(shots)),
    shortestShotMs: Math.min(...shots),
    longestShotMs: Math.max(...shots),
    openingShotMs: Math.round(opening / (cuts.filter((t) => t < opening).length + 1)),
    pace: Array.from({ length: 10 }, (_, i) => round(
      cuts.filter((t) => t >= i * slice && t < (i + 1) * slice).length / (slice / 60_000), 1,
    )),
  };
}

export function spansShare(spans: readonly TimeSpan[], durationMs: number): number {
  return round(Math.min(1, spans.reduce((sum, s) => sum + Math.max(0, s.endMs - s.startMs), 0) / durationMs), 3);
}

/** Groups RGB pixels into coarse buckets; returns the averages of the fullest, distinct ones. */
export function colorsOf(rgb: Uint8Array): Pick<EditMeasures, 'brightness' | 'saturation' | 'palette'> {
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  let light = 0; let saturation = 0; let count = 0;
  for (let i = 0; i + 2 < rgb.length; i += 3) {
    const r = rgb[i]!; const g = rgb[i + 1]!; const b = rgb[i + 2]!;
    const max = Math.max(r, g, b); const min = Math.min(r, g, b);
    light += 0.2126 * r + 0.7152 * g + 0.0722 * b;
    saturation += max ? (max - min) / max : 0;
    count += 1;
    const key = (r >> 5) << 6 | (g >> 5) << 3 | b >> 5;
    const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    bucket.n += 1; bucket.r += r; bucket.g += g; bucket.b += b;
    buckets.set(key, bucket);
  }
  const picked: Array<[number, number, number]> = [];
  for (const { n, r, g, b } of [...buckets.values()].sort((a, c) => c.n - a.n)) {
    const color: [number, number, number] = [r / n, g / n, b / n];
    if (picked.every((p) => Math.hypot(p[0] - color[0], p[1] - color[1], p[2] - color[2]) > 60)) picked.push(color);
    if (picked.length === 5) break;
  }
  const hex = (v: number) => Math.round(v).toString(16).padStart(2, '0');
  return {
    brightness: count ? Math.round(light / count / 2.55) : 0,
    saturation: count ? Math.round((saturation / count) * 100) : 0,
    palette: picked.map((c) => `#${c.map(hex).join('')}`),
  };
}

function round(value: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}
