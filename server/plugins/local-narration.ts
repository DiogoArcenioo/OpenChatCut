// Ponte entre o OpenChatCut e o clonador de voz local (voice-service/, Python).
// O navegador nunca fala direto com o serviço: tudo passa por /api/local-narration.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

import { resolveUploadFile, uploadNameOfSource } from '../media-dir.ts';
import { projectStoreHttpAuthorized } from '../project-store-http-auth.ts';
import { saveVoiceAudio } from './voice-media.ts';

const ENDPOINT = `http://127.0.0.1:${process.env.OCC_VOICE_PORT || '8765'}`;
const CLIENT_HEADERS = { 'X-OCC-Client': 'openchatcut' };
const ID = /^[a-zA-Z0-9_-]{1,100}$/;

export interface NarrationRequest { text: string; voiceId: string; speed: number; pauseMs: number; takes?: number }

export function validNarrationRequest(v: unknown): v is NarrationRequest {
  if (!v || typeof v !== 'object') return false;
  const x = v as Record<string, unknown>;
  return typeof x.text === 'string' && x.text.trim().length > 0 && x.text.length <= 12000
    && typeof x.voiceId === 'string' && ID.test(x.voiceId)
    && typeof x.speed === 'number' && Number.isFinite(x.speed) && x.speed >= 0.7 && x.speed <= 1.3
    && typeof x.pauseMs === 'number' && Number.isInteger(x.pauseMs) && x.pauseMs >= 0 && x.pauseMs <= 2000
    && (x.takes === undefined || (typeof x.takes === 'number' && Number.isInteger(x.takes) && x.takes >= 1 && x.takes <= 5));
}

/** Converte fontes `/media/uploads/<nome>` em caminhos absolutos seguros no disco. */
export function resolveVoiceSources(sources: unknown): string[] | null {
  if (!Array.isArray(sources) || sources.length < 1 || sources.length > 40) return null;
  const files: string[] = [];
  for (const source of sources) {
    if (typeof source !== 'string') return null;
    const name = uploadNameOfSource(source);
    const file = name ? resolveUploadFile(name) : null;
    if (!file) return null;
    files.push(file);
  }
  return files;
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage, limit = 60_000): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const b = Buffer.from(chunk);
    size += b.length;
    if (size > limit) throw new RangeError('Dados muito grandes.');
    chunks.push(b);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

async function service(path: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<Response> {
  const { timeoutMs = 30_000, ...rest } = init;
  return fetch(ENDPOINT + path, {
    ...rest,
    headers: { ...CLIENT_HEADERS, ...(rest.body ? { 'Content-Type': 'application/json' } : {}), ...(rest.headers ?? {}) },
    signal: AbortSignal.timeout(timeoutMs),
  });
}

async function relay(res: ServerResponse, response: Response): Promise<void> {
  const text = await response.text();
  let body: unknown;
  try { body = JSON.parse(text); } catch { body = { error: text.slice(0, 300) || 'Resposta inválida do clonador.' }; }
  send(res, response.status, body);
}

async function readWav(response: Response): Promise<Buffer> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Áudio vazio.');
  const parts: Buffer[] = [];
  let bytes = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    bytes += part.value.length;
    if (bytes > 64 * 1024 * 1024) { await reader.cancel(); throw new RangeError('Áudio acima do limite.'); }
    parts.push(Buffer.from(part.value));
  }
  const wav = Buffer.concat(parts);
  if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('WAV inválido.');
  }
  return wav;
}

async function synthesize(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const input = await readJson(req);
  if (!validNarrationRequest(input)) { send(res, 400, { error: 'Parâmetros inválidos.' }); return; }
  // A primeira frase carrega o modelo na GPU; cada frase pode ter até 5 tentativas.
  const r = await service('/synthesize', { method: 'POST', body: JSON.stringify(input), timeoutMs: 600_000 });
  if (!r.ok || !/^audio\/(wav|x-wav|wave)(;|$)/i.test(r.headers.get('content-type') ?? '')) { await relay(res, r); return; }
  const wav = await readWav(r);
  const saved = await saveVoiceAudio(wav, 'wav', 24000);
  const score = Number(r.headers.get('x-quality-score'));
  const similarity = Number(r.headers.get('x-voice-similarity'));
  send(res, 200, {
    ...saved,
    quality: Number.isFinite(score) ? score : undefined,
    similarity: Number.isFinite(similarity) && similarity > 0 ? similarity : undefined,
    takes: Number(r.headers.get('x-takes')) || undefined,
  });
}

async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://local');
  const parts = url.pathname.split('/').filter(Boolean);
  const method = req.method ?? 'GET';

  if (method !== 'GET' && !projectStoreHttpAuthorized(req)) { send(res, 403, { error: 'Origem não autorizada.' }); return; }

  if (parts.length === 0) {
    if (method === 'GET') {
      try {
        const r = await service('/health', { timeoutMs: 10_000 });
        const health = r.ok ? await r.json() as Record<string, unknown> : {};
        send(res, 200, { available: r.ok, ...health });
      } catch { send(res, 200, { available: false }); }
      return;
    }
    if (method === 'POST') { await synthesize(req, res); return; }
  }

  if (parts[0] === 'voices') {
    if (parts.length === 1 && method === 'GET') { await relay(res, await service('/voices')); return; }
    if (parts.length === 1 && method === 'POST') {
      const body = await readJson(req) as { name?: unknown; sources?: unknown };
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const files = resolveVoiceSources(body.sources);
      if (!name || name.length > 80 || !files) { send(res, 400, { error: 'Informe um nome e envie as gravações.' }); return; }
      await relay(res, await service('/voices', { method: 'POST', body: JSON.stringify({ name, files }) }));
      return;
    }
    const voiceId = parts[1];
    if (!voiceId || !ID.test(voiceId)) { send(res, 400, { error: 'Voz inválida.' }); return; }
    const base = `/voices/${voiceId}`;
    if (parts.length === 2 && method === 'GET') { await relay(res, await service(base)); return; }
    if (parts.length === 2 && method === 'DELETE') { await relay(res, await service(base, { method: 'DELETE' })); return; }
    if (parts.length === 3 && method === 'PUT' && (parts[2] === 'reference' || parts[2] === 'settings')) {
      const body = await readJson(req, 10_000);
      await relay(res, await service(`${base}/${parts[2]}`, { method: 'PUT', body: JSON.stringify(body) }));
      return;
    }
    if (parts.length === 5 && parts[2] === 'candidates' && parts[4] === 'audio' && method === 'GET' && /^c\d{1,2}$/.test(parts[3])) {
      const r = await service(`${base}/candidates/${parts[3]}/audio`);
      if (!r.ok) { await relay(res, r); return; }
      res.statusCode = 200;
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Cache-Control', 'no-store');
      res.end(Buffer.from(await r.arrayBuffer()));
      return;
    }
  }

  if (parts[0] === 'jobs' && parts.length === 2 && method === 'GET' && /^[a-f0-9]{6,32}$/.test(parts[1])) {
    await relay(res, await service(`/jobs/${parts[1]}`));
    return;
  }

  send(res, 404, { error: 'Rota não encontrada.' });
}

export function localNarrationPlugin(): Plugin {
  return {
    name: 'occ-local-narration',
    configureServer(server) {
      server.middlewares.use('/api/local-narration', (req, res) => {
        route(req, res).catch((error: unknown) => {
          if (res.headersSent) { res.end(); return; }
          if (error instanceof RangeError) { send(res, 413, { error: error.message }); return; }
          if (error instanceof SyntaxError) { send(res, 400, { error: 'Dados inválidos.' }); return; }
          const offline = error instanceof TypeError || (error instanceof Error && error.name === 'TimeoutError');
          send(res, 502, { error: offline ? 'Clonador de voz local desligado ou sem resposta.' : 'Falha no clonador de voz local.' });
        });
      });
    },
  };
}
