import { useEffect, useRef, useState } from 'react';
import type { EditingProfile } from '../profiles/profileModel';
import type { Chapter } from './productionModel';
import { PROVIDERS, keyless, addCandidate, persistMedia, type SavedMedia } from './productionMediaModel';
import { buildTasks, downloadCandidate, eligibleDownload, fetchCandidates } from './automaticMedia';

export interface AutoMediaOptions { scope: string; kind: 'image' | 'video' | 'both'; queries: number; max: number }

/**
 * Busca e download em lote. Os termos saem do título e do texto de cada capítulo
 * (regras locais); as fontes são as chaves configuradas, filtradas pelo perfil.
 */
export function useAutoMedia({ scriptId, chapters, profile, items, configured, onSaved }: {
  scriptId: string; chapters: Chapter[]; profile?: EditingProfile; items: SavedMedia[];
  configured: Record<string, { configured: boolean }>; onSaved: (v: SavedMedia[]) => void;
}) {
  const [options, setOptions] = useState<AutoMediaOptions>({ scope: 'all', kind: 'both', queries: 2, max: 3 });
  const [busy, setBusy] = useState<'search' | 'download'>();
  const [status, setStatus] = useState('');
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  // Wikimedia não precisa de chave e não consta nos perfis antigos: fica sempre disponível.
  const sources = PROVIDERS.filter((p) => keyless(p) || (configured[p.key]?.configured && (!profile || profile.sources.some((s) => s === p.id)))).map((p) => p.id);
  const chosen = chapters.filter((c) => options.scope === 'all' || c.id === options.scope);
  const tasks = buildTasks(chosen, sources, options.kind, options.queries);
  const eligible = items.filter((i) => chosen.some((c) => c.id === i.chapterId) && eligibleDownload(i));

  async function run(mode: 'search' | 'download') {
    if (controller.current) return;
    if (mode === 'search' && tasks.length > 300) { setStatus('Escolha menos capítulos ou consultas (máximo de 300 por vez).'); return; }
    const ac = new AbortController();
    controller.current = ac; setBusy(mode);
    let current = [...items]; let failures = 0; let successes = 0; let done = 0;
    const list = mode === 'search' ? tasks : eligible;
    setProgress({ done, total: list.length });
    async function save(next: SavedMedia[]) { await persistMedia(scriptId, next); current = next; onSaved(next); }
    try {
      if (mode === 'search') {
        for (const task of tasks) {
          if (ac.signal.aborted) break;
          setStatus(`Procurando “${task.query}”…`);
          let found;
          try { found = await fetchCandidates(task, AbortSignal.any([ac.signal, AbortSignal.timeout(35000)])); } catch {
            if (ac.signal.aborted) break;
            failures++; done++; setProgress({ done, total: list.length }); continue;
          }
          let next = current;
          for (const candidate of found.slice(0, options.max)) next = addCandidate(next, candidate, task.chapterId, task.query);
          if (next !== current) { successes += next.length - current.length; await save(next); }
          done++; setProgress({ done, total: list.length });
        }
      } else {
        for (const item of eligible) {
          if (ac.signal.aborted) break;
          setStatus(`Baixando ${item.title ?? item.author ?? item.platform}…`);
          let path: string | undefined; let error: string | undefined;
          try { path = await downloadCandidate(item, AbortSignal.any([ac.signal, AbortSignal.timeout(180000)])); } catch (e) {
            if (ac.signal.aborted) break;
            error = e instanceof Error ? e.message : 'Falha no download';
          }
          await save(current.map((i) => (i.id === item.id ? { ...i, localSrc: path, downloadError: error } : i)));
          if (path) successes++; else failures++;
          done++; setProgress({ done, total: list.length });
        }
      }
      const what = mode === 'search' ? `${successes} imagens novas encontradas` : `${successes} arquivos prontos para usar`;
      setStatus(`${ac.signal.aborted ? 'Interrompido. ' : ''}${what}${failures ? ` · ${failures} falharam` : ''}.`);
    } catch { setStatus('Não foi possível salvar o progresso. Tente de novo.'); } finally { controller.current = null; setBusy(undefined); }
  }

  return { options, setOptions, busy, status, progress, sources, tasks, eligible, run, abort: () => controller.current?.abort() };
}

export type AutoMedia = ReturnType<typeof useAutoMedia>;
