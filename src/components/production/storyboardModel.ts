import {kvGet,kvSet} from '../../persist/sharedKv';
import type {ChapterPlan} from './storyboardCore';
export * from './storyboardCore';
const key=(id:string)=>'writing-storyboards:'+id;
export async function loadPlans(id:string):Promise<Record<string,ChapterPlan>>{return await kvGet<Record<string,ChapterPlan>>(key(id))??{};}
export async function savePlans(id:string,plans:Record<string,ChapterPlan>):Promise<void>{await kvSet(key(id),structuredClone(plans));}
