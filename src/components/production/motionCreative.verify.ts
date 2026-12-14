import assert from 'node:assert/strict';
import {validateScenes,type SpeechBeat} from './storyboardCore';
import {PRESETS,profileInstructions,validateProfile} from '../profiles/profileModel';
const beats:SpeechBeat[]=[{id:'x',text:'Uma explicação',start:0,end:90,estimated:true}];
const scene={beatId:'x',mediaId:null,motion:'custom',label:'',movement:'static',reason:'Ilustrar a ideia',searchQuery:'',motionBrief:'Criar um diagrama animado com formas e texto.'};
assert.equal(validateScenes([scene],beats,[])[0]?.motionBrief,scene.motionBrief);
assert.throws(()=>validateScenes([{...scene,motionBrief:''}],beats,[]));
assert.equal(validateProfile(PRESETS[0]!),null);assert.match(profileInstructions(PRESETS[0]!),/biblioteca opcional/);
