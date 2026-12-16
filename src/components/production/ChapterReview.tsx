import { useState } from 'react';
import { loadProject } from '../../persist/projectStore';
import { kvGetFresh, kvSet } from '../../persist/sharedKv';
import { technicalReview, canApproveReview, type Finding, type ReviewRecord } from './reviewCore';
import type { ChapterPlan } from './storyboardModel';

async function digest(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Verificação do capítulo montado. A checagem técnica é local; a revisão do agente
 * (MCP) é opcional e só bloqueia quando existe para esta versão e aponta problema grave.
 */
export function ChapterReview({ scriptId, plan, disabled, onApproved }: { scriptId: string; plan: ChapterPlan; disabled: boolean; onApproved?: () => void }) {
  const [findings, setFindings] = useState<Finding[]>();
  const [agent, setAgent] = useState<ReviewRecord>();
  const [approved, setApproved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const key = `writing-final-approval:${scriptId}:${plan.chapterId}`;

  async function inspect() {
    if (!plan.projectId) throw new Error('Monte o capítulo primeiro.');
    const doc = await loadProject(plan.projectId);
    const raw = await kvGetFresh<unknown>(`project:${plan.projectId}`);
    if (!doc || !raw) throw new Error('O vídeo deste capítulo não está disponível.');
    const revision = await digest(JSON.stringify(raw));
    const history = await kvGetFresh<ReviewRecord[]>(`writing-chapter-reviews:${scriptId}:${plan.chapterId}`) ?? [];
    const last = history.at(-1);
    const currentAgent = last?.projectId === plan.projectId && last.revision === revision ? last : undefined;
    const tech = technicalReview(doc, plan);
    const saved = await kvGetFresh<{ projectId: string; revision: string; planRevision?: string }>(key);
    const planRevision = await digest(JSON.stringify(plan));
    setFindings(tech); setAgent(currentAgent);
    setApproved(saved?.projectId === plan.projectId && saved.revision === revision && saved.planRevision === planRevision);
    return { tech, currentAgent, revision, planRevision };
  }

  async function run(approve: boolean) {
    if (busy) return;
    setBusy(true); setMessage('');
    try {
      const r = await inspect();
      const blocked = r.tech.some((f) => f.severity === 'blocker') || (r.currentAgent && !canApproveReview(r.currentAgent));
      if (!approve) { setMessage(blocked ? 'Há problemas para corrigir no editor antes de aprovar.' : 'Tudo certo na verificação. Assista ao capítulo e aprove.'); return; }
      if (blocked) throw new Error('Corrija os problemas apontados antes de aprovar.');
      if (!confirm('Você assistiu ao capítulo e está tudo certo com áudio e imagem? Aprovar esta versão?')) return;
      await kvSet(key, { projectId: plan.projectId, revision: r.revision, planRevision: r.planRevision, createdAt: Date.now() });
      setApproved(true);
      setMessage('Capítulo aprovado! Se mudar algo no editor, aprove de novo.');
      onApproved?.();
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Falha na verificação.'); } finally { setBusy(false); }
  }

  if (!plan.projectId) return null;
  const blockers = findings?.filter((f) => f.severity === 'blocker') ?? [];
  const warnings = findings?.filter((f) => f.severity !== 'blocker') ?? [];
  return (
    <div className="occ-flow-review">
      <div className="occ-flow-actions">
        <button type="button" className="occ-btn" disabled={disabled || busy} onClick={() => void run(false)}>Verificar</button>
        {approved
          ? <span className="occ-flow-chip" data-state="approved">✓ Versão aprovada</span>
          : <button type="button" className="occ-btn occ-reader-approve" disabled={disabled || busy} onClick={() => void run(true)}>Aprovar capítulo</button>}
      </div>
      {findings && (blockers.length || warnings.length) ? (
        <ul className="occ-flow-findings">
          {[...blockers, ...warnings].map((f, i) => (
            <li key={i} data-blocker={f.severity === 'blocker' || undefined}>
              <b>{f.severity === 'blocker' ? 'Corrigir' : 'Atenção'}:</b> {f.description} <small>{f.fix}</small>
            </li>
          ))}
        </ul>
      ) : null}
      {agent && (
        <details>
          <summary>Revisão do agente de IA (rodada {agent.round})</summary>
          <p>{agent.agent.notes}</p>
          {agent.agent.findings.map((f, i) => <small key={i}>{f.severity} · {f.description} — {f.fix}</small>)}
        </details>
      )}
      {message && <small role="status">{message}</small>}
    </div>
  );
}
