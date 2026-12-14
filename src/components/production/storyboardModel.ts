import type {Chapter,Production} from './productionModel';
import type {ChapterAudio} from './narrationModel';
import {audioPath,isApproved,splitText} from './narrationModel';
import type {SavedMedia} from './productionMediaModel';
import {kvGet,kvSet} from '../../persist/sharedKv';
export const FPS=30;
export type Motion='none'|'title'|'date'|'concept';
export type Movement='static'|'push'|'pull';
export interface SpeechBeat {id:string;text:string;start:number;end:number;src?:string;estimated:boolean}
export interface Scene {beatId:string;mediaId:string|null;motion:Motion;label:string;movement:Movement;reason:string;searchQuery:string}
export interface ChapterPlan {version:1;chapterId:string;signature:string;beats:SpeechBeat[];scenes:Scene[];origin:'ai'|'local';approved:boolean;projectId?:string;updatedAt:number}
export function speechBeats(c:Chapter,a:ChapterAudio,wpm:number):SpeechBeat[]{
 if(a.manual&&audioPath(a.manual.src)&&Number.isFinite(a.manual.duration)&&a.manual.duration>0){
  const parts=splitText(c.text);const weights=parts.map(x=>Math.max(1,x.trim().split(/\s+/).length));const sum=weights.reduce((x,y)=>x+y,0);
  let cursor=0;const total=Math.max(parts.length,Math.round(a.manual.duration*FPS));
  return parts.map((text,i)=>{const start=cursor;const remaining=parts.length-i-1;cursor=i===parts.length-1?total:Math.min(total-remaining,Math.max(start+1,Math.round(total*weights.slice(0,i+1).reduce((x,y)=>x+y,0)/sum)));return {id:c.id+'-'+i,text,start,end:cursor,estimated:true};});
 }
 let cursor=0;
 return a.parts.map(p=>{const actual=audioPath(p.src)&&typeof p.duration==='number'&&Number.isFinite(p.duration)&&p.duration>0;const start=cursor;cursor+=Math.max(1,Math.round((actual?p.duration!:Math.max(1,p.text.trim().split(/\s+/).length)/Math.max(1,wpm)*60)*FPS));return {id:p.id,text:p.text,start,end:cursor,src:actual?p.src:undefined,estimated:!actual};});
}
export function availableMedia(c:Chapter,items:SavedMedia[]):SavedMedia[]{return items.filter(m=>m.chapterId===c.id&&m.approved&&!!m.rightsNote.trim()&&audioPath(m.localSrc)&&(m.kind==='image'||m.kind==='video'));}
export function planSignature(c:Chapter,a:ChapterAudio,p:Production,media:SavedMedia[]):string{
 return JSON.stringify([c.text,a,p.wordsPerMinute,p.profile??null,media.map(m=>[m.id,m.localSrc,m.approved,m.query,m.title])]);
}
const tokens=(s:string)=>new Set((s.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu)??[]));
export function localScenes(beats:SpeechBeat[],media:SavedMedia[]):Scene[]{
 const used=new Set<string>();
 return beats.map((b,i)=>{const words=tokens(b.text);const ranked=media.map(m=>({m,score:[...tokens([m.title,m.query,m.author].join(' '))].filter(w=>words.has(w)).length-(used.has(m.id)?2:0)})).sort((a,b)=>b.score-a.score);const chosen=ranked[0]&&ranked[0].score>0?ranked[0].m:undefined;if(chosen)used.add(chosen.id);
 const date=b.text.match(/\b(?:1[0-9]{3}|20[0-9]{2})\b/)?.[0];
 return {beatId:b.id,mediaId:chosen?.id??null,motion:date?'date':chosen?'none':i===0?'title':'concept',label:date??(chosen?'':b.text.split(/\s+/).slice(0,7).join(' ')),movement:chosen?.kind==='image'?'push':'static',reason:chosen?'Correspondência de termos; confirmar relação visual.':'Sem mídia correspondente; revisar proposta gráfica.',searchQuery:b.text.split(/\s+/).slice(0,10).join(' ')};});
}
export function validateScenes(raw:unknown,beats:SpeechBeat[],media:SavedMedia[]):Scene[]{
 if(!Array.isArray(raw)||raw.length!==beats.length)throw Error('Storyboard incompleto.');
 const ids=new Set(media.map(m=>m.id));const seen=new Set<string>();
 const scenes=raw.map((value):Scene=>{if(!value||typeof value!=='object')throw Error('Cena inválida.');const s=value as Scene;
 if(typeof s.beatId!=='string'||!beats.some(b=>b.id===s.beatId)||seen.has(s.beatId)||!(s.mediaId===null||ids.has(s.mediaId))||!['none','title','date','concept'].includes(s.motion)||!['static','push','pull'].includes(s.movement)||typeof s.label!=='string'||typeof s.reason!=='string'||typeof s.searchQuery!=='string'||(!s.mediaId&&s.motion==='none'))throw Error('Cena inválida ou mídia não autorizada.');
 seen.add(s.beatId);return {beatId:s.beatId,mediaId:s.mediaId,motion:s.motion,label:s.label.slice(0,180),movement:s.movement,reason:s.reason.slice(0,1000),searchQuery:s.searchQuery.slice(0,220)};});
 return beats.map(b=>scenes.find(s=>s.beatId===b.id)!);
}
export function canAssemble(a:ChapterAudio,beats:SpeechBeat[]):boolean{return isApproved(a)&&beats.length>0&&(a.manual?audioPath(a.manual.src)&&a.manual.duration>0:beats.every(b=>!b.estimated&&audioPath(b.src)));}
const key=(id:string)=>'writing-storyboards:'+id;
export async function loadPlans(id:string):Promise<Record<string,ChapterPlan>>{return await kvGet<Record<string,ChapterPlan>>(key(id))??{};}
export async function savePlans(id:string,plans:Record<string,ChapterPlan>):Promise<void>{await kvSet(key(id),structuredClone(plans));}
