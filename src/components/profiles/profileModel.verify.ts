import assert from 'node:assert/strict';
import {PRESETS,freshProfile,validateProfile,profileSnapshot,profileInstructions} from './profileModel';
const p=freshProfile(PRESETS[0]);assert.notEqual(p.id,PRESETS[0]!.id);assert.equal(validateProfile(p),null);
assert.ok(validateProfile({...p,name:' '}));assert.ok(validateProfile({...p,sceneSeconds:0}));assert.ok(validateProfile({...p,musicVolume:101}));
const snapshot=profileSnapshot(p);p.sources.push('brave');assert.notEqual(snapshot.sources.length,p.sources.length);
assert.ok(profileInstructions(snapshot).includes('Cena média:'));console.log('editing profile model verified');
