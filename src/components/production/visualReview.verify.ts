import assert from 'node:assert/strict';
import {validateVisualReview} from './visualReview';
const v={description:'Paisagem de floresta',relevance:4,quality:3,verdict:'use',issues:['Baixa nitidez']};
assert.deepEqual(validateVisualReview(v),v);
assert.throws(()=>validateVisualReview({...v,relevance:6}));
assert.throws(()=>validateVisualReview({...v,verdict:'approved'}));
assert.throws(()=>validateVisualReview({...v,description:''}));
