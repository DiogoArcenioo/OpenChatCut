import { useEffect, useRef, useState } from 'react';
import { kvGetFresh } from '../../persist/sharedKv';
import { createProject, listProjects } from '../../persist/projectStore';
import { Icon } from '../icons';
import { ChapterReview } from './ChapterReview';
import { SoundDirection } from './SoundDirection';
import { soundAssets, soundSignature } from './soundCore';
import { MotionLibrary } from './MotionLibrary';
import { chapterAudio, isApproved, loadNarration, type NarrationState } from './narrationModel';
import { loadMedia, type SavedMedia } from './productionMediaModel';
import {
  availableMedia, canAssemble, loadPlans, localScenes, planSignature, savePlans, speechBeats, validateScenes,
  type ChapterPlan, type Scene,
} from './storyboardModel';
import { planWithAI } from './storyboardAI';
import { assembleChapter } from './chapterAssembly';
import type { Production, Chapter } from './productionModel';
import './chapterDirector.css';

const clock = (frame: number) => { const s = Math.floor(frame / 30); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const MOTION_LABEL: Record<Scene['motion'], string> = { none: 'Nenhum', title: 'Título', date: 'Data', concept: 'Conceito', custom: 'Motion exclusivo' };

function Thumb({ item }: { item?: SavedMedia }) {
  if (!item?.localSrc) return <div className="occ-scene-thumb is-empty"><Icon name="sparkles" size={18} /><small>Motion gráfico</small></div>;
  if (item.kind === 'video') return <video className="occ-scene-thumb" src={item.localSrc} muted preload="metadata" />;
  return <img className="occ-scene-thumb" src={item.localSrc} alt={item.title ?? 'Mídia da cena'} loading="lazy" />;
}

export function ChapterDirector({ production: p, chapters, mode = 'direction', active = true, onChanged }: {
  production: Production; chapters: Chapter[]; mode?: 'direction' | 'assembly'; active?: boolean; onChanged?: () => void;
}) {
  const [plans, setPlans] = useState<Record<string, ChapterPlan>>({});
  const [narration, setNarration] = useState<NarrationState>();
  const [media, setMedia] = useState<SavedMedia[]>([]);
  const [busy, setBusy] = useState<string>();
  const [message, setMessage] = useState('');
  const [expanded, setExpanded] = useState('');
  const guard = useRef(false);

  async function refresh() {
    const [a, m, s] = await Promise.all([loadNarration(p.scriptId), loadMedia(p.scriptId), loadPlans(p.scriptId)]);
    setNarration(a); setMedia(m); setPlans(s);
  }
  useEffect(() => {
    if (active && !guard.current) void refresh().catch(() => setMessage('Não foi possível carregar os dados do projeto.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.scriptId, mode, active]);

  async function run(key: string, fn: () => Promise<string | void>) {
    if (guard.current) return;
    guard.current = true; setBusy(key); setMessage('');
    try { const done = await fn(); if (done) setMessage(done); onChanged?.(); } catch (e) { setMessage(e instanceof Error ? e.message : 'Falha na operação.'); } finally { guard.current = false; setBusy(undefined); }
  }
  async function store(plan: ChapterPlan) {
    const all = await loadPlans(p.scriptId);
    const next = { ...all, [plan.chapterId]: plan };
    await savePlans(p.scriptId, next);
    setPlans(next);
  }

  /** Um botão só: usa a proposta do agente (MCP) se houver, senão a IA configurada, senão regras automáticas. */
  async function createScenes(c: Chapter) {
    const a = chapterAudio(await loadNarration(p.scriptId), c);
    const m = availableMedia(c, await loadMedia(p.scriptId));
    const beats = speechBeats(c, a, p.wordsPerMinute);
    if (!beats.length) throw new Error('Capítulo vazio.');
    if (beats.length > 250) throw new Error('Este capítulo é longo demais. Divida-o em partes menores no roteiro.');
    const signature = planSignature(c, a, p, m);
    let scenes: Scene[]; let origin: ChapterPlan['origin'] = 'ai'; let how: string;
    const proposal = await kvGetFresh<{ chapterId: string; signature: string; scenes: unknown }>(`writing-mcp-proposal:${p.scriptId}:${c.id}`);
    if (proposal?.chapterId === c.id && proposal.signature === signature) {
      scenes = validateScenes(proposal.scenes, beats, m); how = 'pelo agente de IA conectado';
    } else {
      try { setMessage('A IA está planejando as cenas…'); scenes = await planWithAI(p, c, beats, m); how = 'pela IA'; } catch {
        scenes = localScenes(beats, m); origin = 'local'; how = 'automaticamente';
      }
    }
    await store({ version: 1, chapterId: c.id, signature, beats, scenes, origin, approved: false, projectId: plans[c.id]?.projectId, updatedAt: Date.now() });
    setExpanded(c.id);
    await refresh();
    return `Cenas de “${c.title}” criadas ${how}. Confira e aprove.`;
  }

  async function edit(plan: ChapterPlan, scene: Scene, patch: Partial<Scene>) {
    await store({ ...plan, scenes: plan.scenes.map((s) => (s.beatId === scene.beatId ? { ...s, ...patch } : s)), approved: false, updatedAt: Date.now() });
  }

  async function build(c: Chapter, plan: ChapterPlan) {
    const a = chapterAudio(await loadNarration(p.scriptId), c);
    const all = await loadMedia(p.scriptId);
    const m = availableMedia(c, all);
    if (plan.signature !== planSignature(c, a, p, m)) throw new Error('A narração ou as imagens mudaram. Refaça as cenas deste capítulo.');
    validateScenes(plan.scenes, plan.beats, m);
    const sounds = soundAssets(c.id, all);
    if (plan.sound && plan.sound.signature !== soundSignature(plan.beats, sounds, p.profile)) throw new Error('O plano de som ficou desatualizado. Remova-o ou importe de novo.');
    const doc = assembleChapter(plan, a, m, p.profile, sounds);
    const project = await createProject(`${p.source.title} — ${c.title}`, doc, { description: `Capítulo de ${p.source.title} · cenas aprovadas` });
    await store({ ...plan, projectId: project.id, updatedAt: Date.now() });
    return `“${c.title}” montado! Abra no editor para conferir.`;
  }

  async function openProject(id: string) {
    if (!(await listProjects()).some((x) => x.id === id)) throw new Error('O vídeo deste capítulo não foi encontrado.');
    window.location.hash = `#/editor/${id}`;
    window.location.reload();
  }

  const rows = chapters.map((c) => {
    const plan = plans[c.id];
    const a = narration ? chapterAudio(narration, c) : undefined;
    const m = availableMedia(c, media);
    const stale = !!plan && !!a && plan.signature !== planSignature(c, a, p, m);
    return { c, plan, a, m, stale, voiced: !!a && isApproved(a) };
  });

  if (mode === 'direction') {
    const approved = rows.filter((r) => r.plan?.approved && !r.stale).length;
    return (
      <section className="occ-flow">
        <div className="occ-flow-quest">
          <span className="occ-flow-quest-icon"><Icon name="film" size={16} /></span>
          <div><strong>Monte as cenas</strong><small>{approved} de {chapters.length} capítulos com cenas aprovadas</small></div>
          <div className="occ-flow-meter" aria-hidden="true"><span style={{ width: `${chapters.length ? (approved / chapters.length) * 100 : 0}%` }} /></div>
        </div>
        <p className="occ-flow-lead">Cada frase da narração vira uma cena com uma imagem ou um motion gráfico. Clique em <b>Criar cenas</b> e depois confira.</p>
        <p role="status" className="occ-flow-status">{message}</p>
        {rows.map(({ c, plan, m, stale, voiced }) => {
          const state = !plan ? 'empty' : stale ? 'stale' : plan.approved ? 'approved' : 'review';
          const working = busy === c.id;
          return (
            <article key={c.id} className="occ-flow-card" data-state={state}>
              <header>
                <strong>{c.title}</strong>
                <span className="occ-flow-chip" data-state={working ? 'working' : state}>
                  {working ? 'Criando…' : state === 'approved' ? '✓ Cenas aprovadas' : state === 'review' ? 'Confira as cenas' : state === 'stale' ? 'Narração ou imagens mudaram' : 'Sem cenas'}
                </span>
              </header>
              <small className="occ-flow-meta">{voiced ? '✓ Narração aprovada' : '• Narração ainda não aprovada'} · {m.length} {m.length === 1 ? 'imagem pronta' : 'imagens prontas'}</small>
              <div className="occ-flow-actions">
                {(!plan || stale) && (
                  <button type="button" className="occ-btn occ-btn--primary" disabled={!!busy || !narration}
                    onClick={() => void run(c.id, () => createScenes(c))}><Icon name="sparkles" size={13} /> {stale ? 'Refazer cenas' : 'Criar cenas'}</button>
                )}
                {plan && !stale && (
                  <>
                    <button type="button" className="occ-btn" onClick={() => setExpanded(expanded === c.id ? '' : c.id)}>
                      {expanded === c.id ? 'Esconder cenas' : `Ver ${plan.scenes.length} cenas`}
                    </button>
                    {plan.approved
                      ? <button type="button" className="occ-btn" disabled={!!busy} onClick={() => void run(c.id, async () => { await store({ ...plan, approved: false }); })}>Desfazer aprovação</button>
                      : <button type="button" className="occ-btn occ-btn--primary" disabled={!!busy} onClick={() => void run(c.id, async () => { validateScenes(plan.scenes, plan.beats, m); await store({ ...plan, approved: true }); return 'Cenas aprovadas!'; })}><Icon name="check" size={13} /> Aprovar cenas</button>}
                    <button type="button" className="occ-btn" disabled={!!busy} onClick={() => { if (confirm('Criar as cenas de novo? As cenas atuais serão substituídas.')) void run(c.id, () => createScenes(c)); }}>Refazer</button>
                  </>
                )}
              </div>
              {!voiced && !plan && <small className="occ-flow-hint">Dica: aprove a narração antes, para as cenas acompanharem o tempo real da fala.</small>}
              {plan && !stale && expanded === c.id && (
                <div className="occ-scene-grid">
                  {plan.beats.map((b, i) => {
                    const s = plan.scenes.find((x) => x.beatId === b.id)!;
                    return (
                      <div key={b.id} className="occ-scene">
                        <Thumb item={m.find((x) => x.id === s.mediaId)} />
                        <div className="occ-scene-body">
                          <small className="occ-scene-time">Cena {i + 1} · {clock(b.start)}–{clock(b.end)}</small>
                          <p>{b.text}</p>
                          <label>Imagem
                            <select disabled={!!busy} value={s.mediaId ?? ''} onChange={(e) => void run(c.id, () => edit(plan, s, { mediaId: e.target.value || null, motion: e.target.value ? s.motion : s.motion === 'none' ? 'concept' : s.motion }))}>
                              <option value="">Sem imagem (motion)</option>
                              {m.map((x) => <option key={x.id} value={x.id}>{x.title ?? x.query}</option>)}
                            </select>
                          </label>
                          <details>
                            <summary>Mais ajustes</summary>
                            <label>Motion
                              <select disabled={!!busy} value={s.motion} onChange={(e) => void run(c.id, () => edit(plan, s, { motion: e.target.value as Scene['motion'] }))}>
                                {(['none', 'title', 'date', 'concept', 'custom'] as const).filter((x) => x !== 'none' || s.mediaId).map((x) => <option key={x} value={x}>{MOTION_LABEL[x]}</option>)}
                              </select>
                            </label>
                            <label>Texto na tela
                              <input key={s.label} defaultValue={s.label} disabled={!!busy} onBlur={(e) => { if (e.target.value !== s.label) void run(c.id, () => edit(plan, s, { label: e.target.value })); }} />
                            </label>
                            {s.motion === 'custom' && (
                              <label>Como deve ser o motion
                                <textarea key={s.motionBrief ?? ''} rows={3} maxLength={3000} defaultValue={s.motionBrief ?? ''} disabled={!!busy} onBlur={(e) => { if (e.target.value !== s.motionBrief) void run(c.id, () => edit(plan, s, { motionBrief: e.target.value })); }} />
                              </label>
                            )}
                            {s.reason && <small>{s.reason}</small>}
                          </details>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </article>
          );
        })}
      </section>
    );
  }

  const built = rows.filter((r) => r.plan?.projectId && !r.stale).length;
  return (
    <section className="occ-flow">
      <div className="occ-flow-quest">
        <span className="occ-flow-quest-icon"><Icon name="video" size={16} /></span>
        <div><strong>Monte o vídeo</strong><small>{built} de {chapters.length} capítulos montados</small></div>
        <div className="occ-flow-meter" aria-hidden="true"><span style={{ width: `${chapters.length ? (built / chapters.length) * 100 : 0}%` }} /></div>
      </div>
      <p className="occ-flow-lead">Monte cada capítulo, confira no editor e depois junte tudo no vídeo final.</p>
      <p role="status" className="occ-flow-status">{message}</p>
      {rows.map(({ c, plan, a, stale, voiced }) => {
        const scenesOk = !!plan?.approved && !stale;
        const ready = scenesOk && !!a && canAssemble(a, plan!.beats);
        const hasVideo = !!plan?.projectId;
        const steps = [
          { label: 'Narração', done: voiced },
          { label: 'Cenas', done: scenesOk },
          { label: 'Montado', done: hasVideo && !stale },
        ];
        return (
          <article key={c.id} className="occ-flow-card" data-state={hasVideo && !stale ? 'approved' : ready ? 'review' : 'empty'}>
            <header><strong>{c.title}</strong></header>
            <ol className="occ-flow-checks">{steps.map((s) => <li key={s.label} data-done={s.done || undefined}>{s.done ? '✓' : '○'} {s.label}</li>)}</ol>
            <div className="occ-flow-actions">
              {!voiced ? <small className="occ-flow-hint">Aprove a narração deste capítulo na etapa Narração.</small>
                : !scenesOk ? <small className="occ-flow-hint">Crie e aprove as cenas deste capítulo na etapa Cenas.</small>
                  : !ready ? <small className="occ-flow-hint">A narração precisa estar completa para montar.</small>
                    : hasVideo ? (
                      <>
                        <button type="button" className="occ-btn occ-btn--primary" disabled={!!busy} onClick={() => void run(c.id, () => openProject(plan.projectId!))}><Icon name="film" size={13} /> Abrir no editor</button>
                        <button type="button" className="occ-btn" disabled={!!busy} onClick={() => { if (confirm('Montar uma nova versão? A versão anterior fica guardada.')) void run(c.id, () => build(c, plan)); }}>Montar de novo</button>
                      </>
                    ) : (
                      <button type="button" className="occ-btn occ-btn--primary" disabled={!!busy} onClick={() => void run(c.id, () => build(c, plan))}>
                        <Icon name="video" size={13} /> {busy === c.id ? 'Montando…' : 'Montar capítulo'}
                      </button>
                    )}
            </div>
            {plan && hasVideo && (
              <ChapterReview key={plan.projectId} scriptId={p.scriptId} plan={plan} disabled={!!busy || stale} onApproved={onChanged} />
            )}
            {plan && scenesOk && (
              <details className="occ-flow-advanced">
                <summary>Trilha e efeitos sonoros (opcional)</summary>
                <SoundDirection scriptId={p.scriptId} chapter={plan} media={media} profile={p.profile} disabled={!!busy || stale}
                  onChange={async (sound) => { await store({ ...plan, sound, updatedAt: Date.now() }); }} />
              </details>
            )}
          </article>
        );
      })}
      <details className="occ-flow-advanced">
        <summary>Biblioteca de motions aprovados</summary>
        <MotionLibrary projects={chapters.flatMap((c) => (plans[c.id]?.projectId ? [{ id: plans[c.id]!.projectId!, title: c.title }] : []))} />
      </details>
    </section>
  );
}
