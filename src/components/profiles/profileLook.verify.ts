import assert from 'node:assert/strict';
import { contrast, coverOf, paletteOf, withColor } from './profileLook';
import { PRESETS } from './profileModel';

assert.deepEqual(paletteOf('#ABC, preto, #b91c1c'), ['#aabbcc', '#b91c1c']);
assert.deepEqual(paletteOf('tons frios'), []);
assert.equal(withColor('#111111, #b91c1c', 1, '#00ff00'), '#111111, #00ff00');
assert.equal(withColor('#111111, #b91c1c, #d4d4d4', 1, null), '#111111, #d4d4d4');
assert.equal(withColor('#111111, #b91c1c', 0, null), '#b91c1c');
assert.equal(withColor('tons frios', 0, '#112233'), 'tons frios, #112233');
assert.equal(withColor('', 0, '#112233'), '#112233');
for (const colors of [...PRESETS.map((p) => p.colors), '', '#777777', 'tons frios']) {
  const cover = coverOf(colors);
  assert.ok(contrast(cover.background, cover.text) >= 4, `cover title must stay readable for "${colors}"`);
}
console.log('profile look verified');
