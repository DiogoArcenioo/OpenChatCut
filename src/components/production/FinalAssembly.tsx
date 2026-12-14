import {useEffect,useRef,useState} from 'react';
import {createProject,listProjects,migrateProjectDoc} from '../../persist/projectStore';
import {kvGetFresh,kvSet} from '../../persist/sharedKv';
import type {Production,Chapter} from './productionModel';
import type {ChapterPlan} from './storyboardCore';
import {canApproveReview,reviewFingerprint,technicalReview,type ReviewRecord} from './reviewCore';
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
  if(!plan?.projectId||!plan.approved)return fail('Storyboard ou montagem pendente');
  if(!projects.some(x=>x.id===plan.projectId))return fail('Projeto de vídeo indisponível');
  if(plan.signature!==planSignature(chapter,chapterAudio(narration,chapter),p,availableMedia(chapter,media)))return fail('Roteiro, narração ou mídias alterados');
  if(plan.sound&&plan.sound.signature!==soundSignature(plan.beats,soundAssets(chapter.id,media),p.profile))return fail('Plano sonoro desatualizado');
  const raw=await kvGetFresh<unknown>('project:'+plan.projectId);const doc=migrateProjectDoc(raw);if(!doc)return fail('Projeto não legível');
  const revision=await digestRevision(raw);
  const [approval,history]=await Promise.all([kvGetFresh<{projectId:string;revision:string;planRevision?:string}>('writing-final-approval:'+p.scriptId+':'+chapter.id),kvGetFresh<ReviewRecord[]>('writing-chapter-reviews:'+p.scriptId+':'+chapter.id)]);
  const last=history?.at(-1);
  if(!approval||approval.projectId!==plan.projectId||approval.revision!==revision||approval.planRevision!==await digestRevision(plan))return fail('Aprovação final ausente ou desatualizada');
  if(!last||last.projectId!==plan.projectId||last.revision!==revision||!canApproveReview(last)||technicalReview(doc,plan).some(f=>f.severity==='blocker'))return fail('Revisão técnica ou do agente pendente');
  return {chapter,reason:'Aprovado',ready:{chapterId:chapter.id,title:chapter.title,projectId:plan.projectId,revision,doc}};
 }));
}
export function FinalAssembly({production:p,chapters,disabled}:{production:Production;chapters:Chapter[];disabled:boolean}){
 const [statuses,setStatuses]=useState<Status[]>([]),[versions,setVersions]=useState<FinalVersion[]>([]),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const guard=useRef(false);const key='writing-final-versions:'+p.scriptId;
 async function run(build=false){if(guard.current)return;guard.current=true;setBusy(true);try{
  const current=await collect(p,chapters);setStatuses(current);const saved=await kvGetFresh<FinalVersion[]>(key)??[];setVersions(saved);
  if(build){if(disabled||!p.approved||!current.length||current.some(s=>!s.ready))throw Error('Todos os capítulos selecionados devem estar aprovados na versão atual.');
   const result=combineChapters(current.map(s=>s.ready!),p.source.title);const doc=migrateProjectDoc(result.doc);if(!doc)throw Error('A montagem não passou na validação do editor.');
   const project=await createProject(p.source.title+' — Montagem final',doc,{description:'Montagem de capítulos aprovados. Cópias independentes; revisar transições e exportar no editor.'});
   const next=[...saved,{projectId:project.id,createdAt:Date.now(),placements:result.placements}];await kvSet(key,next);setVersions(next);setMessage('Montagem criada. Abra o projeto para revisar e exportar.');
  }else setMessage('Situação dos capítulos atualizada.');
 }catch(e){setMessage(e instanceof Error?e.message:'Falha na montagem.');}finally{guard.current=false;setBusy(false);}}
 useEffect(()=>{setStatuses([]);void run();},[p.scriptId,p.updatedAt,chapters.map(c=>c.id).join('|')]);
 const open=(id:string)=>{window.location.hash='#/editor/'+id;window.location.reload();};
 return <section className="occ-director"><h2>Montagem final do documentário</h2><p>Reúne todos os capítulos selecionados na ordem do roteiro, como sequências editáveis. As edições originais não são modificadas. Cortes diretos por padrão; ajuste transições, abertura, encerramento e exportação no editor.</p><button disabled={busy||disabled} onClick={()=>void run()}>Atualizar situação dos capítulos</button><p>{statuses.filter(s=>s.ready).length} de {chapters.length} aprovados para montagem</p>{statuses.map(s=><article key={s.chapter.id} className="occ-director-scene"><strong>{s.chapter.title}</strong><small>{s.reason}</small></article>)}<button disabled={busy||disabled||!p.approved||!statuses.length||statuses.length!==chapters.length||statuses.some(s=>!s.ready)} onClick={()=>{if(confirm('Criar uma nova montagem independente?'))void run(true);}}>Montar documentário completo</button>{versions.slice().reverse().map(v=><article className="occ-director-scene" key={v.projectId}><strong>Montagem de {new Date(v.createdAt).toLocaleString('pt-BR')}</strong><small>{v.placements.length} capítulos · cópia independente</small><button disabled={busy} onClick={()=>open(v.projectId)}>Abrir edição final e exportar</button></article>)}<p role="status">{message}</p></section>;
}
