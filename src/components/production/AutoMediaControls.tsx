import type { Chapter } from './productionModel';
import type { AutoMedia, AutoMediaOptions } from './useAutoMedia';

/** Opções da busca automática (ficam em "Mais opções"). */
export function AutoMediaOptionsForm({ auto, chapters }: { auto: AutoMedia; chapters: Chapter[] }) {
  const { options, setOptions, busy, sources, tasks } = auto;
  return (
    <div className="occ-media-options">
      <label>Capítulos
        <select value={options.scope} disabled={!!busy} onChange={(e) => setOptions({ ...options, scope: e.target.value })}>
          <option value="all">Todos</option>
          {chapters.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select>
      </label>
      <label>Tipo
        <select value={options.kind} disabled={!!busy} onChange={(e) => setOptions({ ...options, kind: e.target.value as AutoMediaOptions['kind'] })}>
          <option value="both">Imagens e vídeos</option><option value="image">Só imagens</option><option value="video">Só vídeos</option>
        </select>
      </label>
      <label>Buscas por capítulo
        <select value={options.queries} disabled={!!busy} onChange={(e) => setOptions({ ...options, queries: Number(e.target.value) })}>{[1, 2, 3].map((n) => <option key={n}>{n}</option>)}</select>
      </label>
      <label>Resultados por busca
        <select value={options.max} disabled={!!busy} onChange={(e) => setOptions({ ...options, max: Number(e.target.value) })}>{[1, 3, 6].map((n) => <option key={n}>{n}</option>)}</select>
      </label>
      <small>Fontes: {sources.join(', ') || 'nenhuma conectada'} · {tasks.length} buscas previstas.</small>
      <details><summary>Ver termos que serão buscados</summary><div className="occ-media-terms">{tasks.map((t, i) => <div key={i}>{t.provider} / {t.kind}: {t.query}</div>)}</div></details>
    </div>
  );
}
