import type {Chapter} from './productionModel';
import {PROVIDERS,validCandidate,type Candidate,type SavedMedia} from './productionMediaModel';
const STOP=new Set('a o as os um uma uns umas de da do das dos em no na nos nas e ou que se por para com sem ao aos à às é são foi eram era ser ter tem tinha mais muito muitos muito também como isso esse essa este esta aquele aquela sua seu suas seus eles elas ele ela nós você quando onde sobre entre até após antes mesmo ainda durante cada outro outra não sim mas então pelo pela pelos pelas todo toda todos todas há desde porque qual quais já só lhe lhes the and of in to is was were for with on at from by as an be this that these those it its he she they we you are have had has not or but'.split(/\s+/));
export interface SearchTask {chapterId:string;query:string;provider:string;kind:'image'|'video'}
export function chapterQueries(c:Chapter,max=3):string[]{
 const words=(c.text.match(/[\p{L}\p{N}][\p{L}\p{N}-]*/gu)??[]).filter(w=>w.length>=3&&!STOP.has(w.toLowerCase()));
 const title=c.title.replace(/^capítulo\s*\d*\s*[-–—:]?\s*/i,'').trim();
 const usefulTitle=title&&!/^(introdução|conclusão|sem título|capítulo sem título)$/i.test(title)?title:'';
 const counts=new Map<string,{word:string;count:number}>();
 for(const w of words){const k=w.toLowerCase();const old=counts.get(k);counts.set(k,{word:old?.word??w,count:(old?.count??0)+1});}
 const top=[...counts.values()].sort((a,b)=>b.count-a.count).slice(0,5).map(x=>x.word);
 const parts=c.text.split(/(?<=[.!?])\s+|\n+/u).filter(Boolean);
 const queries=[usefulTitle&&[usefulTitle,...top.slice(0,3)].join(' '),top.join(' '),...parts.slice(0,4).map(p=>(p.match(/[\p{L}\p{N}][\p{L}\p{N}-]*/gu)??[]).filter(w=>w.length>=3&&!STOP.has(w.toLowerCase())).slice(0,6).join(' '))].filter((q):q is string=>!!q&&q.trim().length>=3);
 return [...new Set(queries.map(q=>q.slice(0,180)))].slice(0,max);
}
export function buildTasks(chapters:Chapter[],sources:readonly string[],kind:'image'|'video'|'both',limit:number):SearchTask[]{
 const tasks:SearchTask[]=[];
 for(const c of chapters)for(const q of chapterQueries(c,limit))for(const p of PROVIDERS){
  if(!sources.includes(p.id))continue;
  for(const k of (kind==='both'?['image','video']: [kind]) as ('image'|'video')[])if((p.kinds as readonly string[]).includes(k))tasks.push({chapterId:c.id,query:q,provider:p.id,kind:k});
 }
 return tasks;
}
export async function fetchCandidates(task:SearchTask,signal:AbortSignal):Promise<Candidate[]>{
 const url=task.provider==='brave'?'/api/brave-images?'+new URLSearchParams({query:task.query}):'/api/stock-search?'+new URLSearchParams({query:task.query,kind:task.kind,platforms:task.provider,limitPerPlatform:'6'});
 const r=await fetch(url,{signal});const data=await r.json() as {results?:unknown[];configured?:boolean;error?:string;warnings?:string[]};
 if(!r.ok||data.configured===false)throw Error(data.error??'Provedor indisponível');
 const results=(data.results??[]).filter(validCandidate);
 if(!results.length&&data.warnings?.length)throw Error('Provedor retornou avisos sem resultados.');
 return results.filter(x=>x.platform===task.provider&&x.kind===task.kind);
}
export function eligibleDownload(item:SavedMedia):boolean{return item.approved&&!!item.rightsNote.trim()&&!item.localSrc;}
export async function downloadCandidate(item:SavedMedia,signal:AbortSignal):Promise<string>{
 if(!eligibleDownload(item))throw Error('Aprovação de uso necessária.');
 const r=await fetch('/api/import-url',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:item.importUrl}),signal});
 const data=await r.json() as {ok?:boolean;path?:string;error?:string;contentType?:string};
 if(!r.ok||!data.ok||typeof data.path!=='string'||!/^\/media\/uploads\/[^/]+$/.test(data.path)||data.path.includes('..'))throw Error(data.error??'Servidor não armazenou o arquivo.');
 return data.path;
}
