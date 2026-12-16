import { useEffect, useRef, useState } from 'react';
import { uploadFile } from '../../media/uploadTransport';
import { kvGetFresh } from '../../persist/sharedKv';
import { Icon } from '../icons';
import type { VisualReview } from './visualReview';
import type { EditingProfile } from '../profiles/profileModel';
import { AutoMediaOptionsForm } from './AutoMediaControls';
import { useAutoMedia } from './useAutoMedia';
import type { Chapter } from './productionModel';
import { PROVIDERS, keyless, addCandidate, approveCandidate, loadMedia, persistMedia, safeHttp, validCandidate, type Candidate, type SavedMedia } from './productionMediaModel';
import './productionMedia.css';

type KeyStatus = { keys?: Record<string, { configured: boolean }> };
const LICENSE_OK = 'occ:media-license-confirmed';
/** Onde pegar cada chave e o que ela oferece, na ordem de recomendação. */
const KEY_HELP: Record<string, { url: string; hint: string; recommended?: boolean }> = {
  pexels: { url: 'https://www.pexels.com/api/', hint: 'Grátis · fotos e vídeos', recommended: true },
  pixabay: { url: 'https://pixabay.com/api/docs/', hint: 'Grátis · fotos e vídeos', recommended: true },
  unsplash: { url: 'https://unsplash.com/developers', hint: 'Grátis · fotos (limite de 50 buscas por hora)' },
  freesound: { url: 'https://freesound.org/apiv2/apply', hint: 'Grátis · efeitos sonoros' },
  brave: { url: 'https://brave.com/search/api/', hint: 'Pede cartão de crédito · imagens da web (verifique a licença)' },
  wikimedia: { url: 'https://commons.wikimedia.org/', hint: 'Grátis, sem chave · fotos históricas, mapas e documentos (cada arquivo tem sua licença)', recommended: true },
};
const KEY_ORDER = ['wikimedia', 'pexels', 'pixabay', 'unsplash', 'freesound', 'brave'];
/** Licenças que pedem crédito ao autor (CC BY, CC BY-SA, GFDL…). */
function needsCredit(license?: string): boolean { return !!license && /(by|gfdl|attribution)/i.test(license) && !/public domain|cc0|domínio público/i.test(license); }

function KeySettings({ onClose, onUpdated }: { onClose: () => void; onUpdated: () => void }) {
  const [statuses, setStatuses] = useState<KeyStatus>({});
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    void fetch('/api/keys').then(async (r) => { if (!r.ok) throw Error(); setStatuses(await r.json() as KeyStatus); }).catch(() => setMessage('Não foi possível consultar as chaves.'));
  }, []);
  async function save(key: string, clear = false) {
    if (!clear && !values[key]?.trim()) return;
    setBusy(true); setMessage('');
    try {
      const r = await fetch('/api/keys', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [key]: clear ? '' : values[key]?.trim() }) });
      if (!r.ok) throw Error();
      setStatuses(await r.json() as KeyStatus);
      setValues((v) => ({ ...v, [key]: '' }));
      setMessage('Chave salva.');
      onUpdated();
    } catch { setMessage('Não foi possível salvar a chave.'); } finally { setBusy(false); }
  }
  return (
    <section className="occ-media-keys">
      <div className="occ-media-keys-head"><strong>Fontes de imagens</strong><button type="button" className="occ-btn" disabled={busy} onClick={onClose}>Fechar</button></div>
      <p>Pexels e Pixabay são grátis: crie uma conta no site deles, copie a chave de API e cole aqui. A chave fica só no seu computador.</p>
      {[...PROVIDERS].sort((a, b) => KEY_ORDER.indexOf(a.id) - KEY_ORDER.indexOf(b.id)).map((p) => keyless(p) ? (
        <div key={p.id} className="occ-media-key">
          <label>
            <span className="occ-media-key-name">
              <b>{p.label}</b>
              <span className="occ-flow-chip" data-state="approved">✓ não precisa de chave</span>
              <small>{KEY_HELP[p.id]?.hint}</small>
              {KEY_HELP[p.id] && <a href={KEY_HELP[p.id]!.url} target="_blank" rel="noreferrer">Ver acervo ↗</a>}
            </span>
          </label>
        </div>
      ) : (
        <div key={p.key} className="occ-media-key">
          <label>
            <span className="occ-media-key-name">
              <b>{p.label}</b>
              {KEY_HELP[p.id]?.recommended && <span className="occ-flow-chip" data-state="review">Recomendado</span>}
              {statuses.keys?.[p.key]?.configured && <span className="occ-flow-chip" data-state="approved">✓ conectada</span>}
              <small>{KEY_HELP[p.id]?.hint}</small>
              {KEY_HELP[p.id] && <a href={KEY_HELP[p.id]!.url} target="_blank" rel="noreferrer">Pegar chave grátis ↗</a>}
            </span>
            <input type="password" autoComplete="off" value={values[p.key] ?? ''} placeholder="Cole a chave de API" onChange={(e) => setValues((v) => ({ ...v, [p.key]: e.target.value }))} />
          </label>
          <button type="button" className="occ-btn" disabled={busy || !values[p.key]?.trim()} onClick={() => void save(p.key)}>Salvar</button>
          {statuses.keys?.[p.key]?.configured && <button type="button" className="occ-btn" disabled={busy} onClick={() => { if (confirm(`Remover a chave de ${p.label}?`)) void save(p.key, true); }}>Remover</button>}
        </div>
      ))}
      {message && <small role="status">{message}</small>}
    </section>
  );
}

function Preview({ item }: { item: Candidate & { localSrc?: string } }) {
  if (item.kind === 'audio') return <audio controls preload="none" src={item.localSrc ?? item.previewUrl} />;
  if (item.kind === 'video') return <video muted preload="metadata" src={item.localSrc ?? item.importUrl} />;
  return <img loading="lazy" referrerPolicy="no-referrer" src={item.localSrc ?? item.previewUrl} alt={item.title ?? 'Imagem encontrada'} />;
}

export function ProductionMedia({ scriptId, chapters, profile, onChanged }: { scriptId: string; chapters: Chapter[]; profile?: EditingProfile; onChanged?: () => void }) {
  const [items, setItems] = useState<SavedMedia[]>([]);
  const [ready, setReady] = useState(false);
  const [writing, setWriting] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [keys, setKeys] = useState<KeyStatus>();
  const [reviews, setReviews] = useState<Record<string, VisualReview>>({});
  const pending = useRef(false);
  // Busca manual
  const [chapter, setChapter] = useState(chapters[0]?.id ?? '');
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Candidate['kind']>('image');
  const [provider, setProvider] = useState('pexels');
  const [results, setResults] = useState<Candidate[]>([]);
  const [searching, setSearching] = useState(false);

  function saved(next: SavedMedia[]) { setItems(next); onChanged?.(); }
  const auto = useAutoMedia({ scriptId, chapters, profile, items, configured: keys?.keys ?? {}, onSaved: saved });

  function refreshKeys() { void fetch('/api/keys').then(async (r) => { if (r.ok) setKeys(await r.json() as KeyStatus); }).catch(() => undefined); }
  useEffect(() => {
    let alive = true;
    void loadMedia(scriptId).then((v) => { if (alive) { setItems(v); setReady(true); } }).catch(() => { if (alive) setMessage('Não foi possível carregar as imagens. Nada será alterado.'); });
    void kvGetFresh<Record<string, VisualReview>>(`writing-visual-reviews:${scriptId}`).then((r) => { if (alive) setReviews(r ?? {}); }).catch(() => undefined);
    refreshKeys();
    return () => { alive = false; };
  }, [scriptId]);

  const locked = !ready || writing || !!auto.busy;
  async function write(next: SavedMedia[], done?: string) {
    if (!ready || pending.current || auto.busy) return;
    pending.current = true; setWriting(true);
    try { await persistMedia(scriptId, next); saved(next); if (done) setMessage(done); } catch { setMessage('Não foi possível salvar.'); } finally { pending.current = false; setWriting(false); }
  }

  function toggle(item: SavedMedia) {
    if (item.approved) { void write(items.map((x) => (x.id === item.id ? { ...x, approved: false } : x))); return; }
    let confirmed = false;
    try { confirmed = sessionStorage.getItem(LICENSE_OK) === '1'; } catch { /* sem sessionStorage: pergunta sempre */ }
    if (!confirmed) {
      if (!confirm('As imagens vêm de bancos como Pexels, Pixabay e Wikimedia Commons, e cada uma tem sua licença de uso (algumas pedem crédito ao autor). Você confirma que vai usar as selecionadas de acordo com a licença de cada fonte?')) return;
      try { sessionStorage.setItem(LICENSE_OK, '1'); } catch { /* ignore */ }
    }
    const license = item.license ? `${item.license}${needsCredit(item.license) && item.author ? ` — crédito: ${item.author}` : ''}` : `Licença da fonte (${item.platform})`;
    const note = item.rightsNote.trim() || `${license}, confirmada em ${new Date().toLocaleDateString('pt-BR')}`;
    void write(items.map((x) => (x.id === item.id ? approveCandidate(x, note) : x)));
  }

  async function importAudio(file: File) {
    if (!chapter || locked) return;
    const rights = prompt('De onde vem este áudio e qual a licença de uso? (ex.: trilha própria, YouTube Audio Library)');
    if (!rights?.trim()) return;
    pending.current = true; setWriting(true);
    const url = URL.createObjectURL(file); const el = new Audio();
    try {
      const seconds = await new Promise<number>((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Não foi possível ler a duração.')), 15000);
        el.onloadedmetadata = () => { clearTimeout(timer); if (Number.isFinite(el.duration) && el.duration > 0) resolve(el.duration); else reject(Error('Duração inválida.')); };
        el.onerror = () => { clearTimeout(timer); reject(Error('Formato de áudio não suportado.')); };
        el.src = url;
      });
      const uploaded = await uploadFile(file);
      if (!/^\/media\/uploads\/[^/]+$/.test(uploaded.src)) throw Error('Upload inválido.');
      const next: SavedMedia[] = [...items, { id: crypto.randomUUID(), chapterId: chapter, query: file.name, title: file.name, platform: 'local', kind: 'audio', previewUrl: uploaded.src, importUrl: uploaded.src, localSrc: uploaded.src, durationSeconds: seconds, rightsNote: rights.trim(), approved: true }];
      await persistMedia(scriptId, next); saved(next); setMessage('Áudio adicionado.');
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Falha no áudio.'); } finally { el.removeAttribute('src'); URL.revokeObjectURL(url); pending.current = false; setWriting(false); }
  }

  async function search() {
    if (!query.trim() || !chapter || searching || auto.busy) return;
    setSearching(true); setMessage(''); setResults([]);
    try {
      const url = provider === 'brave' ? `/api/brave-images?${new URLSearchParams({ query: query.trim() })}` : `/api/stock-search?${new URLSearchParams({ query: query.trim(), kind, platforms: provider, limitPerPlatform: '6' })}`;
      const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
      const data = await r.json() as { results?: unknown[]; configured?: boolean; error?: string };
      if (!r.ok || data.configured === false) throw Error(data.error ?? 'Conecte a chave desta fonte.');
      const found = (data.results ?? []).filter(validCandidate);
      setResults(found);
      setMessage(`${found.length} resultados. Clique em “Adicionar” nos que quiser.`);
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Falha na busca.'); } finally { setSearching(false); }
  }

  const visual = items.filter((i) => i.kind !== 'audio');
  const withMedia = chapters.filter((c) => items.some((i) => i.chapterId === c.id && i.approved && i.localSrc && i.kind !== 'audio')).length;
  const selectedToDownload = auto.eligible.length;
  const noSource = keys !== undefined && !auto.sources.length;
  const available = PROVIDERS.filter((p) => (p.kinds as readonly string[]).includes(kind));

  return (
    <section className="occ-flow occ-media-flow">
      <div className="occ-flow-quest">
        <span className="occ-flow-quest-icon"><Icon name="image" size={16} /></span>
        <div><strong>Escolha as imagens</strong><small>{withMedia} de {chapters.length} capítulos com imagens prontas</small></div>
        <div className="occ-flow-meter" aria-hidden="true"><span style={{ width: `${chapters.length ? (withMedia / chapters.length) * 100 : 0}%` }} /></div>
      </div>

      {noSource ? (
        <div className="occ-flow-card occ-media-start" data-state="empty">
          <strong>Conecte uma fonte de imagens grátis</strong>
          <p>Para buscar imagens automaticamente, conecte o Pexels ou o Pixabay. É grátis e leva 1 minuto.</p>
          <div className="occ-flow-actions"><button type="button" className="occ-btn occ-btn--primary" onClick={() => setKeysOpen(true)}><Icon name="plug" size={13} /> Conectar fonte</button></div>
        </div>
      ) : (
        <div className="occ-flow-card occ-media-start" data-state={withMedia === chapters.length && chapters.length ? 'approved' : 'review'}>
          <ol className="occ-media-steps">
            <li data-done={visual.length > 0 || undefined}><b>1</b> Buscar imagens</li>
            <li data-done={items.some((i) => i.approved) || undefined}><b>2</b> Clicar nas que gostar</li>
            <li data-done={withMedia > 0 || undefined}><b>3</b> Baixar as escolhidas</li>
          </ol>
          <div className="occ-flow-actions">
            <button type="button" className={visual.length ? 'occ-btn' : 'occ-btn occ-btn--primary'} disabled={locked || !auto.tasks.length} onClick={() => void auto.run('search')}>
              <Icon name="search" size={13} /> {visual.length ? 'Buscar mais imagens' : 'Buscar imagens para todos os capítulos'}
            </button>
            <button type="button" className={selectedToDownload ? 'occ-btn occ-btn--primary' : 'occ-btn'} disabled={locked || !selectedToDownload} onClick={() => void auto.run('download')}>
              <Icon name="download" size={13} /> Baixar escolhidas ({selectedToDownload})
            </button>
            {auto.busy && <button type="button" className="occ-btn" onClick={auto.abort}>Parar</button>}
          </div>
          {auto.busy && (
            <div className="occ-reader-progress">
              <div><span style={{ width: `${auto.progress.total ? (auto.progress.done / auto.progress.total) * 100 : 0}%` }} /></div>
              <small>{auto.progress.done} de {auto.progress.total}</small>
            </div>
          )}
          {(auto.status || message) && <small role="status" className="occ-flow-status">{auto.status || message}</small>}
        </div>
      )}

      {keysOpen && <KeySettings onClose={() => setKeysOpen(false)} onUpdated={refreshKeys} />}

      {chapters.map((c) => {
        const list = items.filter((i) => i.chapterId === c.id);
        if (!list.length) return null;
        const chosen = list.filter((i) => i.approved).length;
        const readyCount = list.filter((i) => i.approved && i.localSrc).length;
        return (
          <article key={c.id} className="occ-media-chapter">
            <header><strong>{c.title}</strong><small>{chosen} escolhidas · {readyCount} prontas</small></header>
            <div className="occ-media-tiles">
              {list.map((i) => (
                <div key={i.id} className="occ-media-tile" data-picked={i.approved || undefined} data-ready={(i.approved && !!i.localSrc) || undefined}>
                  <button type="button" className="occ-media-pick" disabled={locked} onClick={() => toggle(i)} title={i.approved ? 'Clique para desmarcar' : 'Clique para escolher'}>
                    <Preview item={i} />
                    <span className="occ-media-badge">{i.approved ? (i.localSrc ? '✓ Pronta' : '✓ Escolhida') : i.kind === 'video' ? 'Vídeo' : i.kind === 'audio' ? 'Áudio' : ''}</span>
                  </button>
                  <div className="occ-media-tile-foot">
                    <small title={i.license ? `${i.license}${i.author ? ` · ${i.author}` : ''}` : undefined}>{i.platform}{needsCredit(i.license) ? ' · dar crédito' : ''}{i.downloadError ? ' · falhou ao baixar' : ''}{reviews[i.id]?.source === i.localSrc && reviews[i.id] ? ` · IA: ${({ use: 'boa', maybe: 'revisar', avoid: 'evitar' })[reviews[i.id]!.verdict]}` : ''}</small>
                    {safeHttp(i.sourceUrl) && <a href={i.sourceUrl} target="_blank" rel="noreferrer" title="Página de origem"><Icon name="info" size={12} /></a>}
                    <button type="button" className="occ-icon-btn" aria-label="Remover" disabled={locked} onClick={() => void write(items.filter((x) => x.id !== i.id))}><Icon name="x" size={12} /></button>
                  </div>
                </div>
              ))}
            </div>
          </article>
        );
      })}

      <details className="occ-flow-advanced">
        <summary>Mais opções: busca manual, fontes, trilhas</summary>
        <div className="occ-media-advanced">
          <div className="occ-flow-actions"><button type="button" className="occ-btn" onClick={() => setKeysOpen((v) => !v)}><Icon name="plug" size={13} /> Fontes de imagens (chaves de API)</button></div>
          <h4>Opções da busca automática</h4>
          <AutoMediaOptionsForm auto={auto} chapters={chapters} />
          <h4>Buscar por um termo específico</h4>
          <form className="occ-media-search" onSubmit={(e) => { e.preventDefault(); void search(); }}>
            <select value={chapter} disabled={searching} onChange={(e) => { setChapter(e.target.value); setResults([]); }}>{chapters.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select>
            <select value={kind} disabled={searching} onChange={(e) => { const k = e.target.value as Candidate['kind']; setKind(k); setProvider(PROVIDERS.find((p) => (p.kinds as readonly string[]).includes(k))!.id); setResults([]); }}>
              <option value="image">Imagens</option><option value="video">Vídeos</option><option value="audio">Áudios</option>
            </select>
            <select value={provider} disabled={searching} onChange={(e) => { setProvider(e.target.value); setResults([]); }}>{available.map((p) => <option key={p.id} value={p.id}>{p.label}{keyless(p) || keys?.keys?.[p.key]?.configured ? ' ✓' : ''}</option>)}</select>
            <input aria-label="Termo da busca" placeholder="Ex.: sertão nordestino ao entardecer" value={query} maxLength={400} disabled={searching} onChange={(e) => setQuery(e.target.value)} />
            <button type="submit" className="occ-btn" disabled={searching || !query.trim() || !chapter}>{searching ? 'Buscando…' : 'Buscar'}</button>
          </form>
          {results.length > 0 && (
            <div className="occ-media-tiles">
              {results.map((r, i) => {
                const added = items.some((x) => x.importUrl === r.importUrl && x.chapterId === chapter);
                return (
                  <div key={r.importUrl + i} className="occ-media-tile">
                    <div className="occ-media-pick"><Preview item={r} /></div>
                    <div className="occ-media-tile-foot">
                      <small>{r.platform}</small>
                      <button type="button" className="occ-btn" disabled={locked || added} onClick={() => void write(addCandidate(items, r, chapter, query.trim()), 'Adicionada ao capítulo.')}>{added ? 'Adicionada' : 'Adicionar'}</button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <h4>Trilha, ambiência ou efeito sonoro do seu computador</h4>
          <label className="occ-reader-upload">Vai para o capítulo selecionado na busca acima
            <input type="file" accept="audio/*" disabled={locked || !chapter} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void importAudio(file); }} />
          </label>
        </div>
      </details>
    </section>
  );
}
