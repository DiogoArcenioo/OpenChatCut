// Measures how a reference video is edited: cuts, rhythm, sound and colour, plus a
// few frame sheets for the AI to look at. The video itself is never kept.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  STUDY_LIMIT_MS, colorsOf, cutMeasures, cutPoints, cutTimes, spansShare,
  type EditMeasures, type EditStudyPhase, type EditStudyResult, type TimeSpan,
} from '../shared/edit-study.ts';
import { parseSceneMetadata } from '../src/scene-detection/detect.ts';
import { formatTimeLabel, tileContactSheet } from './frame-grid.ts';
import { ffmpegBin, ffprobeBin } from './media-binaries.ts';
import { ffmpegThreadArgs, spawnMediaProcess } from './media-process.ts';
import { parseProgressTimeMs } from './plugins/scene-detection.ts';

const SCAN_FPS = 12;
const PALETTE_FRAMES = 60;
const TIMEOUT_MS = 30 * 60_000;

export interface MediaRun { stdout: Buffer; stderr: string }

export function runMedia(
  command: string, args: string[], signal: AbortSignal,
  onLine?: (line: string) => void, onOutput?: (line: string) => void,
): Promise<MediaRun> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(abortError()); return; }
    const child = spawnMediaProcess(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    let stderr = '';
    const lineReader = (receive: (line: string) => void) => {
      let pending = '';
      return (chunk: Buffer) => {
        pending += String(chunk);
        const lines = pending.split(/\r?\n/);
        pending = lines.pop() ?? '';
        lines.forEach(receive);
      };
    };
    const stop = () => child.kill('SIGKILL');
    const timer = setTimeout(stop, TIMEOUT_MS);
    signal.addEventListener('abort', stop, { once: true });
    const settle = (work: () => void) => { clearTimeout(timer); signal.removeEventListener('abort', stop); work(); };
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => { stderr += String(chunk); });
    if (onLine) child.stderr.on('data', lineReader(onLine));
    if (onOutput) child.stdout.on('data', lineReader(onOutput));
    child.on('error', (error) => settle(() => reject(error)));
    child.on('close', (code) => settle(() => {
      if (signal.aborted) reject(abortError());
      else if (code === 0) resolve({ stdout: Buffer.concat(out), stderr });
      else reject(new Error(stderr.trim().slice(-400) || `exit ${code}`));
    }));
  });
}

export function abortError(): Error {
  return Object.assign(new Error('cancelled'), { name: 'AbortError' });
}

export class StudyError extends Error {}

export function parseSilence(log: string, durationMs: number): TimeSpan[] {
  const spans: TimeSpan[] = [];
  let start: number | null = null;
  for (const [, kind, value] of log.matchAll(/silence_(start|end): (-?[\d.]+)/g)) {
    const ms = Math.max(0, Number(value) * 1000);
    if (kind === 'start') start = ms;
    else if (start !== null) { spans.push({ startMs: start, endMs: ms }); start = null; }
  }
  if (start !== null) spans.push({ startMs: start, endMs: durationMs });
  return spans;
}

export function parseLoudness(log: string): { lufs: number | null; range: number | null } {
  const summary = log.slice(log.lastIndexOf('Summary:'));
  const read = (pattern: RegExp) => { const n = Number(pattern.exec(summary)?.[1]); return Number.isFinite(n) ? n : null; };
  const lufs = read(/\bI:\s+(-?[\d.]+) LUFS/);
  return { lufs: lufs !== null && lufs > -70 ? lufs : null, range: read(/\bLRA:\s+([\d.]+) LU/) };
}

/** Twelve moments each: the opening, the whole video, and the liveliest six seconds. */
export function sheetTimes(cuts: readonly number[], durationMs: number): Array<{ label: string; times: number[] }> {
  const spread = (from: number, span: number) => Array.from({ length: 12 }, (_, i) => Math.round(from + ((i + 0.5) / 12) * span));
  const burst = Math.min(6_000, durationMs);
  const inside = (from: number) => cuts.filter((t) => t >= from && t < from + burst).length;
  const from = cuts.reduce((best, t) => {
    const start = Math.min(Math.max(0, t - 500), durationMs - burst);
    return inside(start) > inside(best) ? start : best;
  }, Math.max(0, durationMs / 2 - burst / 2));
  return [
    { label: 'Abertura', times: spread(0, Math.min(30_000, durationMs)) },
    { label: 'Vídeo inteiro', times: spread(0, durationMs) },
    { label: 'Trecho mais agitado', times: spread(from, burst) },
  ];
}

async function probe(file: string, signal: AbortSignal) {
  const { stdout } = await runMedia(ffprobeBin(), [
    '-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', file,
  ], signal);
  const info = JSON.parse(stdout.toString('utf8')) as { format?: { duration?: string }; streams?: Array<{ codec_type?: string; width?: number; height?: number }> };
  const video = info.streams?.find((s) => s.codec_type === 'video');
  const totalMs = Math.round(Number(info.format?.duration) * 1000);
  if (!video || !Number.isFinite(totalMs)) throw new StudyError('Esse arquivo não tem vídeo.');
  if (totalMs < 5_000) throw new StudyError('O vídeo é curto demais para mostrar um estilo. Use um com pelo menos 5 segundos.');
  return { totalMs, width: video.width ?? 0, height: video.height ?? 0, hasAudio: !!info.streams?.some((s) => s.codec_type === 'audio') };
}

export async function studyVideo(
  file: string,
  signal: AbortSignal,
  onPhase: (phase: EditStudyPhase, progress: number) => void,
): Promise<Pick<EditStudyResult, 'measures' | 'sheets'>> {
  const info = await probe(file, signal);
  const durationMs = Math.min(info.totalMs, STUDY_LIMIT_MS);
  const window = ['-t', String(durationMs / 1000)];
  const quiet = ['-nostdin', '-hide_banner', '-nostats'];

  onPhase('cuts', 0);
  const scan = await runMedia(ffmpegBin(), [
    ...quiet, ...ffmpegThreadArgs(), ...window, '-i', file, '-an', '-sn', '-progress', 'pipe:2', '-stats_period', '0.5',
    '-filter_complex', `[0:v:0]fps=${SCAN_FPS},scale=240:-2:flags=fast_bilinear,blackdetect=d=0.15:pix_th=0.08,split=2[scan][clock];[scan]select='gte(scene,0)',metadata=print:file=-[hits]`,
    '-map', '[hits]', '-f', 'null', '-', '-map', '[clock]', '-f', 'null', '-',
  ], signal, (line) => {
    const ms = parseProgressTimeMs(line.trim());
    if (ms !== null) onPhase('cuts', Math.min(1, ms / durationMs));
  });
  const cuts = cutTimes(cutPoints(parseSceneMetadata(scan.stdout.toString('utf8'))), durationMs);
  const fadesToBlack = [...scan.stderr.matchAll(/black_start:([\d.]+)/g)].filter(([, t]) => Number(t) > 0.5).length;

  onPhase('sound', 0);
  let silenceShare: number | null = null;
  let loudness: ReturnType<typeof parseLoudness> = { lufs: null, range: null };
  if (info.hasAudio) {
    const { stderr } = await runMedia(ffmpegBin(), [
      ...quiet, ...window, '-i', file, '-vn', '-sn', '-af', 'silencedetect=noise=-38dB:d=0.35,ebur128=framelog=quiet', '-f', 'null', '-',
    ], signal);
    silenceShare = spansShare(parseSilence(stderr, durationMs), durationMs);
    loudness = parseLoudness(stderr);
  }

  onPhase('frames', 0);
  const colors = await runMedia(ffmpegBin(), [
    ...quiet, '-loglevel', 'error', '-skip_frame', 'nokey', ...window, '-i', file, '-an', '-sn',
    '-vf', `fps=${(PALETTE_FRAMES / (durationMs / 1000)).toFixed(5)},scale=32:18`, '-frames:v', String(PALETTE_FRAMES), '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-',
  ], signal);
  const work = await mkdtemp(join(tmpdir(), 'occ-study-frames-'));
  try {
    const plan = sheetTimes(cuts, durationMs);
    const sheets: EditStudyResult['sheets'] = [];
    for (const [s, sheet] of plan.entries()) {
      const cells: Array<{ jpeg: Buffer; label: string }> = [];
      for (const [i, time] of sheet.times.entries()) {
        const out = join(work, `${s}-${i}.jpg`);
        await runMedia(ffmpegBin(), [...quiet, '-loglevel', 'error', '-y', '-ss', String(time / 1000), '-i', file, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '4', out], signal);
        const jpeg = await readFile(out).catch(() => null);
        if (jpeg) cells.push({ jpeg, label: formatTimeLabel(time) });
        onPhase('frames', (s * 12 + i + 1) / (plan.length * 12));
      }
      if (cells.length) sheets.push({ label: sheet.label, base64: (await tileContactSheet(cells, { cellWidth: 300, cols: 4, quality: 6 })).toString('base64') });
    }
    const measures: EditMeasures = {
      durationMs, totalMs: info.totalMs, width: info.width, height: info.height,
      ...cutMeasures(cuts, durationMs), fadesToBlack,
      hasAudio: info.hasAudio, silenceShare, loudnessLufs: loudness.lufs, loudnessRange: loudness.range,
      ...colorsOf(colors.stdout),
    };
    return { measures, sheets };
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}
