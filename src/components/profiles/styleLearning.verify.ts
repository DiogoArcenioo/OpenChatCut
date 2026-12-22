import assert from 'node:assert/strict';
import { colorsOf, cutMeasures, type EditMeasures, type EditStudyResult } from '../../../shared/edit-study';
import { PRESETS, freshProfile, profileDesignStyle, profileInstructions, validateProfile } from './profileModel';
import { explainVideo, learnStyle, measuredExplanation, parseExplanation, referenceOf, type Ask } from './styleLearning';

const measures = (cuts: number[]): EditMeasures => ({ durationMs: 60_000, totalMs: 60_000, width: 1920, height: 1080, ...cutMeasures(cuts, 60_000), fadesToBlack: 1, hasAudio: true, silenceShare: 0.1, loudnessLufs: -14, loudnessRange: 5, ...colorsOf(Uint8Array.from([20, 20, 20, 200, 30, 30])) });
const study = (title: string, cuts: number[]): EditStudyResult => ({ title, measures: measures(cuts), sheets: [{ label: 'Abertura', base64: 'AAAA' }] });
const signal = new AbortController().signal;
const reply = (pacing: string) => `\`\`\`json\n${JSON.stringify({ summary: 's', lessons: [{ topic: 'Ritmo', text: pacing }, { topic: '', text: 'x' }], rules: { pacing, motionFrequency: 'high', mediaPolicy: 'inventado' } })}\n\`\`\``;

let images = 0;
const ask: Ask = async (q) => { images += q.images.length; return reply(q.images.length ? 'rápido' : 'junto'); };
const first = await explainVideo(study('A', [10_000, 20_000]), ask, signal);
assert.equal(images, 1, 'the frames reach the AI');
assert.deepEqual(first.lessons, [{ topic: 'Ritmo', text: 'rápido' }]);
assert.equal(first.rules.mediaPolicy, undefined, 'unknown choices are ignored');
assert.throws(() => parseExplanation('desculpe, não consigo'));

const a = referenceOf(study('A', [10_000, 20_000]), first);
const b = referenceOf(study('B', [2_000, 4_000, 6_000, 50_000]), first);
const one = await learnStyle({ name: 'Estilo', videos: [a], ask, signal });
assert.equal(one.pacing, 'rápido'); assert.equal(one.references?.length, 1); assert.equal(one.musicStyle, '', 'nothing is invented about the music'); assert.equal(validateProfile(one), null);

const manual = { ...freshProfile(PRESETS[1]), instructions: 'Nunca usar emoji.', colors: '#123456' };
const taught = await learnStyle({ target: manual, name: '', videos: [a, b], ask, signal });
assert.equal(taught.id, manual.id); assert.equal(taught.references?.length, 2); assert.equal(taught.pacing, 'junto');
assert.equal(taught.instructions, 'Nunca usar emoji.', 'what the person wrote survives'); assert.equal(taught.colors, '#123456');

const offline = await learnStyle({ target: manual, name: '', videos: [referenceOf(study('C', [30_000]), measuredExplanation(measures([30_000])))], ask: null, signal });
assert.equal(offline.pacing, manual.pacing, 'numbers alone never overwrite a written rule'); assert.ok(offline.lessons!.length > 2);

const carried = profileDesignStyle(taught);
assert.match(carried.styleGuide!, /Como edita — Ritmo: junto/); assert.match(profileInstructions(taught), /Medido em 2 vídeo/); assert.equal(carried.colors[0]!.role, 'background');
console.log('style learning verified');
