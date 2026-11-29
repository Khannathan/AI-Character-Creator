import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { analyzeWorkflow, applyToWorkflow, validateApiWorkflow } from '../server/workflow.js';

const wf = JSON.parse(fs.readFileSync(new URL('./fixtures/anima-ref-adapter-api.json', import.meta.url)));

test('finds prompt, seed, size, slots and img2img support', () => {
  const a = analyzeWorkflow(wf);
  assert.equal(a.positiveId, '4');
  assert.equal(a.negativeId, '5');
  assert.deepEqual(a.seedTargets, [{ nodeId: '9', input: 'seed' }]);
  assert.deepEqual(a.size, { width: 832, height: 1216 });
  assert.equal(a.canImg2Img, true);
  assert.deepEqual(a.outputs, ['11']);
  assert.equal(a.slots.length, 1);
  assert.equal(a.slots[0].nodeId, '7');
  assert.equal(a.slots[0].suggestedStrength.nodeId, '8');
  assert.equal(a.slots[0].suggestedStrength.input, 'ref_guidance');
});

test('rejects the non-API workflow format', () => {
  assert.throws(() => validateApiWorkflow({ nodes: [], links: [] }), /Export \(API\)/);
});

test('applies prompt, seed, size, slot image and strength without touching the original', () => {
  const out = applyToWorkflow(wf, {
    positive: 'p',
    negative: 'n',
    seed: 7,
    size: { width: 1024, height: 1024 },
    slotImages: { 7: 'character-forge/ref.png' },
    numbers: [{ nodeId: '8', input: 'ref_guidance', value: 3 }],
  });
  assert.equal(out['4'].inputs.text, 'p');
  assert.equal(out['5'].inputs.text, 'n');
  assert.equal(out['9'].inputs.seed, 7);
  assert.equal(out['6'].inputs.width, 1024);
  assert.equal(out['7'].inputs.image, 'character-forge/ref.png');
  assert.equal(out['8'].inputs.ref_guidance, 3);
  assert.equal(wf['4'].inputs.text, 'masterpiece, 1girl');
});

test('More Like This rewires the sampler to start from an encoded image', () => {
  const out = applyToWorkflow(wf, { positive: 'p', seed: 1, img2img: { image: 'character-forge/stage.png', denoise: 0.5 } });
  assert.deepEqual(out['9'].inputs.latent_image, ['cf_stage_encode', 0]);
  assert.equal(out['9'].inputs.denoise, 0.5);
  assert.deepEqual(out.cf_stage_encode.inputs.vae, ['3', 0]);
  assert.equal(out.cf_stage_load.inputs.image, 'character-forge/stage.png');
});
