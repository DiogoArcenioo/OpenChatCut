import type { EditStudyJob, EditStudyPhase, EditStudyResult } from '../../../shared/edit-study';

const API = '/api/edit-study';
export class NeedsReaderError extends Error {}
export type StudySource = { file: File } | { url: string; installReader?: boolean };
export type StudyProgress = (phase: EditStudyPhase | 'sending', ratio: number) => void;

async function readJob(response: Response): Promise<EditStudyJob> {
  const body = await response.json().catch(() => ({})) as EditStudyJob & { needsReader?: boolean };
  if (body.needsReader) throw new NeedsReaderError();
  if (!response.ok) throw new Error(body.error || 'Não consegui falar com o app. Tente de novo.');
  return body;
}

/** XHR rather than fetch: only XHR reports how much of the file went out. */
function sendFile(file: File, onProgress: StudyProgress, signal: AbortSignal): Promise<EditStudyJob> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    signal.addEventListener('abort', abort, { once: true });
    xhr.open('POST', `${API}/file?name=${encodeURIComponent(file.name)}`);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (event) => onProgress('sending', event.lengthComputable ? event.loaded / event.total : 0);
    xhr.onload = () => readJob(new Response(xhr.responseText, { status: xhr.status })).then(resolve, reject);
    xhr.onerror = () => reject(new Error('O envio do vídeo foi interrompido. Tente de novo.'));
    xhr.onabort = () => reject(new DOMException('cancelled', 'AbortError'));
    xhr.onloadend = () => signal.removeEventListener('abort', abort);
    xhr.send(file);
  });
}

export async function studyVideo(source: StudySource, onProgress: StudyProgress, signal: AbortSignal): Promise<EditStudyResult> {
  onProgress('file' in source ? 'sending' : 'downloading', 0);
  let job = 'file' in source ? await sendFile(source.file, onProgress, signal) : await readJob(await fetch(`${API}/link`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(source), signal,
  }));
  const cancel = () => { void fetch(`${API}/jobs/${job.id}`, { method: 'DELETE' }).catch(() => undefined); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    for (;;) {
      signal.throwIfAborted();
      if (job.phase === 'done' && job.result) return job.result;
      if (job.phase === 'failed' || job.phase === 'cancelled') throw new Error(job.error || 'A análise foi interrompida.');
      onProgress(job.phase, job.progress);
      await new Promise((resolve) => setTimeout(resolve, 500));
      job = await readJob(await fetch(`${API}/jobs/${job.id}`, { signal }));
    }
  } finally { signal.removeEventListener('abort', cancel); }
}
