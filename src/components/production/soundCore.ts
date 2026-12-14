import type {SavedMedia} from './productionMediaModel';
import type {SpeechBeat} from './storyboardCore';
export type SoundRole='music'|'ambience'|'sfx';
export interface SoundCue {mediaId:string;role:SoundRole;startFrame:number;durationFrames:number;sourceFrame:number;volume:number;fadeIn:number;fadeOut:number;reason:string}
export interface SoundPlan {cues:SoundCue[];notes:string;silences:{startFrame:number;endFrame:number;reason:string}[]}
export function soundAssets(chapterId:string,media:SavedMedia[]):SavedMedia[]{return media.filter(m=>m.chapterId===chapterId&&m.kind==='audio'&&m.approved&&m.rightsNote.trim()&&typeof m.localSrc==='string'&&/^\/media\/uploads\/[^/]+$/.test(m.localSrc)&&!m.localSrc.includes('..')&&Number.isFinite(m.durationSeconds)&&m.durationSeconds!>0);}
export function soundSignature(beats:SpeechBeat[],assets:SavedMedia[],profile:unknown):string{return JSON.stringify([beats,assets.map(m=>[m.id,m.localSrc,m.durationSeconds,m.rightsNote]),profile??null]);}
export function validateSoundPlan(raw:unknown,beats:SpeechBeat[],assets:SavedMedia[]):SoundPlan{
 if(!raw||typeof raw!=='object')throw Error('Plano sonoro inválido.');
 const p=raw as SoundPlan;const end=beats.at(-1)?.end??0;
 if(!Array.isArray(p.cues)||p.cues.length>300||!Array.isArray(p.silences)||p.silences.length>100||typeof p.notes!=='string'||p.notes.length>3000)throw Error('Plano sonoro inválido.');
 const int=(n:number)=>Number.isSafeInteger(n)&&n>=0;
 const silences=p.silences.map(s=>{if(!s||!int(s.startFrame)||!int(s.endFrame)||s.endFrame<=s.startFrame||s.endFrame>end||typeof s.reason!=='string'||s.reason.length>500)throw Error('Intervalo de silêncio inválido.');return {startFrame:s.startFrame,endFrame:s.endFrame,reason:s.reason};});
 const cues=p.cues.map(c=>{if(!c||typeof c!=='object')throw Error('Cue inválido.');const m=assets.find(x=>x.id===c.mediaId);
 if(!m||!['music','ambience','sfx'].includes(c.role)||![c.startFrame,c.durationFrames,c.sourceFrame,c.fadeIn,c.fadeOut].every(int)||c.durationFrames<1||c.startFrame+c.durationFrames>end||c.sourceFrame+c.durationFrames>Math.floor(m.durationSeconds!*30)||c.fadeIn+c.fadeOut>c.durationFrames||!Number.isFinite(c.volume)||c.volume<0||c.volume>(c.role==='sfx'?.5:.3)||typeof c.reason!=='string'||c.reason.length>500)throw Error('Cue inválido: duração, fonte ou volume fora do limite.');
 if(silences.some(s=>c.startFrame<s.endFrame&&c.startFrame+c.durationFrames>s.startFrame))throw Error('Cue invade silêncio intencional.');
 return {mediaId:c.mediaId,role:c.role,startFrame:c.startFrame,durationFrames:c.durationFrames,sourceFrame:c.sourceFrame,volume:c.volume,fadeIn:c.fadeIn,fadeOut:c.fadeOut,reason:c.reason};});
 for(const role of ['music','ambience','sfx']){const sorted=cues.filter(c=>c.role===role).sort((a,b)=>a.startFrame-b.startFrame);for(let i=1;i<sorted.length;i++)if(sorted[i]!.startFrame<sorted[i-1]!.startFrame+sorted[i-1]!.durationFrames)throw Error('Sobreposição na mesma faixa sonora.');}
 return {cues,notes:p.notes,silences};
}
