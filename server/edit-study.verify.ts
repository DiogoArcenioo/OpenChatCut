import assert from 'node:assert/strict';
import { claudeCodeInput } from './claude-code/turn-runner.ts';
import { parseLoudness, parseSilence, sheetTimes } from './edit-study.ts';
import { checksumFor, downloadMessage, releaseAsset } from './video-downloader.ts';
import { agentImages } from '../shared/agent-images.ts';

assert.deepEqual(parseSilence('silence_start: 1.5\nsilence_end: 2.5 | silence_duration: 1\nsilence_start: 9', 10_000), [{ startMs: 1500, endMs: 2500 }, { startMs: 9000, endMs: 10_000 }]);
assert.deepEqual(parseLoudness('Summary:\n  I:  -14.2 LUFS\n  LRA:  6.1 LU'), { lufs: -14.2, range: 6.1 });
assert.equal(parseLoudness('Summary:\n  I:  -70.0 LUFS').lufs, null, 'silence has no loudness');
for (const sheet of sheetTimes([4000, 6000, 7000], 20_000)) { assert.equal(sheet.times.length, 12); assert.ok(sheet.times.every((t) => t >= 0 && t < 20_000)); }
assert.equal(releaseAsset('win32', 'x64'), 'yt-dlp.exe');
const hash = 'a'.repeat(64);
assert.equal(checksumFor(`${hash}  yt-dlp.exe\n${'b'.repeat(64)}  yt-dlp`, 'yt-dlp.exe'), hash);
assert.equal(checksumFor('x  yt-dlp.exe', 'yt-dlp.exe'), null);
assert.match(downloadMessage('ERROR: Unable to download webpage: timed out'), /internet/);
assert.match(downloadMessage('Sign in to confirm you’re not a bot'), /robô/);
assert.match(downloadMessage('Sign in to confirm your age'), /idade/);
assert.equal(claudeCodeInput({ prompt: 'oi' }), 'oi');
assert.equal(JSON.parse(claudeCodeInput({ prompt: 'oi', images: ['AAAA'] })).message.content.length, 2);
assert.equal(agentImages(undefined), undefined); assert.equal(agentImages(['não é base64']), null); assert.deepEqual(agentImages(['AAAA']), ['AAAA']);
console.log('edit study server verified');
