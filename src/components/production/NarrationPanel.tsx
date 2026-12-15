import {useEffect,useRef,useState} from 'react';
import {uploadFile} from '../../media/uploadTransport';
import {probeMediaFile} from '../../media/mediaProbe';
import type {Chapter} from './productionModel';
import {audioPath,chapterAudio,correctedText,emptyNarration,isApproved,loadNarration,saveNarration,type NarrationState,type ChapterAudio,type NarrationPart} from './narrationModel';
import {VoiceCloner} from './VoiceCloner';
import './narration.css';

export function NarrationPanel({scriptId,chapters}:{scriptId:string;chapters:Chapter[]}){
 const [s,setS]=useState(emptyNarration);const current=useRef(s);const [ready,setReady]=useState(false);const [busy,setBusy]=useState(false);const [status,setStatus]=useState('');const [online,setOnline]=useState(false);const [expanded,setExpanded]=useState<string>();const stop=useRef(false);const pending=useRef(false);
 useEffect(()=>{let alive=true;void loadNarration(scriptId).then(v=>{if(alive){current.current=v;setS(v);setReady(true);}}).catch(()=>{if(alive)setStatus('Falha ao carregar narração.');});return()=>{alive=false;stop.current=true;};},[scriptId]);
 async function check(){try{const r=await fetch('/api/local-narration');const j=await r.json() as {available?:boolean};setOnline(r.ok&&j.available===true);}catch{setOnline(false);}}
 useEffect(()=>{void check();const t=setInterval(()=>void check(),15000);return()=>clearInterval(t);},[]);
 async function commit(next:NarrationState){await saveNarration(scriptId,next);current.current=next;setS(next);}
 async function run(task:()=>Promise<void>){if(!ready||pending.current)return;pending.current=true;stop.current=false;setBusy(true);setStatus('');try{await task();setStatus(stop.current?'Operação interrompida entre frases.':'Alterações salvas.');}catch(e){setStatus(e instanceof Error?e.message:'Falha na operação.');}finally{pending.current=false;setBusy(false);}}
 async function putChapter(c:ChapterAudio){await commit({...current.current,chapters:{...current.current.chapters,[c.chapterId]:c}});}
 // O perfil de voz da narração aponta para a voz clonada no serviço local (voiceId = id da voz clonada).
 function useVoice(v:{id:string;name:string}){void run(async()=>{const cur=current.current;const existing=cur.voices.find(p=>p.voiceId===v.id);const profile=existing?{...existing,name:v.name}:{id:crypto.randomUUID(),name:v.name,voiceId:v.id};await commit({...cur,voices:[...cur.voices.filter(p=>p.id!==profile.id),profile],voiceId:profile.id});});}
 function voiceRemoved(voiceId:string){void run(async()=>{const cur=current.current;const gone=cur.voices.filter(p=>p.voiceId===voiceId).map(p=>p.id);await commit({...cur,voices:cur.voices.filter(p=>p.voiceId!==voiceId),voiceId:gone.includes(cur.voiceId)?'':cur.voiceId});});}
 async function generate(c:Chapter,only?:string){
  const config=current.current;const voice=config.voices.find(v=>v.id===config.voiceId);if(!voice)throw Error('Selecione uma voz.');
  let data=chapterAudio(config,c);if(data.manual)throw Error('Remova a narração importada antes de gerar por frases.');
  const todo=data.parts.filter(part=>only?part.id===only:!part.src);
  for(const [i,part] of todo.entries()){if(stop.current)break;
   const text=correctedText(part.text,config.pronunciations);setStatus(`Gerando frase ${i+1} de ${todo.length}: ${part.text.slice(0,60)}`);
   const r=await fetch('/api/local-narration',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,voiceId:voice.voiceId,speed:config.speed,pauseMs:config.pauseMs})});
   const body=await r.json() as {path?:string;durationSeconds?:number;quality?:number;error?:string};
   if(!r.ok||!audioPath(body.path)||typeof body.durationSeconds!=='number'||!Number.isFinite(body.durationSeconds)||body.durationSeconds<=0)throw Error(body.error??'Áudio inválido.');
   const updated:NarrationPart={...part,src:body.path,duration:body.durationSeconds,approved:false,voice:voice.name,generatedText:text,quality:typeof body.quality==='number'?body.quality:undefined};
   data={...data,parts:data.parts.map(p=>p.id===part.id?updated:p)};await putChapter(data);
  }
 }
 const done=chapters.filter(c=>isApproved(chapterAudio(s,c))).length;
 const activeVoice=s.voices.find(v=>v.id===s.voiceId);
 return <section className="occ-narration"><div className="occ-narration-row"><h2>Central de narração</h2><span>{done} / {chapters.length} capítulos aprovados</span></div>
 <VoiceCloner activeVoiceId={activeVoice?.voiceId} onUse={useVoice} onRemoved={voiceRemoved}/>
 <div className="occ-narration-card"><div className="occ-narration-row"><strong>Ajustes da narração</strong><small>{activeVoice?`Voz: ${activeVoice.name}`:'Nenhuma voz escolhida'}</small></div>
 <fieldset disabled={!ready||busy}><div className="occ-narration-fields">
 <label>Voz selecionada<select value={s.voiceId} onChange={e=>void run(()=>commit({...current.current,voiceId:e.target.value}))}><option value="">Escolher voz</option>{s.voices.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
 <label>Velocidade<select value={s.speed} onChange={e=>void run(()=>commit({...current.current,speed:Number(e.target.value)}))}>{[0.7,0.8,0.9,1,1.1,1.2,1.3].map(n=><option key={n} value={n}>{n}×</option>)}</select></label><label>Pausa por frase<select value={s.pauseMs} onChange={e=>void run(()=>commit({...current.current,pauseMs:Number(e.target.value)}))}>{[0,150,250,500,750,1000,1500,2000].map(n=><option key={n} value={n}>{n} ms</option>)}</select></label></div>
 <label>Correções de pronúncia (uma regra por linha: original =&gt; pronúncia)<textarea key={s.pronunciations} defaultValue={s.pronunciations} rows={3} onBlur={e=>{const value=e.target.value;if(value!==current.current.pronunciations)void run(()=>commit({...current.current,pronunciations:value}));}}/></label></fieldset></div>
 <p role="status">{status}</p>{busy&&<button className="occ-btn" onClick={()=>{stop.current=true;}}>Parar após a frase atual</button>}
 {chapters.map(c=>{const data=chapterAudio(s,c);const approved=isApproved(data);return <article key={c.id} className="occ-narration-card"><div className="occ-narration-row"><strong>{c.title}</strong><small>{approved?'Aprovado':data.manual?'Áudio importado':data.parts.filter(p=>p.src).length+' / '+data.parts.length+' frases gravadas'}</small><button className="occ-btn" onClick={()=>setExpanded(expanded===c.id?undefined:c.id)}>{expanded===c.id?'Recolher':'Abrir'}</button></div>
 <div className="occ-narration-row"><button className="occ-btn" disabled={!online||!s.voiceId||busy||!ready||!!data.manual} onClick={()=>void run(()=>generate(c))}>Gerar frases pendentes</button><label>Importar áudio completo <input type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac" disabled={busy||!ready} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;if(data.manual&&!confirm('Substituir o áudio atual?'))return;void run(async()=>{const meta=await probeMediaFile(file,'audio',30);const result=await uploadFile(file);if(!audioPath(result.src))throw Error('Arquivo não armazenado.');await putChapter({...data,manual:{src:result.src,duration:meta.durationInFrames/30,approved:false}});});}}/></label></div>
 {data.manual&&<><audio controls preload="metadata" src={data.manual.src}/><div className="occ-narration-row"><button className="occ-btn" disabled={busy} onClick={()=>void run(()=>putChapter({...data,manual:{...data.manual!,approved:!data.manual!.approved}}))}>{data.manual.approved?'Revogar aprovação':'Aprovar áudio'}</button><button className="occ-btn" disabled={busy} onClick={()=>{if(confirm('Remover áudio importado?'))void run(()=>putChapter({...data,manual:undefined}));}}>Remover áudio</button></div></>}
 {expanded===c.id&&!data.manual&&data.parts.map(part=><div key={part.id} className="occ-narration-part"><p>{part.text}</p>{part.src&&<audio controls preload="none" src={part.src}/>}<div className="occ-narration-row"><button className="occ-btn" disabled={busy||!online||!s.voiceId} onClick={()=>void run(()=>generate(c,part.id))}>{part.src?'Regravar frase':'Gerar frase'}</button>{part.src&&<button className="occ-btn" disabled={busy} onClick={()=>void run(()=>putChapter({...data,parts:data.parts.map(p=>p.id===part.id?{...p,approved:!p.approved}:p)}))}>{part.approved?'Revogar aprovação':'Aprovar frase'}</button>}{part.src&&part.quality!==undefined&&<small className={part.quality<0.85?'occ-cloner-warn':undefined}>Fidelidade {Math.round(part.quality*100)}%{part.quality<0.85?' · confira esta frase':''}</small>}</div></div>)}
 </article>;})}<small>Os áudios ficam vinculados aos capítulos; a união das frases e a inserção na timeline acontecem na montagem.</small></section>;
}
