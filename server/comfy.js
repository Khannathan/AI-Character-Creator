// Minimal ComfyUI HTTP client: upload images, queue a workflow, wait for it,
// download the results. Uses Node's built-in fetch.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const CLIENT_ID = 'character-forge-' + crypto.randomBytes(4).toString('hex');
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

const base = (url) => String(url || 'http://127.0.0.1:8188').replace(/\/+$/, '');

async function call(url, opts = {}, what = 'ComfyUI') {
  let res;
  try {
    res = await fetch(url, opts);
  } catch (e) {
    throw new Error(`Could not reach ComfyUI at ${new URL(url).origin}. Is it running? (${e.cause?.code || e.message})`);
  }
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (!res.ok) {
    throw new Error(`${what} error (${res.status}): ${describeError(body) || text.slice(0, 400)}`);
  }
  return body;
}

// ComfyUI returns {error:{message}, node_errors:{id:{class_type, errors:[{message, details}]}}}
function describeError(body) {
  if (!body) return '';
  const parts = [];
  if (body.error?.message) parts.push(body.error.message);
  for (const [id, ne] of Object.entries(body.node_errors || {})) {
    for (const err of ne.errors || []) parts.push(`${ne.class_type} #${id}: ${err.message}${err.details ? ` (${err.details})` : ''}`);
  }
  return parts.join(' · ');
}

export async function systemStats(url) {
  return call(`${base(url)}/system_stats`);
}

/** Uploads a local image into ComfyUI's input folder. Returns the name LoadImage expects. */
export async function uploadImage(url, filePath, name) {
  const buf = await fs.readFile(filePath);
  const type = MIME[path.extname(filePath).toLowerCase()] || 'image/png';
  const form = new FormData();
  form.append('image', new Blob([buf], { type }), name || path.basename(filePath));
  form.append('subfolder', 'character-forge');
  form.append('type', 'input');
  form.append('overwrite', 'true');
  const r = await call(`${base(url)}/upload/image`, { method: 'POST', body: form }, 'Image upload');
  return r.subfolder ? `${r.subfolder}/${r.name}` : r.name;
}

export async function queuePrompt(url, workflow) {
  const r = await call(
    `${base(url)}/prompt`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: workflow, client_id: CLIENT_ID }) },
    'ComfyUI rejected the workflow'
  );
  if (!r?.prompt_id) throw new Error('ComfyUI did not return a prompt id.');
  return r.prompt_id;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Polls /history until the prompt finishes. Returns [{filename, subfolder, type}]. */
export async function waitForImages(url, promptId, { timeoutMs = 15 * 60 * 1000, intervalMs = 1000 } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const h = await call(`${base(url)}/history/${encodeURIComponent(promptId)}`);
    const entry = h?.[promptId];
    if (entry) {
      const status = entry.status || {};
      if (status.status_str === 'error') {
        const msg = (status.messages || []).find(([type]) => type === 'execution_error')?.[1];
        throw new Error(`ComfyUI failed: ${msg?.exception_message || 'execution error'}${msg?.node_type ? ` in ${msg.node_type}` : ''}`);
      }
      if (status.completed !== false) {
        const images = [];
        for (const out of Object.values(entry.outputs || {})) for (const im of out.images || []) images.push(im);
        if (!images.length) throw new Error('The workflow finished but produced no images. Does it end in a Save Image node?');
        return images;
      }
    }
    await sleep(intervalMs);
  }
  throw new Error('Timed out waiting for ComfyUI.');
}

export async function downloadImage(url, im) {
  const q = new URLSearchParams({ filename: im.filename, subfolder: im.subfolder || '', type: im.type || 'output' });
  let res;
  try {
    res = await fetch(`${base(url)}/view?${q}`);
  } catch (e) {
    throw new Error(`Could not download the result from ComfyUI (${e.message})`);
  }
  if (!res.ok) throw new Error(`Could not download the result from ComfyUI (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}
