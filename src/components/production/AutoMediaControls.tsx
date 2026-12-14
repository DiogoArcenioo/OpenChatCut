import {useEffect,useRef,useState,type CSSProperties} from 'react';
import {theme} from '../../theme';
import type {EditingProfile} from '../profiles/profileModel';
import type {Chapter} from './productionModel';
import {PROVIDERS,addCandidate,persistMedia,type SavedMedia} from './productionMediaModel';
import {buildTasks,downloadCandidate,eligibleDownload,fetchCandidates} from './automaticMedia';
const btn:CSSProperties={border:'1px solid '+theme.border,background:theme.panel,color:theme.text,borderRadius:6,padding:'8px 12px',cursor:'pointer'};
export function AutoMediaControls({scriptId,chapters,profile,items,configured,disabled,onBusy,onSaved}:{scriptId:string;chapters:Chapter[];profile?:EditingProfile;items:SavedMedia[];configured:Record<string,{configured:boolean}>;disabled:boolean;onBusy:(v:boolean)=>void;onSaved:(v:SavedMedia[])=>void}){
 const [scope,setScope]=useState('all');const [kind,setKind]=useState<'image'|'video'|'both'>('both');const [queries,setQueries]=useState(2);const [max,setMax]=useState(3);const [busy,setBusy]=useState(false);const [status,setStatus]=useState('');const [progress,setProgress]=useState({done:0,total:0});const controller=useRef<AbortController|null>(null);
 useEffect(()=>()=>controller.current?.abort(),[]);
 const sources=PROVIDERS.filter(p=>configured[p.key]?.configured&&(!profile||profile.sources.some(s=>s===p.id))).map(p=>p.id);
 const chosen=chapters.filter(c=>scope==='all'||c.id===scope);
 const tasks=buildTasks(chosen,sources,kind,queries);
 const eligible=items.filter(i=>chosen.some(c=>c.id===i.chapterId)&&eligibleDownload(i));
 async function run(mode:'search'|'download'){
  if(controller.current||disabled)return;
  const ac=new AbortController();controller.current=ac;setBusy(true);onBusy(true);let current=[...items];let failures=0;let successes=0;let done=0;const total=mode==='search'?tasks.length:eligible.length;setProgress({done,total});
  async function save(next:SavedMedia[]){await persistMedia(scriptId,next);current=next;onSaved(next);}
  try{
   if(mode==='search')for(const task of tasks){
    if(ac.signal.aborted)break;setStatus('Pesquisando '+task.provider+': '+task.query);
    let found;try{found=await fetchCandidates(task,AbortSignal.any([ac.signal,AbortSignal.timeout(35000)]));}catch{if(ac.signal.aborted)break;failures++;done++;setProgress({done,total});continue;}
    let next=current;for(const candidate of found.slice(0,max))next=addCandidate(next,candidate,task.chapterId,task.query);
    if(next!==current){const added=next.length-current.length;await save(next);successes+=added;}
    done++;setProgress({done,total});
   }else for(const item of eligible){
    if(ac.signal.aborted)break;setStatus('Baixando '+(item.title??item.author??item.platform));
    let path:string|undefined;let error:string|undefined;
    try{path=await downloadCandidate(item,AbortSignal.any([ac.signal,AbortSignal.timeout(180000)]));}catch(e){if(ac.signal.aborted)break;error=e instanceof Error?e.message:'Falha no download';}
    await save(current.map(i=>i.id===item.id?{...i,localSrc:path,downloadError:error}:i));
    if(path)successes++;else failures++;done++;setProgress({done,total});
   }
   setStatus((ac.signal.aborted?'Interrompido. ':'Concluído. ')+successes+(mode==='search'?' novos candidatos. ':' arquivos baixados. ')+failures+' falhas. Progresso salvo.');
  }catch{setStatus('Falha ao salvar progresso. Operação interrompida.');}
  finally{controller.current=null;setBusy(false);onBusy(false);}
 }
 return <section className="occ-media-settings" style={{background:theme.panel,borderColor:theme.border,marginBottom:12}}><h3>Pesquisa e download automáticos</h3><p>Os termos são extraídos do texto e título de cada capítulo por regras locais. O perfil aplicado determina as fontes preferidas. Não usa IA generativa nesta versão.</p><div className="occ-media-row"><label>Capítulos <select value={scope} disabled={busy} onChange={e=>setScope(e.target.value)}><option value="all">Todos os selecionados</option>{chapters.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select></label><label>Mídia <select value={kind} disabled={busy} onChange={e=>setKind(e.target.value as typeof kind)}><option value="both">Imagens e vídeos</option><option value="image">Imagens</option><option value="video">Vídeos</option></select></label><label>Consultas por capítulo <select value={queries} disabled={busy} onChange={e=>setQueries(Number(e.target.value))}>{[1,2,3].map(n=><option key={n}>{n}</option>)}</select></label><label>Resultados por consulta <select value={max} disabled={busy} onChange={e=>setMax(Number(e.target.value))}>{[1,3,6].map(n=><option key={n}>{n}</option>)}</select></label></div><p>Fontes configuradas: {sources.join(', ')||'nenhuma'}. {tasks.length} consultas previstas; até {tasks.length*max} candidatos antes da deduplicação.</p><details><summary>Ver termos planejados</summary><div style={{maxHeight:180,overflow:'auto'}}>{tasks.map((t,i)=><div key={i}>{t.provider} / {t.kind}: {t.query}</div>)}</div></details><div className="occ-media-row"><button style={btn} disabled={disabled||busy||!tasks.length||tasks.length>300} onClick={()=>void run('search')}>Pesquisar automaticamente</button><button style={btn} disabled={disabled||busy||!eligible.length} onClick={()=>void run('download')}>Baixar aprovadas ({eligible.length})</button>{busy&&<button style={btn} onClick={()=>controller.current?.abort()}>Interromper</button>}</div>{tasks.length>300&&<p>Selecione menos capítulos ou consultas (máximo 300 por execução).</p>}<progress max={Math.max(1,progress.total)} value={progress.done}/><span> {progress.done}/{progress.total}</span><p role="status">{status}</p><small>Downloads são automáticos em lote após aprovação de licença. Resultados ficam vinculados ao capítulo. Mantenha esta página aberta durante a execução.</small></section>;
}
