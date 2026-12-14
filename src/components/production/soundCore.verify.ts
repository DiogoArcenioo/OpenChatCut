import assert from 'node:assert/strict';import {validateSoundPlan} from './soundCore';
const beats=[{id:'a',text:'fala',start:0,end:300,estimated:false}];
const assets=[{id:'m',chapterId:'c',platform:'local',kind:'audio' as const,query:'music',previewUrl:'',importUrl:'',localSrc:'/media/uploads/a.mp3',approved:true,rightsNote:'licença',durationSeconds:20}];
const cue={mediaId:'m',role:'music',startFrame:0,durationFrames:150,sourceFrame:30,volume:.12,fadeIn:15,fadeOut:15,reason:'contexto'};
const plan={notes:'',cues:[cue],silences:[{startFrame:150,endFrame:300,reason:'pausa'}]};assert.equal(validateSoundPlan(plan,beats,assets).cues.length,1);assert.throws(()=>validateSoundPlan({...plan,cues:[{...cue,volume:1}]},beats,assets));assert.throws(()=>validateSoundPlan({...plan,cues:[{...cue,durationFrames:200}]},beats,assets));
