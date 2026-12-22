import assert from 'node:assert/strict';
import { colorsOf, cutMeasures, cutPoints, cutTimes, spansShare, youtubeUrl } from './edit-study';

const watch = 'https://www.youtube.com/watch?v=abcdefghijk';
for (const link of ['https://youtu.be/abcdefghijk?t=3', 'youtube.com/watch?v=abcdefghijk&list=PL1', 'https://m.youtube.com/shorts/abcdefghijk']) assert.equal(youtubeUrl(link), watch);
for (const link of ['', 'https://vimeo.com/1', 'https://youtube.com.evil.com/watch?v=abcdefghijk', 'https://www.youtube.com/@canal', '--exec rm']) assert.equal(youtubeUrl(link), null, link);

const scan = (scores: Record<number, number>, usual: number) => cutPoints(Array.from({ length: 48 }, (_, i) => ({ timeMs: i * 83, score: scores[i] ?? usual })));
assert.deepEqual(scan({ 12: 0.1, 30: 0.17 }, 0.004).map((p) => p.timeMs), [12 * 83, 30 * 83], 'soft cuts between dark shots count');
assert.equal(scan({ 12: 0.2 }, 0.12).length, 0, 'a shaky shot is not a cut');
const cuts = cutTimes([{ timeMs: 4000, score: 0.5 }, { timeMs: 4100, score: 0.9 }, { timeMs: 50, score: 1 }, { timeMs: 6000, score: 0.4 }], 10_000);
assert.deepEqual(cuts, [4100, 6000], 'a burst counts once and the edges do not count');
const m = cutMeasures(cuts, 10_000);
assert.equal(m.cuts, 2); assert.equal(m.cutsPerMinute, 12); assert.equal(m.shortestShotMs, 1900); assert.equal(m.longestShotMs, 4100); assert.equal(m.pace.length, 10);
assert.equal(cutMeasures([], 60_000).medianShotMs, 60_000, 'a single-shot video still measures');
assert.equal(spansShare([{ startMs: 0, endMs: 2500 }], 10_000), 0.25);
assert.deepEqual(colorsOf(Uint8Array.from([255, 0, 0, 255, 0, 0, 0, 0, 255])).palette, ['#ff0000', '#0000ff']);
console.log('edit study measures verified');
