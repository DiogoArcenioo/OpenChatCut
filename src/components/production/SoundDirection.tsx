import {useState} from 'react';
import {kvGetFresh} from '../../persist/sharedKv';
import {soundAssets,soundSignature,validateSoundPlan,type SoundPlan} from './soundCore';
import type {ChapterPlan} from './storyboardModel';
import type {SavedMedia} from './productionMediaModel';
import type {EditingProfile} from '../profiles/profileModel';
export interface ApprovedSound {signature:string;plan:SoundPlan}
export function SoundDirection({scriptId,chapter,media,profile,disabled,onChange}:{scriptId:string;chapter:ChapterPlan;media:SavedMedia[];profile?:EditingProfile;disabled:boolean;onChange:(value:ApprovedSound|undefined)=>Promise<void>}){
 const [draft,setDraft]=useState<ApprovedSound>();const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);
 const assets=soundAssets(chapter.chapterId,media);const signature=soundSignature(chapter.beats,assets,profile);
 async function load(){setBusy(true);try{const proposal=await kvGetFresh<ApprovedSound>('writing-sound-proposal:'+scriptId+':'+chapter.chapterId);if(!proposal||proposal.signature!==signature)throw Error('Proposta ausente ou desatualizada. Peça ao agente para ler o contexto novamente.');setDraft({signature,plan:validateSoundPlan(proposal.plan,chapter.beats,assets)});setMessage('Revise e aprove a proposta.');}catch(e){setMessage(e instanceof Error?e.message:'Falha.');}finally{setBusy(false);}}
 const current=draft??chapter.sound;
 return <section className="occ-director-scene"><h3>Direção sonora</h3><p>{assets.length} áudios aprovados e baixados com duração conhecida. A IA planeja trilha, ambiência, efeitos, fades e pausas sem interromper a narração.</p><button disabled={disabled||busy} onClick={()=>void load()}>Importar plano sonoro MCP</button>{current&&<><p>{current.plan.notes}</p><p>{current.plan.cues.length} entradas · {current.plan.silences.length} intervalos sem acompanhamento</p>{current.plan.cues.map((c,i)=><div key={i}><strong>{c.role} · {(c.startFrame/30).toFixed(1)}s</strong><small>{assets.find(a=>a.id===c.mediaId)?.title??c.mediaId} · {Math.round(c.volume*100)}% · {c.reason}</small></div>)}{current.plan.silences.map((s,i)=><small key={i}>Silêncio {(s.startFrame/30).toFixed(1)}–{(s.endFrame/30).toFixed(1)}s: {s.reason}</small>)}<button disabled={disabled||busy||current.signature!==signature} onClick={()=>{if(confirm('Aprovar este plano sonoro para a próxima montagem?'))void onChange(current).then(()=>{setDraft(undefined);setMessage('Plano aprovado. Monte uma nova versão.');}).catch(e=>setMessage(String(e)));}}>Aprovar plano sonoro</button>{chapter.sound&&<button disabled={disabled||busy} onClick={()=>void onChange(undefined)}>Remover plano aprovado</button>}</>}<p role="status">{message}</p></section>;
}
