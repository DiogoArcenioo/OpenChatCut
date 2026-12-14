import type {TimelineState,TimelineItem,MediaAsset} from '../../editor/types';
import type {ChapterAudio} from './narrationModel';
import type {SavedMedia} from './productionMediaModel';
import type {EditingProfile} from '../profiles/profileModel';
import {FPS,canAssemble,type ChapterPlan} from './storyboardModel';
import {validateSoundPlan} from './soundCore';
import {docFromTimeline} from '../../persist/projectStore';
// Trusted authored motion; model outputs only text and enumerated parameters, never executable code.
const MOTION_CODE='({item}) => { const f=useCurrentFrame(); const {durationInFrames:d}=useVideoConfig(); const a=Math.min(1,f/12,Math.max(0,(d-f)/10)); const y=interpolate(f,[0,18],[24,0],{extrapolateRight:"clamp"}); return <AbsoluteFill style={{justifyContent:"center",alignItems:"center",padding:100,background:item.props.overlay?"transparent":"#10151e"}}><div style={{opacity:a,transform:"translateY("+y+"px)",textAlign:"center",maxWidth:"85%",padding:"24px 48px",background:item.props.overlay?"rgba(10,15,22,.78)":"transparent",color:"#ffffff",fontFamily:"Geist, sans-serif",fontWeight:700,fontSize:item.props.variant==="date"?136:72}}><div style={{height:5,width:100,background:item.props.accent,margin:"0 auto 28px"}} />{item.props.text}</div></AbsoluteFill>; }';
export function assembleChapter(plan:ChapterPlan,a:ChapterAudio,media:SavedMedia[],profile?:EditingProfile,sounds:SavedMedia[]=[]){
 if(!plan.approved||!canAssemble(a,plan.beats))throw Error('Aprove o storyboard e a narração antes de montar.');
 const items:TimelineItem[]=[];const assets:MediaAsset[]=[];
 const id=()=>crypto.randomUUID();
 function addFile(src:string,kind:'image'|'video'|'audio',name:string,start:number,duration:number,sourceDuration:number,extra:Partial<TimelineItem>={}){
  const assetId=id();assets.push({id:assetId,name,kind,src,durationInFrames:sourceDuration});
  items.push({id:id(),name,track:kind==='audio'?'A1':'V1',kind,src,sourceAssetId:assetId,startFrame:start,durationInFrames:duration,...extra});
 }
 if(a.manual)addFile(a.manual.src,'audio','Narração',0,Math.max(1,Math.round(a.manual.duration*FPS)),Math.max(1,Math.round(a.manual.duration*FPS)),{volume:1});
 else for(const b of plan.beats)addFile(b.src!,'audio',b.text.slice(0,70),b.start,b.end-b.start,b.end-b.start,{volume:1});
 const accent=profile?.colors.match(/#[0-9a-fA-F]{6}\b/)?.[0]??'#d8cbb3';
 for(const b of plan.beats){
  const scene=plan.scenes.find(s=>s.beatId===b.id)!;const duration=b.end-b.start;
  const m=media.find(x=>x.id===scene.mediaId);let hasPicture=false;
  if(m?.localSrc&&m.approved&&(m.kind==='image'||m.kind==='video')){
   const sourceFrames=m.kind==='image'?duration:Math.floor((m.durationSeconds??0)*FPS);
   if(sourceFrames>=duration){addFile(m.localSrc,m.kind,m.title??m.query,b.start,duration,sourceFrames,{volume:0,...(m.kind==='image'&&scene.movement!=='static'?{zoom:{shape:scene.movement==='push'?'slow-push':'zoom-out',magnification:1.12},backgroundFill:true}:{})});hasPicture=true;}
  }
  if(scene.motion==='custom'){
   if(!hasPicture)items.push({id:id(),track:'V2',name:'PENDENTE · Motion exclusivo',kind:'motion-graphic',code:MOTION_CODE,props:{text:'Motion exclusivo pendente',variant:'concept',accent,overlay:false},startFrame:b.start,durationInFrames:duration,width:1920,height:1080});
   continue;
  }
  if(!hasPicture||scene.motion!=='none'){
   const label=scene.label.trim()||(!hasPicture?'Mídia pendente':'');
   if(label)items.push({id:id(),track:'V2',name:'Motion · '+label,kind:'motion-graphic',code:MOTION_CODE,props:{text:label,variant:scene.motion,accent,overlay:hasPicture},startFrame:b.start,durationInFrames:duration,width:1920,height:1080});
  }
 }
 if(plan.sound){const sound=validateSoundPlan(plan.sound.plan,plan.beats,sounds);for(const c of sound.cues){const m=sounds.find(x=>x.id===c.mediaId)!;addFile(m.localSrc!,'audio',m.title??m.query,c.startFrame,c.durationFrames,Math.floor(m.durationSeconds!*FPS),{track:c.role==='music'?'A2':c.role==='ambience'?'A3':'A4',srcInFrame:c.sourceFrame,volume:c.volume,fadeInFrames:c.fadeIn,fadeOutFrames:c.fadeOut});}}
 const state:TimelineState={fps:FPS,width:1920,height:1080,items,assets,selectedId:null,trackOrder:['V2','V1','A1','A2','A3','A4'],tracks:{V2:{kind:'video',name:'Motion graphics'},V1:{kind:'video',name:'Mídias reais'},A1:{kind:'audio',name:'Narração',role:'anchor'},A2:{kind:'audio',name:'Trilha',role:'follower',audioRouting:{duckDepthDb:8}},A3:{kind:'audio',name:'Ambiência',role:'follower',audioRouting:{duckDepthDb:6}},A4:{kind:'audio',name:'SFX',role:'follower',audioRouting:{duckDepthDb:4}}},markers:plan.beats.map(b=>({id:id(),scope:'project',fromFrame:b.start,durationFrames:b.end-b.start,note:b.text+' | '+(plan.scenes.find(s=>s.beatId===b.id)?.reason??'')+(plan.scenes.find(s=>s.beatId===b.id)?.motion==='custom'?' | MOTION PENDENTE: '+plan.scenes.find(s=>s.beatId===b.id)?.motionBrief:''),color:'blue'}))};
 return docFromTimeline(state,'Capítulo');
}
