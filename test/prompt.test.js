import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPrompt, describeCharacter } from '../server/prompt.js';

const face = { name: 'Face Shape', useCase: 'Use only for jawline.' };
const lips = { name: 'Lip Shape', useCase: '' };

test('numbers reference images in attachment order', () => {
  const p = buildPrompt({ name: 'Kael' }, [
    { category: face, strength: 'balanced', count: 3 },
    { category: lips, strength: 'strong', count: 1 },
  ]);
  assert.match(p, /Images 1-3: reference category "Face Shape"\. Purpose: Use only for jawline\./);
  assert.match(p, /Image 4: reference category "Lip Shape"\. Purpose: Use as reference for Lip Shape\. Match these closely/);
});

test('more-like-this image is image 1 and shifts the rest', () => {
  const p = buildPrompt({}, [{ category: face, strength: 'subtle', count: 2 }], { count: 1, instruction: 'Add a scar.' });
  assert.match(p, /Image 1: PREVIOUS RESULT.*Requested change: Add a scar\./);
  assert.match(p, /Images 2-3: reference category "Face Shape"/);
});

test('no reference section without references', () => {
  assert.doesNotMatch(buildPrompt({ name: 'X' }, []), /REFERENCE IMAGES/);
});

test('sliders map to words and blanks are skipped', () => {
  const lines = describeCharacter({ build: 100, height: 0, hair: '  ', name: 'A' });
  assert.deepEqual(lines, ['- Name: A', '- Build: massive and heavy-set', '- Height: very short']);
});

test('a combined category is one image described as a contact sheet', () => {
  const p = buildPrompt({}, [
    { category: face, strength: 'balanced', count: 1, sheetOf: 4 },
    { category: lips, strength: 'balanced', count: 2 },
  ]);
  assert.match(p, /Image 1: reference category "Face Shape"\. This image is a contact sheet: a grid of 4 separate example images/);
  assert.match(p, /Images 2-3: reference category "Lip Shape"/);
});
