import { useEffect, useRef, useState, useSyncExternalStore, type DragEvent } from 'react';
import type { EditMeasures, EditStudyPhase, FrameSheet } from '../../../shared/edit-study';
import { askWithImages, sightedModel } from '../../agent/askWithImages';
import { getAgentModelSnapshot, subscribeAgentModels } from '../../agent/model-selection';
import { Icon } from '../icons';
import { NeedsReaderError, studyVideo, type StudySource } from './editStudyClient';
import { saveProfile, type EditingProfile, type StyleLesson } from './profileModel';
import { explainVideo, learnStyle, measuredExplanation, referenceOf, type StudiedVideo } from './styleLearning';

const PHASES: Record<EditStudyPhase | 'sending' | 'explaining', string> = {
  sending: 'Recebendo o vídeo', downloading: 'Baixando o vídeo do YouTube', queued: 'Preparando', cuts: 'Procurando os cortes',
  sound: 'Medindo o som', frames: 'Separando quadros', explaining: 'A IA está vendo os quadros e escrevendo a explicação',
  done: 'Pronto', failed: '', cancelled: '',
};
interface Studied extends StudiedVideo { sheets: FrameSheet[] }
const seconds = (ms: number) => `${(Math.round(ms / 100) / 10).toLocaleString('pt-BR')} s`;

export function MeasureStrip({ measures: m }: { measures: EditMeasures }) {
  const top = Math.max(...m.pace, 1);
  return (
    <div className="occ-measures">
      <dl className="occ-facts">
        <div><dt>Plano típico</dt><dd>{seconds(m.medianShotMs)}</dd></div>
        <div><dt>Cortes por minuto</dt><dd>{m.cutsPerMinute.toLocaleString('pt-BR')}</dd></div>
        <div><dt>Plano na abertura</dt><dd>{seconds(m.openingShotMs)}</dd></div>
      </dl>
      <figure className="occ-pace">
        <div role="img" aria-label={`Cortes por minuto do começo ao fim: ${m.pace.join(', ')}`}>
          {m.pace.map((v, i) => <i key={i} title={`${v.toLocaleString('pt-BR')} cortes/min`} style={{ height: `${Math.max(4, (v / top) * 100)}%` }} />)}
        </div>
        <figcaption>Quantidade de cortes, do começo ao fim</figcaption>
      </figure>
    </div>
  );
}

export function Lessons({ lessons }: { lessons: readonly StyleLesson[] }) {
  return <dl className="occ-lessons">{lessons.map((l, i) => <div key={i}><dt>{l.topic}</dt><dd>{l.text}</dd></div>)}</dl>;
}

/** Study reference videos and turn them into a new style, or teach an existing one. */
export function EditStudy({ target, onReview, onSaved, onCancel }: {
  target?: EditingProfile; onReview: (profile: EditingProfile) => void; onSaved: (profiles: EditingProfile[]) => void; onCancel: () => void;
}) {
  useSyncExternalStore(subscribeAgentModels, getAgentModelSnapshot);
  const model = sightedModel();
  const [videos, setVideos] = useState<Studied[]>([]);
  const [link, setLink] = useState('');
  const [name, setName] = useState('');
  const [step, setStep] = useState<{ phase: keyof typeof PHASES; ratio: number }>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [askReader, setAskReader] = useState(false);
  const [dragging, setDragging] = useState(false);
  const work = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => () => work.current?.abort(), []);
  const busy = !!step || saving;

  async function study(source: StudySource) {
    if (work.current) return;
    const controller = new AbortController();
    work.current = controller;
    setError(''); setNote(''); setAskReader(false);
    try {
      const result = await studyVideo(source, (phase, ratio) => setStep({ phase, ratio }), controller.signal);
      let explanation = measuredExplanation(result.measures);
      if (sightedModel().ready) {
        setStep({ phase: 'explaining', ratio: 0 });
        try { explanation = await explainVideo(result, askWithImages, controller.signal); }
        catch (e) {
          controller.signal.throwIfAborted();
          setNote(`A IA não conseguiu explicar este vídeo, então a explicação abaixo usa só as medições. ${e instanceof Error ? e.message : ''}`);
        }
      }
      setVideos((list) => [...list, { ...referenceOf(result, explanation), sheets: result.sheets }]);
      setName((current) => current || result.title.slice(0, 60));
      setLink('');
    } catch (e) {
      if (controller.signal.aborted) return;
      if (e instanceof NeedsReaderError) setAskReader(true);
      else setError(e instanceof Error ? e.message : 'Não consegui analisar esse vídeo.');
    } finally {
      if (work.current === controller) work.current = null;
      setStep(undefined);
    }
  }
  function drop(event: DragEvent) {
    event.preventDefault(); setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file && !busy) void study({ file });
  }
  async function finish(review: boolean) {
    if (busy || !videos.length) return;
    const controller = new AbortController();
    work.current = controller;
    setSaving(true); setError('');
    try {
      const build = (ask: typeof askWithImages | null) => learnStyle({ target, name: name.trim(), videos, ask, signal: controller.signal });
      const profile = await build(sightedModel().ready ? askWithImages : null).catch((e: unknown) => {
        controller.signal.throwIfAborted();
        console.warn('[edit-study] combining without the AI', e);
        return build(null);
      });
      if (review || target) onReview(profile); else onSaved(await saveProfile(profile));
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Não consegui salvar o estilo.');
    } finally {
      if (work.current === controller) work.current = null;
      setSaving(false);
    }
  }
  function leave() {
    if (videos.length && !window.confirm('Sair sem salvar o que foi analisado?')) return;
    onCancel();
  }

  return (
    <section className="occ-study">
      <div className="occ-profiles-head">
        <button type="button" className="occ-btn" onClick={leave}>Voltar</button>
        <h2 className="occ-section-title">{target ? `Ensinar mais ao estilo “${target.name}”` : 'Aprender um estilo com um vídeo'}</h2>
      </div>

      <div className="occ-study-source" data-dragging={dragging || undefined} onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={drop}>
        {step ? (
          <div className="occ-study-progress" role="status">
            <strong>{PHASES[step.phase]}…</strong>
            {step.phase === 'explaining' ? <progress /> : <progress value={step.ratio} max={1} />}
            <button type="button" className="occ-btn" onClick={() => work.current?.abort()}>Cancelar</button>
          </div>
        ) : (
          <>
            <form onSubmit={(e) => { e.preventDefault(); if (link.trim() && !busy) void study({ url: link.trim() }); }}>
              <label className="occ-field"><span>{videos.length ? 'Analisar mais um vídeo' : 'Link do YouTube'}</span>
                <span className="occ-study-link"><input value={link} placeholder="https://www.youtube.com/watch?v=…" disabled={saving} onChange={(e) => { setLink(e.target.value); setAskReader(false); }} />
                  <button className="occ-btn occ-btn--primary" disabled={!link.trim() || busy}>Analisar</button></span>
              </label>
            </form>
            <p>ou <button type="button" className="occ-study-file" disabled={busy} onClick={() => picker.current?.click()}>escolha um vídeo do computador</button>. Você também pode arrastar o mp4 para cá.</p>
            <input ref={picker} type="file" accept="video/*" hidden onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void study({ file }); }} />
          </>
        )}
        {askReader && (
          <div className="occ-study-reader" role="alert">
            <p>Para ler links do YouTube, o app precisa baixar uma vez o yt-dlp, um programa gratuito (cerca de 25 MB no Windows, da página oficial). Use só com vídeos que você pode baixar.</p>
            <button type="button" className="occ-btn occ-btn--primary" onClick={() => void study({ url: link.trim(), installReader: true })}>Baixar e analisar</button>
          </div>
        )}
        {error && <p className="occ-study-error" role="alert">{error}</p>}
        {!model.ready && <p className="occ-study-note">{model.reason} Dá para analisar mesmo assim, mas a explicação vai usar só as medições: ritmo, cortes, cor e som.</p>}
      </div>
      {note && <p className="occ-study-note" role="status">{note}</p>}

      {videos.map((video) => (
        <article key={video.reference.id} className="occ-study-result">
          <header><h3>{video.reference.title}</h3>
            <button type="button" className="occ-icon-btn occ-icon-btn--danger" title="Tirar da análise" aria-label={`Tirar ${video.reference.title}`} disabled={busy} onClick={() => setVideos((list) => list.filter((v) => v !== video))}><Icon name="trash" size={15} /></button></header>
          {video.reference.summary && <p className="occ-study-summary">{video.reference.summary}</p>}
          <MeasureStrip measures={video.reference.measures} />
          <Lessons lessons={video.reference.lessons} />
          <div className="occ-study-sheets">{video.sheets.map((sheet) => (
            <details key={sheet.label}><summary>Quadros: {sheet.label.toLowerCase()}</summary><img src={`data:image/jpeg;base64,${sheet.base64}`} alt={`Quadros do vídeo, ${sheet.label.toLowerCase()}`} /></details>
          ))}</div>
        </article>
      ))}

      {videos.length > 0 && (
        <div className="occ-study-save">
          {!target && <label className="occ-field"><span>Nome do estilo</span><input value={name} maxLength={60} disabled={busy} onChange={(e) => setName(e.target.value)} /></label>}
          {saving && <span role="status">Juntando o que foi aprendido…</span>}
          <span className="occ-spacer" />
          {!target && <button type="button" className="occ-btn" disabled={busy || !name.trim()} onClick={() => void finish(true)}>Revisar antes</button>}
          <button type="button" className="occ-btn occ-btn--primary" disabled={busy || (!target && !name.trim())} onClick={() => void finish(false)}>{target ? 'Juntar ao estilo e revisar' : 'Salvar estilo'}</button>
        </div>
      )}
    </section>
  );
}
