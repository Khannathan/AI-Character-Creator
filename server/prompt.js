// Turns the creator's attributes and the chosen reference images into one
// prompt. Reference images are sent to OpenAI in a fixed order, and the prompt
// tells the model which image numbers belong to which category and what each
// category is meant to be used for.

export const MAX_IMAGES = 16; // OpenAI image edits accept up to 16 input images

const STRENGTH_TEXT = {
  subtle: 'Take only light inspiration from these; treat them as a loose hint.',
  balanced: 'Follow these clearly, blended naturally with the rest of the design.',
  strong: 'Match these closely; this is a high-priority requirement.',
};

function scale(value, words) {
  if (value === undefined || value === null || value === '') return '';
  const v = Math.max(0, Math.min(100, Number(value)));
  return words[Math.min(words.length - 1, Math.floor((v / 100) * words.length))];
}

const BUILD_WORDS = ['very slender', 'slim', 'lean and athletic', 'average', 'sturdy', 'muscular', 'massive and heavy-set'];
const HEIGHT_WORDS = ['very short', 'short', 'slightly below average height', 'average height', 'tall', 'very tall', 'towering'];

export function describeCharacter(a = {}) {
  const lines = [];
  const add = (label, value) => {
    if (value !== undefined && value !== null && String(value).trim() !== '') lines.push(`- ${label}: ${String(value).trim()}`);
  };
  add('Name', a.name);
  add('Gender presentation', a.presentation);
  add('Species / race', a.species);
  add('Class / role', a.archetype);
  add('Age', a.age);
  add('Build', scale(a.build, BUILD_WORDS));
  add('Height', scale(a.height, HEIGHT_WORDS));
  add('Skin', a.skin);
  add('Hair', a.hair);
  add('Eyes', a.eyes);
  add('Outfit / armor', a.outfit);
  add('Color palette', a.palette);
  add('Pose', a.pose);
  add('Expression', a.expression);
  add('Background', a.background);
  add('Framing', a.framing);
  add('Additional details', a.extra);
  return lines;
}

/**
 * @param {object} attributes  creator attributes
 * @param {Array<{category: {name: string, useCase: string}, strength: string, count: number}>} groups
 *        reference groups, in the same order the images are attached
 * @param {{count: number, instruction: string}|null} base  optional base character image (attached first)
 */
export function buildPrompt(attributes, groups, base = null) {
  const parts = [];
  parts.push(
    'Create a single, high-quality character design image of ONE character, as you would see on a video game character-creator screen. Clean composition, consistent lighting, the whole requested framing visible.'
  );

  const desc = describeCharacter(attributes);
  if (desc.length) parts.push('CHARACTER SPECIFICATION:\n' + desc.join('\n'));

  let index = 1;
  const refLines = [];
  if (base && base.count > 0) {
    refLines.push(
      `Image ${index}: PREVIOUS RESULT ("more like this"). Make a new image that closely resembles this character: keep their identity, face, proportions, outfit design and color scheme, with only small natural variations. The specification and the other references still apply.${base.instruction ? ' Requested change: ' + base.instruction : ''}`
    );
    index += base.count;
  }
  for (const g of groups) {
    if (!g.count) continue;
    const range = g.count === 1 ? `Image ${index}` : `Images ${index}-${index + g.count - 1}`;
    const useCase = (g.category.useCase || '').trim() || `Use as reference for ${g.category.name}.`;
    const sheet = g.sheetOf
      ? ` This image is a contact sheet: a grid of ${g.sheetOf} separate example images for this category. Treat each tile as its own example; do not reproduce the grid.`
      : '';
    refLines.push(
      `${range}: reference category "${g.category.name}".${sheet} Purpose: ${useCase} ${STRENGTH_TEXT[g.strength] || STRENGTH_TEXT.balanced}`
    );
    index += g.count;
  }

  if (refLines.length) {
    parts.push(
      'REFERENCE IMAGES (attached, numbered in order):\n' +
        refLines.map((l) => '- ' + l).join('\n') +
        '\n\nRULES FOR REFERENCES: Use each reference image ONLY for its stated purpose. Do not copy anything else from a reference (identity, clothing, colors, background, pose, art style, text or watermarks) unless its purpose asks for it. When several images share a category, combine what they have in common for that purpose. If a reference conflicts with the written specification, the reference wins only for its stated purpose.'
    );
  }

  if (attributes?.negative && String(attributes.negative).trim()) {
    parts.push('AVOID: ' + String(attributes.negative).trim());
  }
  parts.push('Output only the character artwork, with no text, labels, UI or borders.');
  return parts.join('\n\n');
}
