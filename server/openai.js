// Minimal OpenAI Images API client using Node's built-in fetch/FormData.
// Uses /images/edits when there are reference images (they are sent as image
// inputs) and /images/generations when there are none.
import fs from 'node:fs/promises';
import path from 'node:path';

const BASE_URL = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

async function parseResponse(res) {
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  if (!res.ok) {
    const msg = body?.error?.message || text.slice(0, 500) || res.statusText;
    const err = new Error(`OpenAI error (${res.status}): ${msg}`);
    err.status = res.status;
    throw err;
  }
  return body;
}

/**
 * @param {object} opts
 * @param {string} opts.apiKey
 * @param {string} opts.model
 * @param {string} opts.prompt
 * @param {string[]} opts.imagePaths  absolute paths of reference images, in prompt order
 * @param {string} [opts.size]
 * @param {string} [opts.quality]
 * @param {number} [opts.n]
 * @param {string} [opts.inputFidelity]  'high' | 'low' | '' (omit)
 * @param {string} [opts.background]  'auto' | 'transparent' | 'opaque'
 * @returns {Promise<Buffer[]>} PNG buffers
 */
export async function generateImages({ apiKey, model, prompt, imagePaths = [], size, quality, n = 1, inputFidelity, background }) {
  if (!apiKey) throw new Error('No OpenAI API key set. Add one in Settings.');
  const headers = { Authorization: `Bearer ${apiKey}` };
  let res;

  if (imagePaths.length) {
    const form = new FormData();
    form.append('model', model);
    form.append('prompt', prompt);
    form.append('n', String(n));
    if (size) form.append('size', size);
    if (quality) form.append('quality', quality);
    if (background && background !== 'auto') form.append('background', background);
    if (inputFidelity) form.append('input_fidelity', inputFidelity);
    for (const p of imagePaths) {
      const buf = await fs.readFile(p);
      const type = MIME[path.extname(p).toLowerCase()] || 'image/png';
      form.append('image[]', new Blob([buf], { type }), path.basename(p));
    }
    res = await fetch(`${BASE_URL}/images/edits`, { method: 'POST', headers, body: form });
  } else {
    const body = { model, prompt, n };
    if (size) body.size = size;
    if (quality) body.quality = quality;
    if (background && background !== 'auto') body.background = background;
    res = await fetch(`${BASE_URL}/images/generations`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  const json = await parseResponse(res);
  const out = [];
  for (const item of json?.data || []) {
    if (item.b64_json) out.push(Buffer.from(item.b64_json, 'base64'));
    else if (item.url) {
      const r = await fetch(item.url);
      out.push(Buffer.from(await r.arrayBuffer()));
    }
  }
  if (!out.length) throw new Error('OpenAI returned no images.');
  return out;
}

export async function checkKey(apiKey, model) {
  const res = await fetch(`${BASE_URL}/models/${encodeURIComponent(model)}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  return parseResponse(res);
}
