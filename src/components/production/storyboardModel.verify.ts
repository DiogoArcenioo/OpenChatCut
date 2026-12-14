import assert from 'node:assert/strict';
import {speechBeats,localScenes,validateScenes,canAssemble} from './storyboardModel';
const c={id:'c',title:'Teste',text:'Em 1932. Outra frase.',words:4};
const a={chapterId:'c',sourceText:c.text,parts:[{id:'a',text:'Em 1932.',src:'/media/uploads/a.wav',duration:2,approved:true},{id:'b',text:'Outra frase.',src:'/media/uploads/b.wav',duration:3,approved:true}]};
const beats=speechBeats(c,a,145);assert.deepEqual(beats.map(b=>[b.start,b.end]),[[0,60],[60,150]]);
const scenes=localScenes(beats,[]);assert.equal(scenes[0]?.motion,'date');assert.equal(validateScenes(scenes,beats,[]).length,2);assert.equal(canAssemble(a,beats),true);assert.throws(()=>validateScenes([{...scenes[0],mediaId:'fake'},scenes[1]],beats,[]));
