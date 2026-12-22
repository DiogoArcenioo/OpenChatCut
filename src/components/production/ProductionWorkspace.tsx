import { useCallback, useEffect, useRef, useState } from 'react';
import { navigateTo } from '../../app/appShell';
import { kvGetFresh } from '../../persist/sharedKv';
import { Icon, type IconName } from '../icons';
import { readScript, type ScriptProject } from '../scripts/scriptProjects';
import { ModeToggle } from '../settings/ModeToggle';
import { GuidedHelp } from '../help/GuidedHelp';
import type { GuideId } from '../help/guideContent';
import { chaptersOf, durationLabel, initialProduction, readProduction, replaceSource, saveProduction, selectedWords, sourceChanged, type Chapter, type Production } from './productionModel';
import { ProfileSelection } from '../profiles/EditingProfiles';
import { FinalAssembly } from './FinalAssembly';
import { ChapterDirector } from './ChapterDirector';
import { NarrationPanel } from './NarrationPanel';
import { ProductionMedia } from './ProductionMedia';
import { chapterAudio, isApproved, loadNarration } from './narrationModel';
import { loadMedia } from './productionMediaModel';
import { availableMedia, loadPlans } from './storyboardModel';
import './production.css';

const STEPS = [
  { id: 'setup', label: 'Roteiro', icon: 'pencil', mission: 'Escolha os capítulos e aprove o roteiro' },
  { id: 'narration', label: 'Narração', icon: 'mic', mission: 'Gere a fala de cada capítulo e aprove' },
  { id: 'media', label: 'Imagens', icon: 'image', mission: 'Busque e escolha as imagens do vídeo' },
  { id: 'direction', label: 'Cenas', icon: 'film', mission: 'Crie as cenas de cada capítulo e aprove' },
  { id: 'final', label: 'Vídeo', icon: 'video', mission: 'Monte os capítulos e o vídeo final' },
] as const satisfies readonly { id: GuideId; label: string; icon: IconName; mission: string }[];
type Step = typeof STEPS[number]['id'];
type Score = Record<Step, { done: number; total: number }>;

export function ProductionRoute({ id }: { id: string }) {
  const [data, setData] = useState<{ script: ScriptProject; production: Production }>();
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    void Promise.all([readScript(id), readProduction(id)]).then(([script, production]) => {
      if (!alive) return;
      if (!script) { setError('Roteiro não encontrado.'); return; }
      setData({ script, production: production ?? initialProduction(script) });
    }).catch(() => { if (alive) setError('Não foi possível carregar a produção.'); });
    return () => { alive = false; };
  }, [id]);
  if (!data) return <main className="occ-production"><button className="occ-btn" onClick={() => navigateTo('#/')}>← Projetos</button><p role="status">{error || 'Carregando produção…'}</p></main>;
  return <ProductionWorkspace script={data.script} initial={data.production} />;
}

/** Lê o andamento de cada etapa a partir do que já foi salvo. */
async function measure(p: Production, chapters: Chapter[]): Promise<Score> {
  const [narration, media, plans, finals] = await Promise.all([
    loadNarration(p.scriptId), loadMedia(p.scriptId), loadPlans(p.scriptId),
    kvGetFresh<unknown[]>(`writing-final-versions:${p.scriptId}`),
  ]);
  const n = chapters.length;
  const count = (f: (c: Chapter) => boolean) => chapters.filter(f).length;
  const built = count((c) => !!plans[c.id]?.projectId);
  return {
    setup: { done: p.approved ? 1 : 0, total: 1 },
    narration: { done: count((c) => isApproved(chapterAudio(narration, c))), total: n },
    media: { done: count((c) => availableMedia(c, media).length > 0), total: n },
    direction: { done: count((c) => !!plans[c.id]?.approved), total: n },
    // Montar cada capítulo vale metade; o vídeo final completo, a outra metade.
    final: { done: finals?.length ? n * 2 : built, total: n * 2 },
  };
}

function ProductionWorkspace({ script, initial }: { script: ScriptProject; initial: Production }) {
  const [p, setP] = useState(initial);
  const [step, setStep] = useState<Step>(initial.approved ? 'narration' : 'setup');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [score, setScore] = useState<Score>();
  const [tick, setTick] = useState(0);
  const pending = useRef(false);
  const changed = sourceChanged(p, script);
  const allChapters = chaptersOf(p.source);
  const chapters = allChapters.filter((c) => p.selectedIds.includes(c.id));
  const words = selectedWords(p);
  const chapterKey = chapters.map((c) => c.id).join('|');

  const refreshScore = useCallback(() => {
    void measure(p, chapters).then(setScore).catch(() => undefined);
    // chapters deriva de p; a chave evita recalcular a cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p, chapterKey]);
  useEffect(() => { refreshScore(); }, [refreshScore, step, tick]);
  const changedSomething = useCallback(() => setTick((t) => t + 1), []);

  const index = STEPS.findIndex((s) => s.id === step);
  function go(next: Step) { setStep(next); requestAnimationFrame(() => document.querySelector('.occ-production')?.scrollTo({ top: 0, behavior: 'smooth' })); }

  async function commit(next: Production) {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError('');
    try { const snapshot = { ...next, updatedAt: Date.now() }; await saveProduction(snapshot); setP(snapshot); setSaved(true); } catch { setError('Não foi possível salvar. Tente novamente.'); } finally { pending.current = false; setBusy(false); }
  }

  const fraction = (s: Step) => { const v = score?.[s]; return v && v.total ? Math.min(1, v.done / v.total) : 0; };
  const overall = Math.round((STEPS.reduce((n, s) => n + fraction(s.id), 0) / STEPS.length) * 100);
  const completed = STEPS.filter((s) => fraction(s.id) >= 1).length;
  const nextUndone = STEPS.find((s) => fraction(s.id) < 1);
  const next = STEPS[index + 1];

  return (
    <main className="occ-production">
      <header className="occ-production-header occ-appbar">
        <button className="occ-icon-btn" title="Projetos" aria-label="Projetos" disabled={busy} onClick={() => navigateTo('#/')}><Icon name="home" size={15} /></button>
        <span className="occ-appbar-divider" />
        <span className="occ-appbar-title"><small>Produção</small><strong>{p.source.title || 'Sem título'}</strong></span>
        <ModeToggle />
        <GuidedHelp screen={step} label="Como funciona" />
        <span role="status" className="occ-save-state" data-state={busy ? 'saving' : saved ? 'saved' : 'idle'}>{busy ? 'Salvando…' : saved ? 'Salvo' : ''}</span>
        <button className="occ-btn" disabled={busy} onClick={() => navigateTo(`#/script/${script.id}`)}><Icon name="pencil" size={13} /> Editar roteiro</button>
      </header>

      <div className="occ-production-content">
        <div className="occ-quest-head">
          <div>
            <h1>{p.source.title || 'Sem título'}</h1>
            <small>{chapters.length} {chapters.length === 1 ? 'capítulo' : 'capítulos'} · {words} palavras · cerca de {durationLabel(words, p.wordsPerMinute)} de narração</small>
          </div>
          <div className="occ-quest-score" title={`${completed} de ${STEPS.length} etapas concluídas`}>
            <div className="occ-quest-ring" style={{ ['--pct' as string]: `${overall}%` }}><b>{overall}%</b></div>
            <span><b>{completed} de {STEPS.length}</b><small>etapas concluídas</small></span>
          </div>
        </div>

        <nav className="occ-quest-map" aria-label="Etapas da produção">
          {STEPS.map((s, i) => {
            const f = fraction(s.id);
            const v = score?.[s.id];
            return (
              <button key={s.id} type="button" className="occ-quest-step" aria-current={step === s.id ? 'step' : undefined} data-done={f >= 1 || undefined} data-next={nextUndone?.id === s.id || undefined} disabled={busy} onClick={() => go(s.id)}>
                <span className="occ-quest-node">{f >= 1 ? <Icon name="check" size={15} /> : <Icon name={s.icon} size={15} />}</span>
                <span className="occ-quest-label"><b>{i + 1}. {s.label}</b><small>{f >= 1 ? 'Concluído' : v && v.total > 1 ? `${s.id === 'final' ? Math.min(v.done, v.total / 2) : v.done} de ${s.id === 'final' ? v.total / 2 : v.total}` : nextUndone?.id === s.id ? 'Próxima' : 'A fazer'}</small></span>
                <span className="occ-quest-fill" style={{ width: `${f * 100}%` }} />
              </button>
            );
          })}
        </nav>

        <p className="occ-quest-mission"><Icon name="sparkles" size={13} /> {STEPS[index]!.mission}</p>

        {error && <p role="alert" className="occ-production-notice">{error}</p>}
        {changed && (
          <div className="occ-production-notice">
            O roteiro foi editado depois que esta produção começou. A produção continua usando a versão anterior.
            <button className="occ-btn" disabled={busy} onClick={() => { if (window.confirm('Usar o roteiro novo? A aprovação do roteiro será refeita.')) void commit(replaceSource(p, script)); }}>Usar roteiro novo</button>
          </div>
        )}

        <div className="occ-stage-panel" hidden={step !== 'setup'}>
          <section className="occ-flow">
            <div className="occ-flow-card" data-state={p.approved ? 'approved' : 'review'}>
              <header><strong>Quais capítulos entram no vídeo?</strong>{p.approved && <span className="occ-flow-chip" data-state="approved">✓ Roteiro aprovado</span>}</header>
              <div className="occ-setup-chapters">
                {allChapters.map((c) => (
                  <label className="occ-production-chapter" key={c.id}>
                    <input type="checkbox" checked={p.selectedIds.includes(c.id)} disabled={busy || p.approved || !c.words}
                      onChange={(e) => void commit({ ...p, selectedIds: e.target.checked ? [...p.selectedIds, c.id] : p.selectedIds.filter((id) => id !== c.id) })} />
                    <span>{c.title}<small>{c.words} palavras · {durationLabel(c.words, p.wordsPerMinute)}</small></span>
                  </label>
                ))}
              </div>
              <div className="occ-flow-actions">
                {p.approved
                  ? <button type="button" className="occ-btn" disabled={busy} onClick={() => void commit({ ...p, approved: false, status: 'draft' })}>Mudar capítulos</button>
                  : <button type="button" className="occ-btn occ-btn--primary occ-reader-cta" disabled={busy || !words || changed}
                    onClick={() => void commit({ ...p, approved: true, status: 'active' }).then(() => go('narration'))}><Icon name="check" size={14} /> Aprovar roteiro e começar</button>}
              </div>
            </div>
            <div className="occ-flow-card"><ProfileSelection profile={p.profile} disabled={busy} onApply={(profile) => commit({ ...p, profile })} /></div>
            <details className="occ-flow-advanced">
              <summary>Ritmo da narração (opcional)</summary>
              <div className="occ-production-config">
                <label>Ritmo usado para estimar a duração
                  <select value={p.wordsPerMinute} disabled={busy} onChange={(e) => void commit({ ...p, wordsPerMinute: Number(e.target.value) })}>
                    {[110, 125, 145, 160, 180].map((n) => <option key={n} value={n}>{n} palavras/min</option>)}
                  </select>
                </label>
              </div>
            </details>
          </section>
        </div>
        <div className="occ-stage-panel" hidden={step !== 'narration'}>
          <NarrationPanel key={`voice-${p.source.updatedAt}`} scriptId={script.id} chapters={chapters} onChanged={changedSomething} />
        </div>
        <div className="occ-stage-panel" hidden={step !== 'media'}>
          <ProductionMedia key={p.source.updatedAt} scriptId={script.id} chapters={chapters} profile={p.profile} onChanged={changedSomething} />
        </div>
        <div className="occ-stage-panel" hidden={step !== 'direction'}>
          <ChapterDirector key={`scenes-${p.source.updatedAt}`} production={p} chapters={chapters} mode="direction" active={step === 'direction'} onChanged={changedSomething} />
        </div>
        <div className="occ-stage-panel" hidden={step !== 'final'}>
          <ChapterDirector key={`assembly-${p.source.updatedAt}`} production={p} chapters={chapters} mode="assembly" active={step === 'final'} onChanged={changedSomething} />
          <FinalAssembly production={p} chapters={chapters} disabled={busy || changed} active={step === 'final'} tick={tick} />
        </div>

        <footer className="occ-step-footer">
          <button className="occ-btn" disabled={busy || index === 0} onClick={() => go(STEPS[index - 1]!.id)}>← Voltar</button>
          <small>Etapa {index + 1} de {STEPS.length}</small>
          {next
            ? <button className="occ-btn occ-btn--primary occ-next" disabled={busy} onClick={() => go(next.id)}>Próxima: {next.label} →</button>
            : <span />}
        </footer>
      </div>
    </main>
  );
}
