import { useCallback, useEffect, useRef, useState } from 'react';
import { uploadFile } from '../../media/uploadTransport';
import { probeMediaFile } from '../../media/mediaProbe';
import { Icon } from '../icons';
import { openHomeSection } from '../dashboard/homeSection';
import type { Chapter } from './productionModel';
import {
  audioPath, chapterAudio, correctedText, emptyNarration, isApproved, loadNarration, saveNarration, splitText,
  type ChapterAudio, type NarrationPart, type NarrationState,
} from './narrationModel';
import './narration.css';

interface ClonedVoice { id: string; name: string; status: string }
interface Progress { chapterId: string; partId: string; done: number; total: number }
interface Playing { chapterId: string; index: number; paused: boolean }

const API = '/api/local-narration';
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;

/** Agrupa as frases (partes) nos parágrafos do roteiro, para a página ler como o texto original. */
function paragraphs(text: string, parts: NarrationPart[]): NarrationPart[][] {
  const out: NarrationPart[][] = [];
  let i = 0;
  for (const para of text.split(/\n+/).filter((p) => p.trim())) {
    const n = splitText(para).length;
    out.push(parts.slice(i, i + n));
    i += n;
  }
  return i === parts.length ? out : [parts];
}

function chapterState(data: ChapterAudio): 'empty' | 'partial' | 'ready' | 'approved' {
  if (isApproved(data)) return 'approved';
  if (data.manual) return 'ready';
  const recorded = data.parts.filter((p) => p.src).length;
  if (!recorded) return 'empty';
  return recorded === data.parts.length ? 'ready' : 'partial';
}

const chapterSeconds = (data: ChapterAudio) => data.manual?.duration ?? data.parts.reduce((n, p) => n + (p.src ? p.duration ?? 0 : 0), 0);

export function NarrationPanel({ scriptId, chapters, onChanged }: { scriptId: string; chapters: Chapter[]; onChanged?: () => void }) {
  const [s, setS] = useState(emptyNarration);
  const current = useRef(s);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState('');
  const [online, setOnline] = useState<boolean>();
  const [voices, setVoices] = useState<ClonedVoice[]>([]);
  const [progress, setProgress] = useState<Progress>();
  const [playing, setPlaying] = useState<Playing>();
  const [picked, setPicked] = useState<{ chapterId: string; partId: string }>();
  const stop = useRef(false);
  const pending = useRef(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const queue = useRef<{ chapterId: string; srcs: string[]; index: number } | null>(null);

  useEffect(() => {
    let alive = true;
    void loadNarration(scriptId)
      .then((v) => { if (alive) { current.current = v; setS(v); setReady(true); } })
      .catch(() => { if (alive) setStatus('Não foi possível carregar a narração.'); });
    return () => { alive = false; stop.current = true; };
  }, [scriptId]);

  const check = useCallback(async () => {
    try {
      const r = await fetch(API);
      const j = await r.json() as { available?: boolean };
      const on = r.ok && j.available === true;
      setOnline(on);
      if (on) {
        const list = await (await fetch(`${API}/voices`)).json() as { voices?: ClonedVoice[] };
        setVoices((list.voices ?? []).filter((v) => v.status === 'ready'));
      }
    } catch { setOnline(false); }
  }, []);
  useEffect(() => {
    void check();
    const t = setInterval(() => void check(), 15000);
    return () => clearInterval(t);
  }, [check]);

  // Player único: toca as frases do capítulo em sequência.
  useEffect(() => {
    const el = new Audio();
    audio.current = el;
    el.onended = () => {
      const q = queue.current;
      if (!q) return;
      q.index += 1;
      if (q.index >= q.srcs.length) { queue.current = null; setPlaying(undefined); return; }
      el.src = q.srcs[q.index]!;
      void el.play();
      setPlaying({ chapterId: q.chapterId, index: q.index, paused: false });
    };
    return () => { el.pause(); el.removeAttribute('src'); queue.current = null; };
  }, []);

  async function commit(next: NarrationState) {
    await saveNarration(scriptId, next);
    current.current = next;
    setS(next);
    onChanged?.();
  }

  async function run(task: () => Promise<void>, done = 'Pronto.') {
    if (!ready || pending.current) return;
    pending.current = true;
    stop.current = false;
    setStatus('');
    try {
      await task();
      setStatus(stop.current ? 'Gravação pausada. Clique em continuar quando quiser.' : done);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Falha na operação.');
    } finally {
      pending.current = false;
      setProgress(undefined);
    }
  }

  const putChapter = (c: ChapterAudio) => commit({ ...current.current, chapters: { ...current.current.chapters, [c.chapterId]: c } });

  async function chooseVoice(v: ClonedVoice) {
    const cur = current.current;
    const existing = cur.voices.find((p) => p.voiceId === v.id);
    const profile = existing ? { ...existing, name: v.name } : { id: crypto.randomUUID(), name: v.name, voiceId: v.id };
    await commit({ ...cur, voices: [...cur.voices.filter((p) => p.id !== profile.id), profile], voiceId: profile.id });
  }

  // Com uma única voz clonada e nenhuma escolhida, ela já fica selecionada.
  const only = voices.length === 1 ? voices[0] : undefined;
  useEffect(() => {
    if (ready && only && !current.current.voiceId && !pending.current) void chooseVoice(only);
    // chooseVoice lê o estado atual pela ref; só importa reagir à voz disponível.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, only?.id]);

  const activeProfile = s.voices.find((v) => v.id === s.voiceId);

  async function generate(c: Chapter, onlyParts?: string[]) {
    const config = current.current;
    const voice = config.voices.find((v) => v.id === config.voiceId);
    if (!voice) throw new Error('Escolha uma voz no topo da página.');
    let data = chapterAudio(config, c);
    if (data.manual) throw new Error('Este capítulo usa um áudio enviado por você. Remova-o para gerar a fala.');
    const todo = data.parts.filter((part) => (onlyParts ? onlyParts.includes(part.id) : !part.src));
    for (const [i, part] of todo.entries()) {
      if (stop.current) break;
      setProgress({ chapterId: c.id, partId: part.id, done: i, total: todo.length });
      const text = correctedText(part.text, config.pronunciations);
      const r = await fetch(API, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voiceId: voice.voiceId, speed: config.speed, pauseMs: config.pauseMs }),
      });
      const body = await r.json() as { path?: string; durationSeconds?: number; quality?: number; error?: string };
      if (!r.ok || !audioPath(body.path) || typeof body.durationSeconds !== 'number' || !(body.durationSeconds > 0)) {
        throw new Error(body.error ?? 'O clonador devolveu um áudio inválido.');
      }
      const updated: NarrationPart = {
        ...part, src: body.path, duration: body.durationSeconds, approved: false, voice: voice.name, generatedText: text,
        quality: typeof body.quality === 'number' ? body.quality : undefined,
      };
      data = { ...data, parts: data.parts.map((p) => (p.id === part.id ? updated : p)) };
      await putChapter(data);
    }
  }

  function play(c: Chapter, fromPart?: string) {
    const el = audio.current;
    if (!el) return;
    const data = chapterAudio(current.current, c);
    const srcs = data.manual ? [data.manual.src] : data.parts.filter((p) => p.src).map((p) => p.src!);
    if (!srcs.length) return;
    const ids = data.parts.filter((p) => p.src).map((p) => p.id);
    const index = fromPart && !data.manual ? Math.max(0, ids.indexOf(fromPart)) : 0;
    queue.current = { chapterId: c.id, srcs, index };
    el.src = srcs[index]!;
    void el.play();
    setPlaying({ chapterId: c.id, index, paused: false });
  }

  function togglePause() {
    const el = audio.current;
    if (!el || !playing) return;
    if (el.paused) { void el.play(); setPlaying({ ...playing, paused: false }); } else { el.pause(); setPlaying({ ...playing, paused: true }); }
  }

  function stopPlayback() {
    audio.current?.pause();
    queue.current = null;
    setPlaying(undefined);
  }

  async function approve(c: Chapter, value: boolean) {
    const data = chapterAudio(current.current, c);
    if (data.manual) await putChapter({ ...data, manual: { ...data.manual, approved: value } });
    else await putChapter({ ...data, parts: data.parts.map((p) => ({ ...p, approved: value && !!p.src })) });
  }

  async function importAudio(c: Chapter, file: File) {
    const data = chapterAudio(current.current, c);
    const meta = await probeMediaFile(file, 'audio', 30);
    const result = await uploadFile(file);
    if (!audioPath(result.src)) throw new Error('Arquivo não armazenado.');
    await putChapter({ ...data, manual: { src: result.src, duration: meta.durationInFrames / 30, approved: false } });
  }

  const states = chapters.map((c) => ({ c, data: chapterAudio(s, c) }));
  const approved = states.filter(({ data }) => isApproved(data)).length;
  const pendingChapters = states.filter(({ data }) => !data.manual && data.parts.some((p) => !p.src));
  const busy = !!progress;
  const canGenerate = ready && !!online && !!activeProfile && !busy;
  const playingPartId = playing ? states.find(({ c }) => c.id === playing.chapterId)?.data.parts.filter((p) => p.src)[playing.index]?.id : undefined;

  return (
    <section className="occ-reader">
      <div className="occ-reader-hud">
        <div className="occ-reader-quest">
          <span className="occ-reader-quest-icon"><Icon name="mic" size={16} /></span>
          <div>
            <strong>Grave a narração</strong>
            <small>{approved} de {chapters.length} capítulos aprovados</small>
          </div>
          <div className="occ-reader-meter" aria-hidden="true"><span style={{ width: `${chapters.length ? (approved / chapters.length) * 100 : 0}%` }} /></div>
        </div>

        <div className="occ-reader-controls">
          <label>
            <span>Voz</span>
            <select
              value={activeProfile?.voiceId ?? ''}
              disabled={!ready || busy}
              onChange={(e) => { const v = voices.find((x) => x.id === e.target.value); if (v) void run(() => chooseVoice(v), 'Voz escolhida.'); }}
            >
              <option value="" disabled>{voices.length ? 'Escolha a voz' : 'Nenhuma voz clonada'}</option>
              {voices.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              {activeProfile && !voices.some((v) => v.id === activeProfile.voiceId) && <option value={activeProfile.voiceId}>{activeProfile.name}</option>}
            </select>
          </label>
          <label>
            <span>Velocidade</span>
            <select value={s.speed} disabled={!ready || busy} onChange={(e) => void run(() => commit({ ...current.current, speed: Number(e.target.value) }), 'Velocidade salva.')}>
              {[0.8, 0.9, 1, 1.1, 1.2].map((n) => <option key={n} value={n}>{n}×</option>)}
            </select>
          </label>
          <button type="button" className="occ-btn" onClick={() => openHomeSection('voices')}><Icon name="users" size={13} /> Gerenciar vozes</button>
          <details className="occ-reader-more">
            <summary>Ajustes</summary>
            <div>
              <label>
                <span>Pausa depois de cada frase</span>
                <select value={s.pauseMs} disabled={!ready || busy} onChange={(e) => void run(() => commit({ ...current.current, pauseMs: Number(e.target.value) }), 'Pausa salva.')}>
                  {[0, 150, 250, 500, 750, 1000].map((n) => <option key={n} value={n}>{n} ms</option>)}
                </select>
              </label>
              <label>
                <span>Correções de pronúncia (uma por linha: escrito =&gt; falado)</span>
                <textarea
                  key={s.pronunciations} rows={3} defaultValue={s.pronunciations} placeholder="Lampião => Lam-pi-ão"
                  onBlur={(e) => { const value = e.target.value; if (value !== current.current.pronunciations) void run(() => commit({ ...current.current, pronunciations: value }), 'Correções salvas.'); }}
                />
              </label>
            </div>
          </details>
        </div>

        {online === false && (
          <div className="occ-reader-alert">
            <Icon name="info" size={14} />
            <span>O clonador de voz está desligado. Abra o OpenChatCut pelo atalho <b>Abrir OpenChatCut</b>, que liga o clonador junto.</span>
            <button type="button" className="occ-btn" onClick={() => void check()}>Tentar de novo</button>
          </div>
        )}
        {online && !voices.length && (
          <div className="occ-reader-alert">
            <Icon name="mic" size={14} />
            <span>Você ainda não tem uma voz clonada.</span>
            <button type="button" className="occ-btn occ-btn--primary" onClick={() => openHomeSection('voices')}>Clonar uma voz</button>
          </div>
        )}

        <div className="occ-reader-actions">
          {busy
            ? <button type="button" className="occ-btn" onClick={() => { stop.current = true; }}>Pausar depois desta frase</button>
            : pendingChapters.length > 1 && (
              <button type="button" className="occ-btn occ-btn--accent-ghost" disabled={!canGenerate}
                onClick={() => void run(async () => { for (const { c } of pendingChapters) { if (stop.current) break; await generate(c); } }, 'Todos os capítulos foram narrados. Ouça e aprove cada um.')}>
                <Icon name="sparkles" size={13} /> Gerar todos os capítulos
              </button>
            )}
          <p role="status">{status}</p>
        </div>
      </div>

      <div className="occ-reader-scroll">
        <article className="occ-reader-paper">
          {states.map(({ c, data }) => {
            const state = chapterState(data);
            const mine = progress?.chapterId === c.id;
            const isPlaying = playing?.chapterId === c.id;
            const recorded = data.parts.filter((p) => p.src).length;
            const pick = picked?.chapterId === c.id ? data.parts.find((p) => p.id === picked.partId) : undefined;
            return (
              <section key={c.id} className="occ-reader-chapter" data-state={state}>
                <header>
                  <h2>{c.title}</h2>
                  <span className="occ-reader-chip" data-state={mine ? 'working' : state}>
                    {mine ? 'Gravando…' : state === 'approved' ? '✓ Aprovado' : state === 'ready' ? 'Pronto para ouvir' : state === 'partial' ? `${recorded} de ${data.parts.length} frases` : 'Sem áudio'}
                  </span>
                </header>

                <div className="occ-reader-bar">
                  {mine && progress ? (
                    <div className="occ-reader-progress">
                      <div><span style={{ width: `${((progress.done + 0.5) / progress.total) * 100}%` }} /></div>
                      <small>Frase {progress.done + 1} de {progress.total}</small>
                    </div>
                  ) : state === 'empty' || state === 'partial' ? (
                    <button type="button" className="occ-btn occ-btn--primary occ-reader-cta" disabled={!canGenerate}
                      onClick={() => void run(() => generate(c), `“${c.title}” narrado. Clique em Ouvir.`)}>
                      <Icon name="mic" size={14} /> {state === 'partial' ? 'Continuar gravação' : 'Gerar fala'}
                    </button>
                  ) : (
                    <>
                      {isPlaying
                        ? <button type="button" className="occ-btn occ-btn--primary occ-reader-cta" onClick={togglePause}><Icon name={playing.paused ? 'play' : 'pause'} size={14} /> {playing.paused ? 'Continuar' : 'Pausar'}</button>
                        : <button type="button" className="occ-btn occ-btn--primary occ-reader-cta" disabled={busy} onClick={() => play(c)}><Icon name="play" size={14} /> Ouvir</button>}
                      {isPlaying && <button type="button" className="occ-btn" onClick={stopPlayback}>Parar</button>}
                      {state === 'ready'
                        ? <button type="button" className="occ-btn occ-reader-approve" disabled={busy} onClick={() => void run(() => approve(c, true), 'Capítulo aprovado!')}><Icon name="check" size={13} /> Ficou bom, aprovar</button>
                        : <button type="button" className="occ-btn" disabled={busy} onClick={() => void run(() => approve(c, false), 'Aprovação desfeita.')}>Desfazer aprovação</button>}
                      {!data.manual && (
                        <button type="button" className="occ-btn" disabled={!canGenerate}
                          onClick={() => { if (confirm('Gerar a fala deste capítulo inteira de novo?')) void run(() => generate(c, data.parts.map((p) => p.id)), 'Fala gerada de novo.'); }}>
                          Gerar de novo
                        </button>
                      )}
                      <small className="occ-reader-time">{clock(chapterSeconds(data))}</small>
                    </>
                  )}
                </div>

                {data.manual ? (
                  <div className="occ-reader-manual">
                    <p>Este capítulo usa um áudio enviado por você.</p>
                    <button type="button" className="occ-btn" disabled={busy} onClick={() => { if (confirm('Remover o áudio enviado?')) void run(() => putChapter({ ...data, manual: undefined }), 'Áudio removido.'); }}>Remover áudio</button>
                  </div>
                ) : (
                  <div className="occ-reader-text">
                    {paragraphs(c.text, data.parts).map((para, i) => (
                      <p key={i}>
                        {para.map((part) => (
                          <span
                            key={part.id}
                            className="occ-reader-sentence"
                            data-playing={playingPartId === part.id || undefined}
                            data-working={progress?.partId === part.id || undefined}
                            data-missing={!part.src || undefined}
                            data-weak={(part.quality !== undefined && part.quality < 0.85) || undefined}
                            data-picked={pick?.id === part.id || undefined}
                            title={part.quality !== undefined && part.quality < 0.85 ? 'Confira esta frase: a fala pode ter pulado ou trocado palavras.' : part.src ? 'Clique para ouvir a partir daqui' : undefined}
                            onClick={() => { setPicked({ chapterId: c.id, partId: part.id }); if (part.src && !busy) play(c, part.id); }}
                          >
                            {part.text}{' '}
                          </span>
                        ))}
                      </p>
                    ))}
                  </div>
                )}

                {pick && !data.manual && (
                  <div className="occ-reader-pick">
                    <small>Frase escolhida{pick.quality !== undefined ? ` · fidelidade ${Math.round(pick.quality * 100)}%` : ''}</small>
                    <button type="button" className="occ-btn" disabled={!canGenerate} onClick={() => void run(() => generate(c, [pick.id]), 'Frase regravada.')}>
                      {pick.src ? 'Regravar só esta frase' : 'Gravar esta frase'}
                    </button>
                    <button type="button" className="occ-icon-btn" aria-label="Fechar" onClick={() => setPicked(undefined)}><Icon name="x" size={13} /></button>
                  </div>
                )}

                <label className="occ-reader-upload">
                  Prefere usar um áudio seu?
                  <input
                    type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac" disabled={busy || !ready}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file || (data.manual && !confirm('Substituir o áudio atual?'))) return;
                      void run(() => importAudio(c, file), 'Áudio enviado. Ouça e aprove.');
                    }}
                  />
                </label>
              </section>
            );
          })}
        </article>
      </div>
    </section>
  );
}
