import {useEffect,useRef,useState} from 'react';
import {createProject,listProjects,migrateProjectDoc} from '../../persist/projectStore';
import {kvGetFresh,kvSet} from '../../persist/sharedKv';
import type {Production,Chapter} from './productionModel';
import type {ChapterPlan} from './storyboardCore';
import {canApproveReview,technicalReview,type ReviewRecord} from './reviewCore';
import {chapterAudio,loadNarration} from './narrationModel';
import {loadMedia} from './productionMediaModel';
import {availableMedia,planSignature} from './storyboardCore';
import {soundAssets,soundSignature} from './soundCore';
import {combineChapters,type FinalChapter,type ChapterPlacement} from './finalAssemblyCore';
export async function digestRevision(raw:unknown){const data=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(raw)));return Array.from(new Uint8Array(data),b=>b.toString(16).padStart(2,'0')).join('');}
interface Status{chapter:Chapter;reason:string;ready?:FinalChapter}
interface FinalVersion{projectId:string;createdAt:number;placements:ChapterPlacement[]}
async function collect(p:Production,chapters:Chapter[]):Promise<Status[]>{
 const plans=await kvGetFresh<Record<string,ChapterPlan>>('writing-storyboards:'+p.scriptId)??{};
 const [narration,media,projects]=await Promise.all([loadNarration(p.scriptId),loadMedia(p.scriptId),listProjects()]);
 return Promise.all(chapters.map(async chapter=>{
  const plan=plans[chapter.id];const fail=(reason:string)=>({chapter,reason});
  if(!plan?.projectId||!plan.approved)return fail('Falta montar o capítulo');
  if(!projects.some(x=>x.id===plan.projectId))return fail('Vídeo do capítulo não encontrado');
  if(plan.signature!==planSignature(chapter,chapterAudio(narration,chapter),p,availableMedia(chapter,media)))return fail('Narração ou imagens mudaram: refaça as cenas');
  if(plan.sound&&plan.sound.signature!==soundSignature(plan.beats,soundAssets(chapter.id,media),p.profile))return fail('Plano de som desatualizado');
  const raw=await kvGetFresh<unknown>('project:'+plan.projectId);const doc=migrateProjectDoc(raw);if(!doc)return fail('Projeto não legível');
  const revision=await digestRevision(raw);
  const [approval,history]=await Promise.all([kvGetFresh<{projectId:string;revision:string;planRevision?:string}>('writing-final-approval:'+p.scriptId+':'+chapter.id),kvGetFresh<ReviewRecord[]>('writing-chapter-reviews:'+p.scriptId+':'+chapter.id)]);
  const last=history?.at(-1);
  if(!approval||approval.projectId!==plan.projectId||approval.revision!==revision||approval.planRevision!==await digestRevision(plan))return fail('Falta aprovar o capítulo montado');
  // A revisão do agente é opcional: só bloqueia quando existe para esta versão e aponta problema grave.
  const agentCurrent=last&&last.projectId===plan.projectId&&last.revision===revision?last:undefined;
  if(technicalReview(doc,plan).some(f=>f.severity==='blocker')||(agentCurrent&&!canApproveReview(agentCurrent)))return fail('Há problemas para corrigir no editor');
  return {chapter,reason:'Pronto',ready:{chapterId:chapter.id,title:chapter.title,projectId:plan.projectId,revision,doc}};
 }));
}
export function FinalAssembly({production:p,chapters,disabled,active=true,tick=0}:{production:Production;chapters:Chapter[];disabled:boolean;active?:boolean;/** Muda quando outra parte da tela altera capítulos, para reler a situação. */tick?:number}){
 const [statuses,setStatuses]=useState<Status[]>([]),[versions,setVersions]=useState<FinalVersion[]>([]),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const guard=useRef(false);const key='writing-final-versions:'+p.scriptId;
 async function run(build=false){if(guard.current)return;guard.current=true;setBusy(true);try{
  const current=await collect(p,chapters);setStatuses(current);const saved=await kvGetFresh<FinalVersion[]>(key)??[];setVersions(saved);
  if(build){if(disabled||!p.approved||!current.length||current.some(s=>!s.ready))throw Error('Todos os capítulos precisam estar montados e aprovados.');
   const result=combineChapters(current.map(s=>s.ready!),p.source.title);const doc=migrateProjectDoc(result.doc);if(!doc)throw Error('A montagem não passou na validação do editor.');
   const project=await createProject(p.source.title+' — Montagem final',doc,{description:'Montagem de capítulos aprovados. Cópias independentes; revisar transições e exportar no editor.'});
   const next=[...saved,{projectId:project.id,createdAt:Date.now(),placements:result.placements}];await kvSet(key,next);setVersions(next);setMessage('Vídeo final montado! Clique em Abrir e exportar.');
  }else setMessage('');
 }catch(e){setMessage(e instanceof Error?e.message:'Falha na montagem.');}finally{guard.current=false;setBusy(false);}}
 useEffect(()=>{if(active){setStatuses([]);void run();}},[p.scriptId,p.updatedAt,chapters.map(c=>c.id).join('|'),active,tick]);
 const open=(id:string)=>{window.location.hash='#/editor/'+id;window.location.reload();};
 const readyCount=statuses.filter(s=>s.ready).length;const allReady=!!statuses.length&&statuses.length===chapters.length&&statuses.every(s=>s.ready);
 return <section className="occ-flow-card occ-flow-final" data-state={versions.length?'approved':allReady?'review':'empty'}>
  <header><strong>Vídeo final</strong><span className="occ-flow-chip" data-state={allReady?'approved':'empty'}>{readyCount} de {chapters.length} capítulos prontos</span></header>
  <p className="occ-flow-lead">Quando todos os capítulos estiverem aprovados, junte tudo em um só vídeo. As edições de cada capítulo continuam guardadas.</p>
  <ol className="occ-flow-checks">{statuses.map(s=><li key={s.chapter.id} data-done={s.ready?true:undefined} title={s.reason}>{s.ready?'✓':'○'} {s.chapter.title}{s.ready?'':' — '+s.reason}</li>)}</ol>
  <div className="occ-flow-actions">
   <button type="button" className="occ-btn occ-btn--primary" disabled={busy||disabled||!p.approved||!allReady} onClick={()=>{if(confirm('Juntar os capítulos em um novo vídeo final?'))void run(true);}}>{busy?'Montando…':'🎬 Montar vídeo completo'}</button>
   <button type="button" className="occ-btn" disabled={busy||disabled} onClick={()=>void run()}>Atualizar</button>
  </div>
  {versions.slice().reverse().map((v,i)=><div className="occ-flow-version" key={v.projectId}><span>{i===0?'Versão mais recente':'Versão anterior'} · {new Date(v.createdAt).toLocaleString('pt-BR')} · {v.placements.length} capítulos</span><button type="button" className={i===0?'occ-btn occ-btn--primary':'occ-btn'} disabled={busy} onClick={()=>open(v.projectId)}>Abrir e exportar</button></div>)}
  {message&&<small role="status">{message}</small>}
 </section>;
}
