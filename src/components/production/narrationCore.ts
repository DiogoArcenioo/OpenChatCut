import type {ChapterAudio} from './narrationModel';
export function splitText(text:string):string[]{
 const chunks=text.match(/[^.!?\n]+(?:[.!?]+(?=\s|$)|$)|[^\n]+/gu)??[];
 // Preserve all punctuation and words; use paragraph/sentence boundaries with a fallback for long passages.
 const sentences=text.trim().split(/(?<=[.!?])\s+|\n+/u).filter(Boolean);
 void chunks;
 return sentences.flatMap(s=>s.length<=1000?[s]:s.match(/.{1,1000}(?:\s|$)|.{1,1000}/gu)??[s]).map(s=>s.trim()).filter(Boolean);
}
export function isApproved(c:ChapterAudio):boolean{return c.manual?c.manual.approved:!!c.parts.length&&c.parts.every(p=>!!p.src&&p.approved);}
export function audioPath(src:unknown):src is string{return typeof src==='string'&&src.startsWith('/media/uploads/')&&!src.includes('..');}
