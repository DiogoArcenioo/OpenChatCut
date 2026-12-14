import type { EditingProfile } from '../profiles/profileModel';
import { kvGet, kvSet } from '../../persist/sharedKv';
import { narrationWords, wordCount, type ScriptProject } from '../scripts/scriptProjects';
export const STAGES = [
  { id:'script', label:'Roteiro', detail:'Revisar e aprovar o texto que será usado na produção.' },
  { id:'narration', label:'Narração', detail:'Gerar a voz por capítulo e revisar o áudio.' },
  { id:'media', label:'Pesquisa de mídias', detail:'Buscar imagens e vídeos relacionados ao texto.' },
  { id:'analysis', label:'Análise de mídias', detail:'Verificar relevância e qualidade dos arquivos.' },
  { id:'direction', label:'Direção audiovisual', detail:'Planejar cenas, movimentos, efeitos e trilhas.' },
  { id:'assembly', label:'Montagem', detail:'Construir a timeline editável do vídeo.' },
  { id:'review', label:'Revisão', detail:'Conferir vídeo, áudio e sincronização.' },
] as const;
export type StageId = typeof STAGES[number]['id'];
export type ProductionStatus = 'draft' | 'active' | 'paused';
export interface Chapter { id:string; title:string; text:string; words:number }
export interface Production { version:1; scriptId:string; source:ScriptProject; status:ProductionStatus; approved:boolean; selectedIds:string[]; wordsPerMinute:number; notes:string; profile?:EditingProfile; updatedAt:number }
export function chaptersOf(script:ScriptProject):Chapter[] {
  const sections:Chapter[]=[];
  let current:Chapter={id:'intro',title:'Introdução',text:'',words:0};
  for(const b of script.blocks){
    if(b.kind==='chapter'){
      if(current.id!=='intro'||current.text.trim())sections.push(current);
      current={id:b.id,title:b.text.trim()||'Capítulo sem título',text:'',words:0};
    }else{
      current.text += (current.text?'\n\n':'')+b.text;
      current.words=wordCount(current.text);
    }
  }
  if(current.id!=='intro'||current.text.trim()||!sections.length)sections.push(current);
  return sections;
}
export function initialProduction(script:ScriptProject):Production {
  return {version:1,scriptId:script.id,source:structuredClone(script),status:'draft',approved:false,selectedIds:chaptersOf(script).filter(c=>c.words>0).map(c=>c.id),wordsPerMinute:145,notes:'',updatedAt:Date.now()};
}
export function selectedWords(p:Production):number {return chaptersOf(p.source).filter(c=>p.selectedIds.includes(c.id)).reduce((n,c)=>n+c.words,0);}
export function canStart(p:Production):boolean {return p.approved && selectedWords(p)>0 && narrationWords(p.source)>0;}
export function sourceChanged(p:Production,s:ScriptProject):boolean {return p.source.title!==s.title||JSON.stringify(p.source.blocks)!==JSON.stringify(s.blocks);}
export function replaceSource(p:Production,s:ScriptProject):Production {
  return {...initialProduction(s),wordsPerMinute:p.wordsPerMinute,notes:p.notes,profile:p.profile};
}
export function durationLabel(words:number,wpm:number):string {
  const seconds=Math.round(words/Math.max(1,wpm)*60);
  return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
}
export async function readProduction(id:string):Promise<Production|undefined>{return kvGet<Production>('writing-production:'+id);}
let tail:Promise<unknown>=Promise.resolve();
export function saveProduction(p:Production):Promise<void>{
  const copy=structuredClone(p);
  const task=tail.then(()=>kvSet('writing-production:'+copy.scriptId,copy));
  tail=task.catch(()=>undefined);return task;
}
