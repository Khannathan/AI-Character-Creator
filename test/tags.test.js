import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPrompts, joinTags, DEFAULT_PREFIX } from '../server/tags.js';

test('joinTags trims, splits and de-duplicates', () => {
  assert.equal(joinTags(['a, b', ' B ,c', '', null, 'd\ne']), 'a, b, c, d, e');
});

test('brief becomes Anima tags with quality prefix first and category tags last', () => {
  const { positive, negative } = buildPrompts(
    { name: 'Kael', presentation: 'Masculine', archetype: 'ranger', build: 80, height: 50, framing: 'Full body', negative: 'helmet' },
    ['leather armor, stitching']
  );
  assert.ok(positive.startsWith(DEFAULT_PREFIX));
  assert.match(positive, /1boy, solo, ranger, muscular, full body, leather armor, stitching$/);
  assert.doesNotMatch(positive, /Kael/);
  assert.match(negative, /worst quality.*helmet$/);
});
