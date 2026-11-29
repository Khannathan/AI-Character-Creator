// Builds an Anima-style tag prompt from the creator brief and active categories.
// Anima reads Danbooru-style tags (lowercase, spaces not underscores) and
// natural language; quality tags go first.

export const DEFAULT_PREFIX = 'masterpiece, best quality, score_7, safe';
export const DEFAULT_NEGATIVE =
  'worst quality, low quality, score_1, score_2, score_3, artist name, blurry, jpeg artifacts, chromatic aberration';

const PRESENTATION = { Masculine: '1boy', Feminine: '1girl', Androgynous: '1other' };
const FRAMING = { Portrait: 'portrait', 'Half body': 'upper body', 'Full body': 'full body' };

function bucket(value, tags) {
  if (value === undefined || value === null || value === '') return '';
  const v = Math.max(0, Math.min(100, Number(value)));
  return tags[Math.min(tags.length - 1, Math.floor((v / 100) * tags.length))];
}
const BUILD = ['very thin', 'slim', 'slender', '', 'stocky', 'muscular', 'very muscular, large build'];
const HEIGHT = ['very short', 'short', '', '', 'tall', 'very tall', 'giant'];

const clean = (s) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^,|,$/g, '')
    .trim();

/** Splits on commas/newlines, trims, drops blanks and duplicates (case-insensitive). */
export function joinTags(parts) {
  const seen = new Set();
  const out = [];
  for (const part of parts) {
    for (const t of String(part ?? '').split(/[,\n]/)) {
      const tag = clean(t);
      if (!tag) continue;
      const key = tag.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(tag);
    }
  }
  return out.join(', ');
}

export function briefTags(a = {}) {
  return [
    PRESENTATION[a.presentation] || '',
    a.presentation ? 'solo' : '',
    a.species,
    a.archetype,
    a.age,
    bucket(a.build, BUILD),
    bucket(a.height, HEIGHT),
    a.skin,
    a.hair,
    a.eyes,
    a.expression,
    a.outfit,
    a.palette,
    FRAMING[a.framing] || a.framing,
    a.pose,
    a.background,
    a.extra,
  ];
}

/**
 * @param {object} attributes  creator brief
 * @param {string[]} categoryTags  tags from active categories, in order
 * @param {{prefix?: string, negative?: string}} settings
 */
export function buildPrompts(attributes, categoryTags, settings = {}) {
  const prefix = settings.prefix ?? DEFAULT_PREFIX;
  const positive = joinTags([prefix, ...briefTags(attributes), ...categoryTags]);
  const negative = joinTags([settings.negative ?? DEFAULT_NEGATIVE, attributes?.negative]);
  return { positive, negative };
}
