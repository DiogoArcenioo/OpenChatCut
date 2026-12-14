import {createHash,randomUUID} from 'node:crypto';
import type {Tool} from '@modelcontextprotocol/sdk/types.js';
import {getStoredEntry,withSerializedProjectStore} from '../plugins/project-store.ts';
import type {LockedProjectStore} from '../plugins/project-store.ts';
import type {ScriptRecord} from '../../src/components/scripts/scriptProjects.ts';
import type {Chapter,Production} from '../../src/components/production/productionModel.ts';
import type {ChapterAudio,NarrationState} from '../../src/components/production/narrationModel.ts';
import type {SavedMedia} from '../../src/components/production/productionMediaModel.ts';
import {speechBeats,availableMedia,planSignature,validateScenes,canAssemble,type Scene} from '../../src/components/production/storyboardCore.ts';
import {splitText} from '../../src/components/production/narrationCore.ts';
import {inspectProductionMedia,visualRevision} from './production-vision.ts';
import {validateVisualReview,type VisualReview} from '../../src/components/production/visualReview.ts';
import {soundAssets,soundSignature,validateSoundPlan} from '../../src/components/production/soundCore.ts';
import {chapterReviewContext,submitChapterReview} from './production-review.ts';
const identifier={type:'string' as const,pattern:'^[a-zA-Z0-9_-]{1,160}$'};
const readHints={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false};
export const PRODUCTION_TOOLS:Tool[]=[
 {name:'read_chapter_review',description:'Read technical findings and revision of the committed chapter edit. Use an unbound session. Inspect and correct in the native bound editor; reread after committing.',inputSchema:{type:'object',properties:{scriptId:identifier,chapterId:identifier},required:['scriptId','chapterId']},annotations:readHints},
 {name:'submit_chapter_review',description:'Record an agent review of the exact committed revision. Sample frames in the editor before submitting. Does not approve or edit the project. Report unresolved issues honestly.',inputSchema:{type:'object',properties:{scriptId:identifier,chapterId:identifier,revision:{type:'string'},review:{type:'object',properties:{notes:{type:'string'},audioChecked:{type:'boolean'},sampledFrames:{type:'array',items:{type:'integer'},maxItems:40},findings:{type:'array',maxItems:100,items:{type:'object',properties:{severity:{enum:['blocker','warning']},category:{type:'string'},startFrame:{type:'integer'},endFrame:{type:'integer'},description:{type:'string'},fix:{type:'string'}},required:['severity','category','startFrame','endFrame','description','fix']}}},required:['notes','audioChecked','sampledFrames','findings']}},required:['scriptId','chapterId','revision','review']},annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false}},
 {name:'submit_chapter_sound_plan',description:'Submit a draft sound design for user review. Read chapter context first; use soundToken and approved audio IDs. All times and fades are integer frames at 30fps. Music/ambience volume 0–0.3, SFX 0–0.5. Silence intervals mute accompaniment, never narration.',inputSchema:{type:'object',properties:{scriptId:identifier,chapterId:identifier,soundToken:{type:'string'},plan:{type:'object',properties:{notes:{type:'string'},cues:{type:'array',items:{type:'object',properties:{mediaId:identifier,role:{enum:['music','ambience','sfx']},startFrame:{type:'integer'},durationFrames:{type:'integer'},sourceFrame:{type:'integer'},volume:{type:'number'},fadeIn:{type:'integer'},fadeOut:{type:'integer'},reason:{type:'string'}},required:['mediaId','role','startFrame','durationFrames','sourceFrame','volume','fadeIn','fadeOut','reason']}},silences:{type:'array',items:{type:'object',properties:{startFrame:{type:'integer'},endFrame:{type:'integer'},reason:{type:'string'}},required:['startFrame','endFrame','reason']}}},required:['notes','cues','silences']}},required:['scriptId','chapterId','soundToken','plan']},annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false}},
 {name:'inspect_chapter_media',description:'See actual pixels of an approved downloaded chapter image or up to six video frames. Use read_chapter_context to find IDs. Returns JPEG images in sample order and an inspection ID. No arbitrary paths or remote URLs.',inputSchema:{type:'object',properties:{scriptId:identifier,chapterId:identifier,mediaId:identifier,count:{type:'integer',minimum:1,maximum:6},seconds:{type:'array',minItems:1,maxItems:6,items:{type:'number',minimum:0}}},required:['scriptId','chapterId','mediaId'],additionalProperties:false},annotations:readHints},
 {name:'submit_media_visual_review',description:'Record a visual assessment after inspect_chapter_media. Score relevance to narration and visual quality from 0 to 5. This is a model opinion, not user approval, license verification or factual identity verification.',inputSchema:{type:'object',properties:{scriptId:identifier,chapterId:identifier,mediaId:identifier,inspectionId:identifier,description:{type:'string',maxLength:1500},relevance:{type:'integer',minimum:0,maximum:5},quality:{type:'integer',minimum:0,maximum:5},verdict:{enum:['use','maybe','avoid']},issues:{type:'array',maxItems:12,items:{type:'string',maxLength:240}}},required:['scriptId','chapterId','mediaId','inspectionId','description','relevance','quality','verdict','issues'],additionalProperties:false},annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false}},
 {name:'list_script_projects',description:'List saved screenplay projects (not video projects). Use an unbound authenticated MCP transport.',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:readHints},
 {name:'read_chapter_context',description:'Read selected chapter text, frame-aligned narration, editing profile, approved downloaded visual media metadata, and current storyboard revision. No pixel analysis. Use this before submitting a proposal.',inputSchema:{type:'object',properties:{scriptId:identifier,chapterId:identifier},required:['scriptId'],additionalProperties:false},annotations:readHints},
 {name:'submit_chapter_storyboard',description:'Save a validated draft proposal, not an approved storyboard or timeline edit. Use the contextToken returned by read_chapter_context. Exactly one scene per beat. User imports and approves the proposal in the production UI. Does not overwrite an existing timeline.',inputSchema:{type:'object',properties:{scriptId:identifier,chapterId:identifier,contextToken:{type:'string'},scenes:{type:'array',maxItems:250,items:{type:'object',properties:{beatId:{type:'string'},mediaId:{type:['string','null']},motion:{enum:['none','title','date','concept','custom']},label:{type:'string',maxLength:180},movement:{enum:['static','push','pull']},reason:{type:'string',maxLength:1000},searchQuery:{type:'string',maxLength:220},motionBrief:{type:'string',maxLength:3000}},required:['beatId','mediaId','motion','label','movement','reason','searchQuery'],additionalProperties:false}}},required:['scriptId','chapterId','contextToken','scenes'],additionalProperties:false},annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false}}
];
export function isProductionTool(name:string){return PRODUCTION_TOOLS.some(t=>t.name===name);}
function id(value:unknown):string{if(typeof value!=='string'||!new RegExp(identifier.pattern).test(value))throw Error('Identificador inválido.');return value;}
type Reader=Pick<LockedProjectStore,'readEntry'>;
const reader:Reader={readEntry:getStoredEntry};
async function read<T>(store:Reader,key:string):Promise<T|undefined>{const entry=await store.readEntry(key);return entry.found?entry.value as T:undefined;}
function chaptersOf(s:ScriptRecord):Chapter[]{
 const out:Chapter[]=[];let current:Chapter={id:'intro',title:'Introdução',text:'',words:0};
 for(const b of s.blocks){if(b.kind==='chapter'){if(current.id!=='intro'||current.text.trim())out.push(current);current={id:b.id,title:b.text.trim()||'Capítulo sem título',text:'',words:0};}else{current.text+=(current.text?'\n\n':'')+b.text;current.words=current.text.trim().split(/\s+/u).filter(Boolean).length;}}
 if(current.id!=='intro'||current.text.trim()||!out.length)out.push(current);return out;
}
async function context(store:Reader,scriptId:string,chapterId?:string){
 const script=await read<ScriptRecord>(store,'writing-project:'+scriptId);if(!script||script.deleted||!Array.isArray(script.blocks))throw Error('Roteiro não encontrado.');
 const p=await read<Production>(store,'writing-production:'+scriptId);if(!p||p.version!==1)throw Error('Abra a Central de Produção e salve a configuração antes de planejar.');
 if(p.source.title!==script.title||JSON.stringify(p.source.blocks)!==JSON.stringify(script.blocks))throw Error('Atualize a versão do roteiro na Central de Produção.');
 const chapters=chaptersOf(p.source).filter(c=>p.selectedIds.includes(c.id)&&c.words>0);
 if(!chapterId)return {scriptId,title:p.source.title,chapters:chapters.map(c=>({id:c.id,title:c.title,words:c.words}))};
 const c=chapters.find(x=>x.id===chapterId);if(!c)throw Error('Capítulo não selecionado ou inexistente.');
 const n=await read<NarrationState>(store,'writing-narration:'+scriptId);
 const existing=n?.chapters[c.id];const a:ChapterAudio=existing?.sourceText===c.text?existing:{chapterId:c.id,sourceText:c.text,parts:splitText(c.text).map((text,i)=>({id:c.id+'-'+i,text,approved:false}))};
 const allMedia=await read<SavedMedia[]>(store,'writing-media:'+scriptId)??[];const media=availableMedia(c,allMedia);const audioAssets=soundAssets(c.id,allMedia);
 const beats=speechBeats(c,a,p.wordsPerMinute);if(!beats.length||beats.length>250)throw Error('Capítulo vazio ou acima de 250 frases; divida o texto.');
 const signature=planSignature(c,a,p,media);const contextToken=createHash('sha256').update(signature).digest('hex');
 const audioSignature=soundSignature(beats,audioAssets,p.profile);const soundToken=createHash('sha256').update(audioSignature).digest('hex');
 return {scriptId,chapter:c,audioAssets,soundToken,profile:p.profile, motionCreationMode:p.profile?.motionCreationMode??'creative',motionGuidance:'Library optional. Custom scenes require a motionBrief. Author actual Remotion code in the native editor after assembly; replace pending markers and preview before approval.',beats,media,signature,contextToken,readyToAssemble:canAssemble(a,beats),fps:30};
}
export async function callProductionTool(name:string,args:Record<string,unknown>){
 if(name==='list_script_projects'){
  const ids=await read<string[]>(reader,'writing-projects')??[];
  const result=[];for(const raw of ids.slice(0,500)){const s=await read<ScriptRecord>(reader,'writing-project:'+id(raw));if(s&&!s.deleted)result.push({id:s.id,title:s.title,updatedAt:s.updatedAt});}return {scripts:result};
 }
 const scriptId=id(args.scriptId);
 if(name==='read_chapter_review')return chapterReviewContext(scriptId,id(args.chapterId));
 if(name==='submit_chapter_review')return submitChapterReview(scriptId,id(args.chapterId),args.revision,args.review);
 if(name==='read_chapter_context'){
  const c=await context(reader,scriptId,args.chapterId===undefined?undefined:id(args.chapterId));
  if(!('signature' in c))return c;
  const {signature,...safe}=c;void signature;
  const reviews=await read<Record<string,VisualReview>>(reader,'writing-visual-reviews:'+scriptId)??{};
  return {...safe,visualReviews:c.media?.flatMap(m=>reviews[m.id]?.source===m.localSrc?[reviews[m.id]]:[])??[],reviewNotice:'Saved model assessments may be stale if file bytes were replaced. Reinspect before relying on them.'};
 }
 if(name==='inspect_chapter_media'||name==='submit_media_visual_review'){
  const chapterId=id(args.chapterId),mediaId=id(args.mediaId);
  const c=await context(reader,scriptId,chapterId);
  const media=c.media?.find(m=>m.id===mediaId);if(!media)throw Error('Mídia não disponível neste capítulo.');
  const key='writing-visual-inspection:'+scriptId+':'+mediaId;
  if(name==='inspect_chapter_media'){
   const result=await inspectProductionMedia(media,args.count===undefined?4:Number(args.count),args.seconds as number[]|undefined);
   const inspectionId=randomUUID();
   await withSerializedProjectStore(async store=>{await store.writeEntry(key,{inspectionId,chapterId,source:result.source,revision:result.revision,sampledSeconds:result.sampledSeconds,createdAt:Date.now()});});
   return {...result,inspectionId};
  }
  const inspection=await read<{inspectionId:string;chapterId:string;source:string;revision:string;sampledSeconds:number[];createdAt:number}>(reader,key);
  if(!inspection||inspection.inspectionId!==args.inspectionId||inspection.chapterId!==chapterId||inspection.source!==media.localSrc||Date.now()-inspection.createdAt>3600000||inspection.revision!==await visualRevision(media))throw Error('Inspeção ausente, expirada ou desatualizada. Inspecione novamente.');
  const assessment=validateVisualReview(args);
  return withSerializedProjectStore(async store=>{
   const latest=await context(store,scriptId,chapterId);if(!latest.media?.some(m=>m.id===mediaId&&m.localSrc===inspection.source))throw Error('Mídia alterada.');
   const review:VisualReview={mediaId,source:inspection.source,revision:inspection.revision,...assessment,sampledSeconds:inspection.sampledSeconds,createdAt:Date.now()};
   const reviewKey='writing-visual-reviews:'+scriptId;
   const prior=await read<Record<string,VisualReview>>(store,reviewKey)??{};
   await store.writeEntry(reviewKey,{...prior,[mediaId]:review});
   return {ok:true,review,approvedByUser:false};
  });
 }
 if(name==='submit_chapter_sound_plan'){
 const chapterId=id(args.chapterId);
 return withSerializedProjectStore(async store=>{
 const c=await context(store,scriptId,chapterId);
 if(!c.beats||!c.audioAssets||args.soundToken!==c.soundToken)throw Error('Contexto sonoro alterado. Leia novamente.');
 const plan=validateSoundPlan(args.plan,c.beats,c.audioAssets);
 await store.writeEntry('writing-sound-proposal:'+scriptId+':'+chapterId,{signature:soundSignature(c.beats,c.audioAssets,c.profile),plan});
 return {ok:true,approved:false,cueCount:plan.cues.length,next:'Importar e aprovar plano sonoro na Central de Produção.'};
 });
 }
 if(name!=='submit_chapter_storyboard')throw Error('Ferramenta desconhecida.');
 const chapterId=id(args.chapterId);
 return withSerializedProjectStore(async store=>{
  const c=await context(store,scriptId,chapterId);
  if(!('signature' in c)||!c.beats||!c.media||!c.signature)throw Error('Contexto inválido.');
  if(args.contextToken!==c.contextToken)throw Error('Contexto alterado. Leia o capítulo novamente.');
  const scenes:Scene[]=validateScenes(args.scenes,c.beats,c.media);
  const proposal={id:randomUUID(),chapterId,signature:c.signature,scenes,createdAt:Date.now()};
  await store.writeEntry('writing-mcp-proposal:'+scriptId+':'+chapterId,proposal);
  return {ok:true,proposalId:proposal.id,chapterId,sceneCount:scenes.length,approved:false,next:'Importar proposta MCP na Central de Produção; revisar e aprovar antes da montagem.'};
 });
}
