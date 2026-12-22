// yt-dlp, the free tool that reads YouTube links. It is not bundled: YouTube changes
// often and an old copy stops working, so the app fetches the official release when the
// user asks for it, checks its published checksum, and refreshes it when a link fails.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, mkdir, readdir, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runMedia, StudyError } from './edit-study.ts';
import { ffmpegBin } from './media-binaries.ts';
import { runtimeProfile } from './runtime-profile.ts';

const RELEASE = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download';
const REFRESH_AFTER_MS = 24 * 60 * 60_000;

export function releaseAsset(platform: NodeJS.Platform = process.platform, arch: string = process.arch): string {
  if (platform === 'win32') return arch === 'arm64' ? 'yt-dlp_arm64.exe' : 'yt-dlp.exe';
  if (platform === 'darwin') return 'yt-dlp_macos';
  return arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux';
}

function managedPath(): string {
  return join(runtimeProfile().rootDir, 'tools', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
}

/** An explicit override first, then the copy this app downloaded. */
export function downloaderPath(): string | null {
  const override = process.env.OPENCHATCUT_YTDLP?.trim();
  if (override) return override;
  return existsSync(managedPath()) ? managedPath() : null;
}

export function checksumFor(sums: string, asset: string): string | null {
  for (const line of sums.split(/\r?\n/)) {
    const [hash, name] = line.trim().split(/\s+/);
    if (name === asset && /^[0-9a-f]{64}$/i.test(hash ?? '')) return hash!.toLowerCase();
  }
  return null;
}

export async function installDownloader(signal: AbortSignal): Promise<void> {
  const asset = releaseAsset();
  const get = async (name: string) => {
    const response = await fetch(`${RELEASE}/${name}`, { signal });
    if (!response.ok) throw new StudyError('Não consegui baixar o leitor de links do YouTube. Confira a internet e tente de novo.');
    return Buffer.from(await response.arrayBuffer());
  };
  const [binary, sums] = await Promise.all([get(asset), get('SHA2-256SUMS')]);
  const expected = checksumFor(sums.toString('utf8'), asset);
  if (!expected || createHash('sha256').update(binary).digest('hex') !== expected) {
    throw new StudyError('O leitor de links do YouTube chegou corrompido. Tente de novo.');
  }
  const target = managedPath();
  await mkdir(join(target, '..'), { recursive: true });
  await writeFile(`${target}.new`, binary);
  await chmod(`${target}.new`, 0o755);
  await rename(`${target}.new`, target);
}

/** Words the user can act on, instead of the tool's own English log. */
export function downloadMessage(log: string): string {
  if (/not a bot/i.test(log)) return 'O YouTube pediu confirmação de que não é um robô. Tente mais tarde ou envie o mp4.';
  if (/private video|members-only|join this channel|confirm your age|age-restricted/i.test(log)) return 'Esse vídeo é privado, só para membros ou tem restrição de idade. Envie o arquivo mp4.';
  if (/unable to connect|timed out|getaddrinfo|name resolution|proxy|network is unreachable/i.test(log)) return 'Não consegui chegar no YouTube. Confira a internet e tente de novo.';
  if (/unavailable|removed/i.test(log)) return 'Esse vídeo não está disponível no YouTube.';
  if (/does not pass filter/i.test(log)) return 'O link é de uma transmissão ao vivo ou de um vídeo com mais de 3 horas.';
  return 'Não consegui ler esse link do YouTube. Tente de novo ou envie o arquivo mp4.';
}

export async function downloadVideo(url: string, dir: string, signal: AbortSignal, onProgress: (ratio: number) => void): Promise<{ file: string; title: string }> {
  const attempt = async () => {
    const tool = downloaderPath();
    if (!tool) throw new StudyError('Falta o leitor de links do YouTube.');
    const args = [
      '--ignore-config', '--no-playlist', '--no-warnings', '--newline', '--progress', '--no-simulate', '--print', 'title',
      // Small copy: cuts, colour and rhythm do not need more than 480p.
      '-f', 'bv*[height<=480][ext=mp4]+ba[ext=m4a]/b[height<=480]/bv*[height<=480]+ba/b', '--merge-output-format', 'mp4',
      '--match-filter', '!is_live & duration<?10800', '--ffmpeg-location', ffmpegBin(),
      // YouTube needs a JavaScript runtime; in the desktop app execPath is Electron, not Node.
      ...(process.versions.electron ? [] : ['--js-runtimes', `node:${process.execPath}`]),
      '-o', join(dir, 'video.%(ext)s'), '--', url,
    ];
    let title = '';
    const { stdout } = await runMedia(tool, args, signal, undefined, (line) => {
      const percent = /\[download\]\s+([\d.]+)%/.exec(line)?.[1];
      if (percent) onProgress(Number(percent) / 100);
      else if (!title && line.trim() && !line.startsWith('[')) title = line.trim();
    });
    const file = (await readdir(dir)).find((name) => /^video\.(mp4|mkv|webm|mov)$/.test(name));
    if (!file) throw new Error(stdout.toString('utf8') || 'does not pass filter');
    return { file: join(dir, file), title: title || 'Vídeo do YouTube' };
  };
  try {
    return await attempt();
  } catch (error) {
    if (signal.aborted || error instanceof StudyError) throw error;
    const age = await stat(managedPath()).then((s) => Date.now() - s.mtimeMs, () => 0);
    if (!process.env.OPENCHATCUT_YTDLP && age > REFRESH_AFTER_MS) {
      await installDownloader(signal);
      return attempt().catch((again: Error) => { throw signal.aborted ? again : new StudyError(downloadMessage(again.message)); });
    }
    throw new StudyError(downloadMessage(error instanceof Error ? error.message : String(error)));
  }
}
