// /api/edit-study — studies the editing of a reference video (an uploaded file or a
// YouTube link). Videos live in a temporary folder only while they are being measured.
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Plugin } from 'vite';
import { youtubeUrl, type EditStudyJob } from '../../shared/edit-study.ts';
import { abortError, StudyError, studyVideo } from '../edit-study.ts';
import { downloaderPath, downloadVideo, installDownloader } from '../video-downloader.ts';

const MAX_FILE_BYTES = 4 * 1024 ** 3;
const KEEP_MS = 30 * 60_000;

interface LiveJob extends EditStudyJob { controller: AbortController; endedAt?: number }
const jobs = new Map<string, LiveJob>();

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function view({ id, phase, progress, error, result }: LiveJob): EditStudyJob {
  return { id, phase, progress, error, result };
}

function start(work: (job: LiveJob, dir: string) => Promise<EditStudyJob['result']>, dir: string): LiveJob {
  for (const [id, job] of jobs) if (job.endedAt && Date.now() - job.endedAt > KEEP_MS) jobs.delete(id);
  const job: LiveJob = { id: randomUUID(), phase: 'queued', progress: 0, controller: new AbortController() };
  jobs.set(job.id, job);
  void work(job, dir).then(
    (result) => { job.result = result; job.phase = 'done'; job.progress = 1; },
    (error: unknown) => {
      job.phase = job.controller.signal.aborted ? 'cancelled' : 'failed';
      if (error instanceof StudyError) job.error = error.message;
      else {
        console.error('[edit-study]', error);
        job.error = 'Não consegui analisar esse vídeo. Tente outro arquivo.';
      }
    },
  ).finally(() => {
    job.endedAt = Date.now();
    void rm(dir, { recursive: true, force: true }).catch(() => undefined);
  });
  return job;
}

const measure = (job: LiveJob, file: string) => studyVideo(file, job.controller.signal, (phase, progress) => {
  if (!job.controller.signal.aborted) { job.phase = phase; job.progress = progress; }
});

async function receiveFile(req: IncomingMessage, file: string): Promise<void> {
  let size = 0;
  const guard = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length;
      if (size > MAX_FILE_BYTES) done(new StudyError('O arquivo passa de 4 GB. Envie uma versão menor.'));
      else done(null, chunk);
    },
  });
  await pipeline(req, guard, createWriteStream(file));
  if (!size) throw new StudyError('O arquivo chegou vazio.');
}

async function readBody(req: IncomingMessage): Promise<{ url?: unknown; installReader?: unknown }> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 8_192) throw new StudyError('Pedido inválido.');
    chunks.push(chunk as Buffer);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as { url?: unknown }; } catch { throw new StudyError('Pedido inválido.'); }
}

async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://local');
  const [kind, id] = url.pathname.split('/').filter(Boolean);
  if (kind === 'file' && req.method === 'POST') {
    const title = (url.searchParams.get('name') ?? 'Vídeo').replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, 200);
    const dir = await mkdtemp(join(tmpdir(), 'occ-study-'));
    const file = join(dir, 'upload');
    try { await receiveFile(req, file); } catch (error) { await rm(dir, { recursive: true, force: true }); throw error; }
    send(res, 202, view(start(async (job) => ({ title, ...await measure(job, file) }), dir)));
    return;
  }
  if (kind === 'link' && req.method === 'POST') {
    const body = await readBody(req);
    const link = youtubeUrl(typeof body.url === 'string' ? body.url : '');
    if (!link) throw new StudyError('Esse link não é de um vídeo do YouTube.');
    if (!downloaderPath() && body.installReader !== true) { send(res, 409, { needsReader: true }); return; }
    const dir = await mkdtemp(join(tmpdir(), 'occ-study-'));
    send(res, 202, view(start(async (job) => {
      job.phase = 'downloading';
      const { signal } = job.controller;
      if (!downloaderPath()) await installDownloader(signal);
      const video = await downloadVideo(link, dir, signal, (ratio) => { job.progress = ratio; });
      if (signal.aborted) throw abortError();
      return { title: video.title.slice(0, 200), url: link, ...await measure(job, video.file) };
    }, dir)));
    return;
  }
  const job = kind === 'jobs' && id ? jobs.get(id) : undefined;
  if (job && req.method === 'GET') { send(res, 200, view(job)); return; }
  if (job && req.method === 'DELETE') { job.controller.abort(); send(res, 200, { ok: true }); return; }
  send(res, 404, { error: 'Análise não encontrada. Comece de novo.' });
}

export function editStudyPlugin(): Plugin {
  return {
    name: 'openchatcut-edit-study',
    configureServer(server) {
      server.middlewares.use('/api/edit-study', (req, res) => {
        void route(req, res).catch((error: unknown) => {
          if (res.headersSent || res.destroyed) return;
          if (error instanceof StudyError) send(res, 400, { error: error.message });
          else { console.error('[edit-study]', error); send(res, 500, { error: 'Não consegui receber esse vídeo. Tente de novo.' }); }
        });
      });
    },
  };
}
