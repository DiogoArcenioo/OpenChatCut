import assert from 'node:assert/strict';
import {splitText,correctedText,makeChapter,isApproved} from './narrationModel';
assert.deepEqual(splitText('Olá. Tudo bem?'),['Olá.','Tudo bem?']);
assert.equal(correctedText('ABC teste','ABC => a bê cê'),'a bê cê teste');
const c=makeChapter({id:'c',title:'Capítulo',text:'Olá. Tudo bem?',words:3});
assert.equal(c.parts.length,2);assert.equal(isApproved(c),false);
assert.equal(isApproved({...c,manual:{src:'/media/uploads/a.wav',duration:3,approved:true}}),true);
