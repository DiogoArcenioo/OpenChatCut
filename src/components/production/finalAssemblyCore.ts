import type {ProjectDoc,Timeline,TimelineItem} from '../../editor/types';
import {validateSequenceGraph,resolveTimelineRenderPlan} from '../../editor/sequenceGraph';
export interface FinalChapter {chapterId:string;title:string;projectId:string;revision:string;doc:ProjectDoc}
export interface ChapterPlacement {chapterId:string;title:string;projectId:string;revision:string;startFrame:number;durationFrames:number}
export function combineChapters(chapters:FinalChapter[],title:string,id:()=>string=()=>crypto.randomUUID()):{doc:ProjectDoc;placements:ChapterPlacement[]}{
 if(!chapters.length)throw Error('Selecione capítulos aprovados.');
 const first=chapters[0]!.doc;const base=first.timelines.find(t=>t.id===first.activeTimelineId);if(!base)throw Error('Timeline principal ausente.');
 const assets:ProjectDoc['assets']=[],mediaFolders:ProjectDoc['mediaFolders']=[],timelines:Timeline[]=[],items:TimelineItem[]=[],placements:ChapterPlacement[]=[];
 const timelineIds=new Set<string>(),assetIds=new Set<string>(),folderIds=new Set<string>(),chapterIds=new Set<string>();
 let cursor=0;
 for(const chapter of chapters){
  if(chapterIds.has(chapter.chapterId))throw Error('Capítulo duplicado.');chapterIds.add(chapter.chapterId);
  const d=structuredClone(chapter.doc);validateSequenceGraph(d);
  const root=d.timelines.find(t=>t.id===d.activeTimelineId);if(!root)throw Error('Timeline ausente: '+chapter.title);
  if(root.fps!==base.fps||root.width!==base.width||root.height!==base.height)throw Error('Capítulos com resolução ou FPS diferentes: '+chapter.title+'. Padronize antes de unir.');
  if(d.version!==first.version)throw Error('Versões de projeto incompatíveis.');
  // Preserve IDs and all opaque code/props references; refuse conflicting IDs rather than blindly rewrite generated code.
  for(const t of d.timelines){if(timelineIds.has(t.id))throw Error('ID de timeline repetido entre capítulos. Recrie a edição conflitante.');timelineIds.add(t.id);}
  for(const a of d.assets){if(assetIds.has(a.id)){const previous=assets.find(x=>x.id===a.id);if(JSON.stringify(previous)!==JSON.stringify(a))throw Error('Conflito de mídia entre capítulos.');}else{assetIds.add(a.id);assets.push(a);}}
  for(const folder of d.mediaFolders??[]){if(folderIds.has(folder.id)){if(JSON.stringify(mediaFolders.find(x=>x.id===folder.id))!==JSON.stringify(folder))throw Error('Conflito de pasta entre capítulos.');}else{folderIds.add(folder.id);mediaFolders.push(folder);}}
  const duration=resolveTimelineRenderPlan(d,root.id).durationInFrames;
  if(!Number.isSafeInteger(duration)||duration<=0||!root.items.length)throw Error('Capítulo vazio ou duração inválida.');
  for(const t of d.timelines)timelines.push({...t,order:timelines.length+1,name:t.id===root.id?chapter.title:chapter.title+' / '+t.name,selectedId:null,selectedIds:[]});
  items.push({id:id(),track:'V1',kind:'sequence',timelineId:root.id,name:chapter.title,startFrame:cursor,durationInFrames:duration,srcInFrame:0});
  placements.push({chapterId:chapter.chapterId,title:chapter.title,projectId:chapter.projectId,revision:chapter.revision,startFrame:cursor,durationFrames:duration});cursor+=duration;
 }
 const master:Timeline={id:id(),name:title||'Documentário completo',order:0,fps:base.fps,width:base.width,height:base.height,items,selectedId:null,trackOrder:['V2','V1','A1'],tracks:{V2:{kind:'video',name:'Aberturas e overlays'},V1:{kind:'video',name:'Capítulos'},A1:{kind:'audio',name:'Áudio adicional'}},markers:placements.map(p=>({id:id(),scope:'project',fromFrame:p.startFrame,durationFrames:p.durationFrames,note:p.title,color:'blue'}))};
 const doc:ProjectDoc={version:first.version,assets,mediaFolders,timelines:[master,...timelines],activeTimelineId:master.id,...(first.designStyle?{designStyle:structuredClone(first.designStyle)}:{})};
 validateSequenceGraph(doc);resolveTimelineRenderPlan(doc,master.id);return {doc,placements};
}
