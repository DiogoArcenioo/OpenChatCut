import {kvGet,kvSet} from '../../persist/sharedKv';
import type {Chapter} from './productionModel';
export interface VoiceProfile {id:string;name:string;voiceId:string}
export interface NarrationPart {id:string;text:string;src?:string;duration?:number;approved:boolean;voice?:string;generatedText?:string;/** Fidelidade ao texto (0–1) medida pelo Whisper no clonador local. */quality?:number}
export interface ChapterAudio {chapterId:string;sourceText:string;parts:NarrationPart[];manual?:{src:string;duration:number;approved:boolean}}
export interface NarrationState {voices:VoiceProfile[];voiceId:string;speed:number;pauseMs:number;pronunciations:string;chapters:Record<string,ChapterAudio>}
export const emptyNarration=():NarrationState=>({voices:[],voiceId:'',speed:1,pauseMs:250,pronunciations:'',chapters:{}});
export function splitText(text:string):string[]{
 const chunks=text.match(/[^.!?\n]+(?:[.!?]+(?=\s|$)|$)|[^\n]+/gu)??[];
 // Preserve all punctuation and words; use paragraph/sentence boundaries with a fallback for long passages.
 const sentences=text.trim().split(/(?<=[.!?])\s+|\n+/u).filter(Boolean);
 void chunks;
 return sentences.flatMap(s=>s.length<=1000?[s]:s.match(/.{1,1000}(?:\s|$)|.{1,1000}/gu)??[s]).map(s=>s.trim()).filter(Boolean);
}
export function makeChapter(c:Chapter):ChapterAudio{return {chapterId:c.id,sourceText:c.text,parts:splitText(c.text).map((text,i)=>({id:c.id+'-'+i,text,approved:false}))};}
export function chapterAudio(s:NarrationState,c:Chapter):ChapterAudio{const existing=s.chapters[c.id];return existing?.sourceText===c.text?existing:makeChapter(c);}
export function correctedText(text:string,rules:string):string{
 let result=text;for(const line of rules.split('\n')){const at=line.indexOf('=>');if(at<1)continue;const from=line.slice(0,at).trim(),to=line.slice(at+2).trim();if(from&&to)result=result.split(from).join(to);}return result;
}
export function isApproved(c:ChapterAudio):boolean{return c.manual?c.manual.approved:!!c.parts.length&&c.parts.every(p=>!!p.src&&p.approved);}
export async function loadNarration(id:string):Promise<NarrationState>{return await kvGet<NarrationState>('writing-narration:'+id)??emptyNarration();}
export async function saveNarration(id:string,state:NarrationState):Promise<void>{await kvSet('writing-narration:'+id,structuredClone(state));}
export function audioPath(src:unknown):src is string{return typeof src==='string'&&src.startsWith('/media/uploads/')&&!src.includes('..');}
