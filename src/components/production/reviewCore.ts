import type {ProjectDoc} from '../../editor/types';
import type {ChapterPlan} from './storyboardCore';
export interface Finding {severity:'blocker'|'warning';category:string;startFrame:number;endFrame:number;description:string;fix:string}
export interface AgentReview {findings:Finding[];sampledFrames:number[];notes:string;audioChecked:boolean}
export interface ReviewRecord {projectId:string;revision:string;round:number;technical:Finding[];agent:AgentReview;createdAt:number}
export function covered(intervals:{startFrame:number;durationInFrames:number}[],end:number):{startFrame:number;endFrame:number}[]{
 const gaps=[];let cursor=0;
 for(const i of [...intervals].sort((a,b)=>a.startFrame-b.startFrame)){if(i.startFrame>=end)break;if(i.startFrame>cursor)gaps.push({startFrame:cursor,endFrame:Math.min(end,i.startFrame)});cursor=Math.max(cursor,i.startFrame+i.durationInFrames);}
 if(cursor<end)gaps.push({startFrame:cursor,endFrame:end});return gaps;
}
export function technicalReview(doc:ProjectDoc,plan:ChapterPlan):Finding[]{
 const t=doc.timelines.find(x=>x.id===doc.activeTimelineId)??doc.timelines[0];if(!t)throw Error('Timeline ausente.');
 const end=Math.round((plan.beats.at(-1)?.end??0)*t.fps/30);
 const issues:Finding[]=[];
 const add=(severity:Finding['severity'],category:string,startFrame:number,endFrame:number,description:string,fix:string)=>issues.push({severity,category,startFrame,endFrame,description,fix});
 const visible=t.items.filter(i=>!t.tracks?.[i.track]?.hidden);
 const picture=visible.filter(i=>i.kind!=='audio');
 const voice=visible.filter(i=>i.kind==='audio'&&(t.tracks?.[i.track]?.role==='anchor'||i.track==='A1')&&!t.tracks?.[i.track]?.muted&&(i.volume??1)>0);
 for(const g of covered(picture,end))add('blocker','visual-gap',g.startFrame,g.endFrame,'Trecho sem clipe visual visível.','Inserir imagem, vídeo ou motion apropriado.');
 for(const g of covered(voice,end))add('warning','voice-gap',g.startFrame,g.endFrame,'Trecho sem clipe de narração audível pela configuração.','Verificar pausa intencional ou recuperar narração.');
 for(const i of t.items){
 const stop=i.startFrame+i.durationInFrames;
 if(i.name.startsWith('PENDENTE')||i.props?.text==='Mídia pendente')add('blocker','placeholder',i.startFrame,stop,'Placeholder de edição: '+i.name,'Substituir por cena concluída.');
 if(['image','video','audio','gif','svg'].includes(i.kind)&&!i.src)add('blocker','missing-source',i.startFrame,stop,'Clipe sem referência de mídia: '+i.name,'Religar mídia.');
 if(i.kind==='motion-graphic'&&!i.code&&!i.templateId)add('blocker','missing-motion',i.startFrame,stop,'Motion sem código ou template.','Restaurar ou criar animação.');
 if(i.kind==='audio'&&t.tracks?.[i.track]?.role==='follower'&&(i.volume??1)>.5)add('warning','mix-level',i.startFrame,stop,'Acompanhamento com volume alto.','Revisar mixagem ouvindo a narração.');
 if(stop>end+Math.round(t.fps*.5))add('warning','overrun',i.startFrame,stop,'Clipe ultrapassa duração planejada.','Verificar final e aparar se necessário.');
 }
 for(const b of plan.beats){const s=plan.scenes.find(x=>x.beatId===b.id);if(s?.motion==='custom'&&!picture.some(i=>i.kind==='motion-graphic'&&!i.name.startsWith('PENDENTE')&&i.startFrame<Math.round(b.end*t.fps/30)&&i.startFrame+i.durationInFrames>Math.round(b.start*t.fps/30)))add('blocker','custom-motion',Math.round(b.start*t.fps/30),Math.round(b.end*t.fps/30),'Motion exclusivo ainda não encontrado neste trecho.','Criar motion ou revisar storyboard.');}
 return issues.slice(0,250);
}
export function validateAgentReview(raw:unknown,end:number):AgentReview{
 if(!raw||typeof raw!=='object')throw Error('Revisão inválida.');const v=raw as AgentReview;
 if(!Array.isArray(v.findings)||v.findings.length>100||!Array.isArray(v.sampledFrames)||v.sampledFrames.length<1||v.sampledFrames.length>40||v.sampledFrames.some(x=>!Number.isSafeInteger(x)||x<0||x>=end)||typeof v.notes!=='string'||v.notes.length>3000||typeof v.audioChecked!=='boolean')throw Error('Revisão inválida.');
 const findings=v.findings.map(f=>{if(!f||!['blocker','warning'].includes(f.severity)||!Number.isSafeInteger(f.startFrame)||!Number.isSafeInteger(f.endFrame)||f.startFrame<0||f.endFrame<=f.startFrame||f.endFrame>end||[f.category,f.description,f.fix].some(s=>typeof s!=='string'||!s.trim()||s.length>1000))throw Error('Problema inválido.');return {severity:f.severity,category:f.category,startFrame:f.startFrame,endFrame:f.endFrame,description:f.description,fix:f.fix};});
 return {findings,sampledFrames:[...new Set(v.sampledFrames)].sort((a,b)=>a-b),notes:v.notes,audioChecked:v.audioChecked};
}
export function reviewFingerprint(doc:ProjectDoc):string{return JSON.stringify(doc);}
export function canApproveReview(review:ReviewRecord):boolean{return ![...review.technical,...review.agent.findings].some(f=>f.severity==='blocker');}
