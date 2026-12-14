import assert from 'node:assert/strict';
import {parseBraveImages} from './brave-images.ts';
const result=parseBraveImages({results:[{title:'Test',url:'https://example.org/page',thumbnail:{src:'https://example.org/thumb.jpg'},properties:{url:'https://example.org/full.jpg',width:1000}},{url:'javascript:alert(1)',thumbnail:{src:'https://example.org/thumb.jpg'},properties:{url:'https://example.org/full.jpg'}}]});
assert.equal(result.length,1);assert.equal(result[0]?.sourceUrl,'https://example.org/page');assert.equal(result[0]?.importUrl,'https://example.org/full.jpg');
console.log('Brave image mapping verified');
