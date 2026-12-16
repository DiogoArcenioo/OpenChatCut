import { kvGet,kvSet } from '../../persist/sharedKv';
export interface Candidate {platform:string;kind:'image'|'video'|'audio';previewUrl:string;importUrl:string;sourceUrl?:string;author?:string;title?:string;width?:number;height?:number;durationSeconds?:number;license?:string}
export interface SavedMedia extends Candidate {id:string;chapterId:string;query:string;rightsNote:string;approved:boolean;localSrc?:string;downloadError?:string}
export const PROVIDERS=[{id:'brave',label:'Brave Search',key:'BRAVE_SEARCH_API_KEY',kinds:['image']},{id:'pexels',label:'Pexels',key:'PEXELS_API_KEY',kinds:['image','video']},{id:'pixabay',label:'Pixabay',key:'PIXABAY_API_KEY',kinds:['image','video']},{id:'unsplash',label:'Unsplash',key:'UNSPLASH_ACCESS_KEY',kinds:['image']},{id:'freesound',label:'Freesound',key:'FREESOUND_API_KEY',kinds:['audio']},{id:'wikimedia',label:'Wikimedia Commons',key:'',kinds:['image']}] as const;
/** Fontes que funcionam sem chave de API (Wikimedia Commons). */
export function keyless(p:{key:string}):boolean{return p.key==='';}
export function safeHttp(value:unknown):value is string{if(typeof value!=='string')return false;try{return ['http:','https:'].includes(new URL(value).protocol);}catch{return false;}}
export function validCandidate(value:unknown):value is Candidate{if(!value||typeof value!=='object')return false;const v=value as Candidate;return PROVIDERS.some(p=>p.id===v.platform)&&['image','video','audio'].includes(v.kind)&&safeHttp(v.previewUrl)&&safeHttp(v.importUrl);}
export function addCandidate(items:SavedMedia[],c:Candidate,chapterId:string,query:string):SavedMedia[]{if(items.some(i=>i.importUrl===c.importUrl&&i.chapterId===chapterId))return items;return [...items,{...c,id:crypto.randomUUID(),chapterId,query,rightsNote:'',approved:false}];}
export function approveCandidate(item:SavedMedia,note:string):SavedMedia{return {...item,rightsNote:note.trim(),approved:note.trim().length>0};}
export async function loadMedia(id:string):Promise<SavedMedia[]>{return await kvGet<SavedMedia[]>('writing-media:'+id)??[];}
export async function persistMedia(id:string,items:SavedMedia[]):Promise<void>{await kvSet('writing-media:'+id,structuredClone(items));}
