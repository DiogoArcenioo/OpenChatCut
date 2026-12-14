import {createHash} from 'node:crypto';
import {getStoredEntry,withSerializedProjectStore,type LockedProjectStore} from '../plugins/project-store.ts';
import type {ProjectDoc} from '../../src/editor/types.ts';
import type {ChapterPlan} from '../../src/components/production/storyboardCore.ts';
import {technicalReview,validateAgentReview,reviewFingerprint,type ReviewRecord} from '../../src/components/production/reviewCore.ts';
type Reader=Pick<LockedProjectStore,'readEntry'>;
async function read<T>(s:Reader,k:string):Promise<T|undefined>{const e=await s.readEntry(k);return e.found?e.value as T:undefined;}
const reader:Reader={readEntry:getStoredEntry};
const hash=(d:ProjectDoc)=>createHash('sha256').update(reviewFingerprint(d)).digest('hex');
async function context(s:Reader,scriptId:string,chapterId:string){
 const script=await read<{deleted?:boolean}>(s,'writing-project:'+scriptId);if(!script||script.deleted)throw Error('Roteiro indisponível.');
 const plan=(await read<Record<string,ChapterPlan>>(s,'writing-storyboards:'+scriptId))?.[chapterId];if(!plan?.projectId)throw Error('Monte o capítulo primeiro.');
 const doc=await read<ProjectDoc>(s,'project:'+plan.projectId);if(!doc||!Array.isArray(doc.timelines))throw Error('Projeto de vídeo indisponível.');
 const t=doc.timelines.find(x=>x.id===doc.activeTimelineId)??doc.timelines[0];if(!t)throw Error('Timeline indisponível.');
 const end=Math.max(1,...t.items.map(i=>i.startFrame+i.durationInFrames));
 const revision=hash(doc);const technical=technicalReview(doc,plan);
 return {projectId:plan.projectId,revision,technical,end,fps:t.fps,doc};
}
export async function chapterReviewContext(scriptId:string,chapterId:string){const {doc,...c}=await context(reader,scriptId,chapterId);void doc;const history=await read<ReviewRecord[]>(reader,'writing-chapter-reviews:'+scriptId+':'+chapterId)??[];return {...c,history:history.slice(-3),next:'Open the linked editor; inspect timeline frames, fix issues via native edit session, commit, then read this context again and submit review.'};}
export async function submitChapterReview(scriptId:string,chapterId:string,revision:unknown,raw:unknown){
 return withSerializedProjectStore(async s=>{const c=await context(s,scriptId,chapterId);if(revision!==c.revision)throw Error('Edição alterada. Leia novamente.');
 const agent=validateAgentReview(raw,c.end);const key='writing-chapter-reviews:'+scriptId+':'+chapterId;const history=await read<ReviewRecord[]>(s,key)??[];
 const review:ReviewRecord={projectId:c.projectId,revision:c.revision,round:(history.at(-1)?.round??0)+1,technical:c.technical,agent,createdAt:Date.now()};
 await s.writeEntry(key,[...history.slice(-19),review]);return {ok:true,review,approvedByUser:false};});
}
