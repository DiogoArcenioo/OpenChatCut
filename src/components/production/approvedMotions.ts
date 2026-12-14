import {kvGetFresh,kvSet} from '../../persist/sharedKv';
import {loadProject,docFromTimeline} from '../../persist/projectStore';
import {getCompiledTemplate,validateTemplate} from '../../template-host';
import type {TimelineItem,ProjectDoc} from '../../editor/types';
export interface ApprovedMotion {id:string;name:string;description:string;createdAt:number;doc:ProjectDoc}
const KEY='writing-approved-motions';
export async function listApprovedMotions():Promise<ApprovedMotion[]>{return await kvGetFresh<ApprovedMotion[]>(KEY)??[];}
export async function listMotionClips(projectId:string){
 const doc=await loadProject(projectId);if(!doc)throw Error('Projeto não encontrado.');
 return doc.timelines.flatMap(t=>t.items.filter(i=>i.kind==='motion-graphic'&&!!i.code&&!i.name.startsWith('PENDENTE')).map(i=>({timelineId:t.id,id:i.id,name:i.name,seconds:i.durationInFrames/t.fps})));
}
let queue:Promise<unknown>=Promise.resolve();
export function saveApprovedMotion(projectId:string,timelineId:string,clipId:string,name:string,description:string):Promise<ApprovedMotion>{
 const task=queue.then(async()=>{
 if(!name.trim())throw Error('Informe o nome.');
 const doc=await loadProject(projectId);const t=doc?.timelines.find(t=>t.id===timelineId);const clip=t?.items.find(i=>i.id===clipId);
 if(!doc||!t||!clip||clip.kind!=='motion-graphic'||!clip.code||clip.name.startsWith('PENDENTE'))throw Error('Motion não disponível.');
 validateTemplate(clip.code);getCompiledTemplate(clip.code);
 // A reusable clip is a snapshot. Keep source assets referenced by props; do not copy other timeline clips.
 const item:TimelineItem={...structuredClone(clip),id:crypto.randomUUID(),track:'V1',startFrame:0};
 const saved:ApprovedMotion={id:crypto.randomUUID(),name:name.trim().slice(0,120),description:description.trim().slice(0,1000),createdAt:Date.now(),doc:docFromTimeline({fps:t.fps,width:t.width,height:t.height,items:[item],assets:structuredClone(doc.assets),selectedId:null,trackOrder:['V1'],tracks:{V1:{kind:'video',name:'Motion'}}},'Motion aprovado')};
 await kvSet(KEY,[...(await listApprovedMotions()),saved]);return saved;
 });queue=task.catch(()=>undefined);return task;
}
export function removeApprovedMotion(id:string):Promise<void>{const task=queue.then(async()=>{await kvSet(KEY,(await listApprovedMotions()).filter(m=>m.id!==id));});queue=task.catch(()=>undefined);return task;}
