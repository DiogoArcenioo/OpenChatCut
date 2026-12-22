import { kvGet, kvSet } from '../../persist/sharedKv';
import type { EditMeasures } from '../../../shared/edit-study';
import type { DesignStyle } from '../../editor/designTypes';
import { coverOf, paletteOf } from './profileLook';
export type MediaSource = 'brave'|'pexels'|'pixabay'|'unsplash'|'freesound';
export type MotionCreationMode='economy'|'balanced'|'creative'|'original';
export const MOTION_MODES:ReadonlyArray<{id:MotionCreationMode;label:string;instruction:string}>=[
 {id:'economy',label:'Econômico',instruction:'Priorize recursos existentes quando adequados; não force um modelo incompatível.'},
 {id:'balanced',label:'Equilibrado',instruction:'Reutilize e adapte componentes; crie motions exclusivos quando necessário.'},
 {id:'creative',label:'Criativo',instruction:'Crie motions exclusivos quando agregarem valor narrativo; biblioteca opcional, nunca um limite.'},
 {id:'original',label:'Personalizado',instruction:'Crie cada motion especificamente para a cena; reutilize apenas primitivas técnicas, não animações prontas.'}
];
export type MediaPolicy = 'real'|'mixed'|'generated';
/** One thing the AI noticed about how a video is edited. */
export interface StyleLesson { topic:string; text:string }
/** A studied video. Only the findings are kept, never the video. */
export interface StyleReference { id:string; title:string; url?:string; addedAt:number; measures:EditMeasures; summary:string; lessons:StyleLesson[] }
export interface EditingProfile {
  id:string; name:string; channel:string; visualStyle:string; pacing:string;
  sceneSeconds:number; transitions:string; motionFrequency:'low'|'medium'|'high';
  motionStyle:string; motionCreationMode?:MotionCreationMode; font:string; colors:string; musicStyle:string; musicVolume:number;
  sfxStyle:string; sfxVolume:number; mediaPolicy:MediaPolicy; sources:MediaSource[];
  instructions:string; updatedAt:number;
  /** The repertoire this style learned from, and what the videos have in common. */
  references?:StyleReference[]; lessons?:StyleLesson[];
}
export const SOURCES:ReadonlyArray<{id:MediaSource;label:string}>=[{id:'brave',label:'Brave Search'},{id:'pexels',label:'Pexels'},{id:'pixabay',label:'Pixabay'},{id:'unsplash',label:'Unsplash'},{id:'freesound',label:'Freesound'}];
export const PRESETS:ReadonlyArray<EditingProfile>=[
 {id:'preset-history',name:'Documentário histórico',channel:'',visualStyle:'Fotografias de arquivo, documentos, mapas e textura de filme. Diferenciar reconstituições de registros reais.',pacing:'Narrativo, com pausas em revelações importantes.',sceneSeconds:6,transitions:'Cortes limpos, dissoluções discretas e movimentos de câmera suaves.',motionFrequency:'medium',motionCreationMode:'creative',motionStyle:'Mapas animados, datas, linhas do tempo e parallax.',font:'Geist',colors:'#d8cbb3, #171717, #a98b62',musicStyle:'Trilha instrumental cinematográfica discreta.',musicVolume:12,sfxStyle:'Ambiência e efeitos pontuais coerentes com as imagens.',sfxVolume:25,mediaPolicy:'real',sources:['brave','pexels','pixabay','unsplash','freesound'],instructions:'Priorizar fontes verificáveis e licenças adequadas. Não apresentar imagens geradas como registros históricos. Preservar a clareza da narração.',updatedAt:0},
 {id:'preset-horror',name:'Terror e mistério',channel:'',visualStyle:'Atmosfera sombria, granulação, baixa saturação e estética found footage quando pertinente.',pacing:'Suspense gradual com contraste entre pausas e cortes rápidos.',sceneSeconds:5,transitions:'Cortes secos, fades e glitches pontuais sem exagero.',motionFrequency:'low',motionCreationMode:'creative',motionStyle:'Zoom lento, títulos discretos e revelações visuais.',font:'Bebas Neue',colors:'#111111, #b91c1c, #d4d4d4',musicStyle:'Ambiência de suspense e drones discretos.',musicVolume:10,sfxStyle:'Ambiência, texturas e efeitos de suspense pontuais.',sfxVolume:25,mediaPolicy:'mixed',sources:['brave','pexels','pixabay','freesound'],instructions:'Manter a voz inteligível. Evitar efeitos repetitivos. Identificar reconstituições ou imagens geradas quando necessário.',updatedAt:0}
];
const KEY='writing-editing-profiles';
export function freshProfile(base?:EditingProfile):EditingProfile {
 const template=base??PRESETS[0]!;
 return {...structuredClone(template),id:crypto.randomUUID(),name:base?base.name+' — cópia':'Novo perfil',channel:base?.channel??'',updatedAt:Date.now()};
}
export function validateProfile(p:EditingProfile):string|null {
 if(p.motionCreationMode!==undefined&&!MOTION_MODES.some(m=>m.id===p.motionCreationMode))return 'Modo de criação inválido.';
 if(!p.name.trim())return 'Informe o nome do perfil.';
 if(!Number.isFinite(p.sceneSeconds)||p.sceneSeconds<1||p.sceneSeconds>60)return 'A duração média deve ficar entre 1 e 60 segundos.';
 if([p.musicVolume,p.sfxVolume].some(v=>!Number.isFinite(v)||v<0||v>100))return 'Os volumes devem ficar entre 0 e 100.';
 return null;
}
export async function loadProfiles():Promise<EditingProfile[]> {return await kvGet<EditingProfile[]>(KEY)??[];}
let queue:Promise<unknown>=Promise.resolve();
function mutate(fn:(items:EditingProfile[])=>EditingProfile[]):Promise<EditingProfile[]>{
 const task=queue.then(async()=>{const next=fn(await loadProfiles());await kvSet(KEY,next);return next;});
 queue=task.catch(()=>undefined);return task;
}
export function saveProfile(p:EditingProfile):Promise<EditingProfile[]>{
 const snapshot={...structuredClone(p),name:p.name.trim(),updatedAt:Date.now()};
 const invalid=validateProfile(snapshot);if(invalid)return Promise.reject(new Error(invalid));
 return mutate(items=>[...items.filter(i=>i.id!==snapshot.id),snapshot]);
}
export function removeProfile(id:string):Promise<EditingProfile[]>{return mutate(items=>items.filter(i=>i.id!==id));}
export function profileSnapshot(p:EditingProfile):EditingProfile{return structuredClone(p);}
export function profileInstructions(p:EditingProfile):string{
 return [`Perfil: ${p.name}`,`Canal: ${p.channel||'Não definido'}`,`Visual: ${p.visualStyle}`,`Ritmo: ${p.pacing}`,`Cena média: ${p.sceneSeconds}s`,`Transições: ${p.transitions}`,`Motion graphics: ${p.motionFrequency} — ${p.motionStyle}`,`Criação de motions: ${MOTION_MODES.find(m=>m.id===(p.motionCreationMode??'creative'))?.instruction}`,`Fonte: ${p.font}`,`Cores: ${p.colors}`,`Trilha: ${p.musicStyle} (volume relativo ${p.musicVolume}%)`,`SFX: ${p.sfxStyle} (volume relativo ${p.sfxVolume}%)`,`Mídias: ${p.mediaPolicy}`,`Fontes preferidas: ${p.sources.join(', ')}`,`Instruções adicionais: ${p.instructions}`,...learnedLines(p)].join('\n');
}
function learnedLines(p:EditingProfile):string[]{
 const refs=p.references??[];
 if(!refs.length)return [];
 const range=(pick:(m:EditMeasures)=>number,unit:string)=>{const v=refs.map(r=>pick(r.measures));const [a,b]=[Math.min(...v),Math.max(...v)];return a===b?`${a}${unit}`:`${a} a ${b}${unit}`;};
 return [
  `Medido em ${refs.length} vídeo(s) de referência: ${range(m=>m.cutsPerMinute,' cortes/min')}; plano típico de ${range(m=>Math.round(m.medianShotMs/100)/10,' s')}; na abertura, plano de ${range(m=>Math.round(m.openingShotMs/100)/10,' s')}`,
  ...(p.lessons??[]).map(l=>`Como edita — ${l.topic}: ${l.text}`),
 ];
}
/** The same style in the form a video project carries, which the editor's AI follows on every edit. */
export function profileDesignStyle(p:EditingProfile):DesignStyle{
 const palette=paletteOf(p.colors);const {text}=coverOf(p.colors);
 const accents=palette.slice(1).filter(c=>c!==text);
 return {
  colors:palette.length?[{role:'background',value:palette[0]!},{role:'text',value:text},...accents.map((value,i)=>({role:i?`accent ${i+1}`:'accent',value}))]:[],
  fonts:p.font.trim()?[{role:'heading',family:p.font.trim()}]:[],
  styleGuide:profileInstructions(p),
 };
}
