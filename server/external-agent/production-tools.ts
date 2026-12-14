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
const identifier={type:'string' as const,pattern:'^[a-zA-Z0-9_-]{1,160}$'};
const readHints={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false};
export const PRODUCTION_TOOLS:Tool[]=[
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
 const media=availableMedia(c,await read<SavedMedia[]>(store,'writing-media:'+scriptId)??[]);
 const beats=speechBeats(c,a,p.wordsPerMinute);if(!beats.length||beats.length>250)throw Error('Capítulo vazio ou acima de 250 frases; divida o texto.');
 const signature=planSignature(c,a,p,media);const contextToken=createHash('sha256').update(signature).digest('hex');
 return {scriptId,chapter:c,profile:p.profile, motionCreationMode:p.profile?.motionCreationMode??'creative',motionGuidance:'Library optional. Custom scenes require a motionBrief. Author actual Remotion code in the native editor after assembly; replace pending markers and preview before approval.',beats,media,signature,contextToken,readyToAssemble:canAssemble(a,beats),fps:30};
}
export async function callProductionTool(name:string,args:Record<string,unknown>){
 if(name==='list_script_projects'){
  const ids=await read<string[]>(reader,'writing-projects')??[];
  const result=[];for(const raw of ids.slice(0,500)){const s=await read<ScriptRecord>(reader,'writing-project:'+id(raw));if(s&&!s.deleted)result.push({id:s.id,title:s.title,updatedAt:s.updatedAt});}return {scripts:result};
 }
 const scriptId=id(args.scriptId);
 if(name==='read_chapter_context'){
  const c=await context(reader,scriptId,args.chapterId===undefined?undefined:id(args.chapterId));
  if(!('signature' in c))return c;
  const {signature,...safe}=c;void signature;return safe;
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
