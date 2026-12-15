import { useEffect, useRef, useState } from 'react';
import { navigateTo } from '../../app/appShell';
import { Icon } from '../icons';
import { readScript, type ScriptProject } from '../scripts/scriptProjects';
import { GuidedHelp } from '../help/GuidedHelp';
import type { GuideId } from '../help/guideContent';
import { canStart, chaptersOf, durationLabel, initialProduction, readProduction, replaceSource, saveProduction, selectedWords, sourceChanged, type Production } from './productionModel';
import { ProfileSelection } from '../profiles/EditingProfiles';
import { FinalAssembly } from './FinalAssembly';
import { ChapterDirector } from './ChapterDirector';
import { NarrationPanel } from './NarrationPanel';
import { ProductionMedia } from './ProductionMedia';
import './production.css';
const STEPS=[{id:'setup',label:'Configuração'},{id:'narration',label:'Narração'},{id:'media',label:'Mídias'},{id:'direction',label:'Storyboard'},{id:'edit',label:'Edição e som'},{id:'review',label:'Revisão'},{id:'final',label:'Finalização'}] as const;
type Step=typeof STEPS[number]['id'];
export function ProductionRoute({id}:{id:string}){
  const [data,setData]=useState<{script:ScriptProject;production:Production}>();
  const [error,setError]=useState('');
  useEffect(()=>{let alive=true;void Promise.all([readScript(id),readProduction(id)]).then(([script,production])=>{if(!alive)return;if(!script){setError('Roteiro não encontrado.');return;}setData({script,production:production??initialProduction(script)});}).catch(()=>{if(alive)setError('Não foi possível carregar a produção.');});return()=>{alive=false;};},[id]);
  if(!data)return <main className="occ-production"><button className="occ-btn" onClick={()=>navigateTo('#/')}>← Projetos</button><p role="status">{error||'Carregando produção…'}</p></main>;
  return <ProductionWorkspace script={data.script} initial={data.production}/>;
}
function ProductionWorkspace({script,initial}:{script:ScriptProject;initial:Production}){
  const [p,setP]=useState(initial);
  const [step,setStep]=useState<Step>('setup');
  const currentStep=STEPS.findIndex(s=>s.id===step);
  function go(next:Step){setStep(next);requestAnimationFrame(()=>document.querySelector('.occ-production')?.scrollTo({top:0}));}
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [saved,setSaved]=useState(false);
  const pending=useRef(false);
  const changed=sourceChanged(p,script);
  const chapters=chaptersOf(p.source);
  const words=selectedWords(p);
  async function commit(next:Production){
    if(pending.current)return;
    pending.current=true;setBusy(true);setError('');
    try{const snapshot={...next,updatedAt:Date.now()};await saveProduction(snapshot);setP(snapshot);setSaved(true);}
    catch{setError('Não foi possível salvar o progresso. Tente novamente.');}
    finally{pending.current=false;setBusy(false);}
  }
  const locked=p.status==='active';
  return <main className="occ-production">
    <header className="occ-production-header occ-appbar"><button className="occ-icon-btn" title="Projetos" aria-label="Projetos" disabled={busy} onClick={()=>navigateTo('#/')}><Icon name="home" size={15}/></button><span className="occ-appbar-divider"/><span className="occ-appbar-title"><small>Central de produção</small><strong>{p.source.title||'Sem título'}</strong></span><GuidedHelp screen={step as GuideId} label="Tutorial"/><span role="status" className="occ-save-state" data-state={busy?'saving':saved?'saved':'idle'}>{busy?'Salvando…':saved?'Progresso salvo':''}</span><button className="occ-btn" disabled={busy} onClick={()=>navigateTo('#/script/'+script.id)}><Icon name="pencil" size={13}/> Roteiro</button></header>
    <div className="occ-production-content">
      <div className="occ-production-title"><div><span className="occ-kicker">Projeto audiovisual</span><h1>{p.source.title||'Sem título'}</h1></div><span className="occ-status-pill" data-status={p.status}>{p.status==='draft'?'Em preparação':p.status==='paused'?'Pausado':'Em preparação ativa'}</span></div>
      {error&&<p role="alert" className="occ-production-notice">{error}</p>}
      {changed&&<div className="occ-production-notice">O roteiro original foi alterado. Esta produção conserva a versão anterior. <button className="occ-btn" disabled={busy||locked} onClick={()=>{if(window.confirm('Atualizar roteiro e reiniciar a aprovação?'))void commit(replaceSource(p,script));}}>Atualizar roteiro</button></div>}
      <div className="occ-production-stats">{[['Palavras',words],['Capítulos selecionados',p.selectedIds.length],['Narração estimada',durationLabel(words,p.wordsPerMinute)]].map(([label,value])=><div key={label}><small>{label}</small><b>{value}</b></div>)}</div>
      <nav className="occ-workspace-nav occ-stepper" aria-label="Etapas de produção">{STEPS.map((s,i)=><button key={s.id} type="button" aria-current={step===s.id?'page':undefined} data-done={i<currentStep||undefined} disabled={busy} onClick={()=>go(s.id)}><span className="occ-step-index">{s.id==='setup'&&p.approved?'✓':i+1}</span><span className="occ-step-label">{s.label}</span></button>)}</nav>
      <div className="occ-stage-panel" hidden={step!=='setup'}>
        <section><h2>Configuração da produção</h2><div className="occ-production-config">
          <ProfileSelection profile={p.profile} disabled={busy||locked} onApply={profile=>commit({...p,profile})}/>
          <strong>Capítulos a produzir</strong>
          {chapters.map(c=><label className="occ-production-chapter" key={c.id}><input type="checkbox" checked={p.selectedIds.includes(c.id)} disabled={busy||locked||!c.words} onChange={e=>void commit({...p,approved:false,selectedIds:e.target.checked?[...p.selectedIds,c.id]:p.selectedIds.filter(id=>id!==c.id)})}/><span>{c.title}<small>{c.words} palavras · {durationLabel(c.words,p.wordsPerMinute)}</small></span></label>)}
          <label>Ritmo de narração <select value={p.wordsPerMinute} disabled={busy||locked} onChange={e=>void commit({...p,wordsPerMinute:Number(e.target.value)})}>{[110,125,145,160,180].map(n=><option key={n} value={n}>{n} palavras/min</option>)}</select></label>
          <label className="occ-production-chapter"><input type="checkbox" checked={p.approved} disabled={busy||locked||!words} onChange={e=>void commit({...p,approved:e.target.checked})}/>Revisei e aprovo o roteiro selecionado.</label>
          <button className="occ-btn" disabled={busy} onClick={()=>void commit(p)}>Salvar configuração</button>
        </div>
        
        <details><summary>Controles de preparação</summary><div className="occ-production-controls">{p.status==='active'?<button className="occ-btn" disabled={busy} onClick={()=>void commit({...p,status:'paused'})}>Pausar produção</button>:<button className="occ-btn occ-btn--primary" disabled={busy||!canStart(p)||changed} onClick={()=>void commit({...p,status:'active'})}>{p.status==='paused'?'Retomar preparação':'Iniciar preparação'}</button>}<button className="occ-btn" disabled={busy||p.status==='draft'} onClick={()=>{if(window.confirm('Reiniciar a preparação?'))void commit({...p,status:'draft',approved:false});}}>Reiniciar</button></div></details>
        </section>
      </div>
      <div className="occ-stage-panel" hidden={step!=='narration'}><NarrationPanel key={'voice-'+p.source.updatedAt} scriptId={script.id} chapters={chapters.filter(c=>p.selectedIds.includes(c.id))}/></div>
      <div className="occ-stage-panel" hidden={step!=='media'}><ProductionMedia key={p.source.updatedAt} scriptId={script.id} chapters={chapters.filter(c=>p.selectedIds.includes(c.id))} profile={p.profile}/></div>
      <div className="occ-stage-panel" hidden={!['direction','edit','review'].includes(step)}><ChapterDirector key={'director-'+p.source.updatedAt} production={p} chapters={chapters.filter(c=>p.selectedIds.includes(c.id))} mode={step==='edit'?'edit':step==='review'?'review':'direction'} active={['direction','edit','review'].includes(step)}/></div>
      <div className="occ-stage-panel" hidden={step!=='final'}><FinalAssembly production={p} chapters={chapters.filter(c=>p.selectedIds.includes(c.id))} disabled={busy||changed} active={step==='final'}/></div>
      <footer className="occ-step-footer"><button className="occ-btn" disabled={busy||currentStep===0} onClick={()=>go(STEPS[currentStep-1]!.id)}>← Anterior</button><small>Etapa {currentStep+1} de {STEPS.length}</small><button className="occ-btn occ-btn--primary occ-next" disabled={busy||currentStep===STEPS.length-1} onClick={()=>go(STEPS[currentStep+1]!.id)}>Próxima →</button></footer>
    </div>
  </main>;
}
