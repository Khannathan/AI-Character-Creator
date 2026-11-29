// Understands a ComfyUI workflow exported with "Export (API)" and patches it
// for each generation: prompt text, seed, size, reference images, strengths
// and (for More Like This) an image-to-image start.
//
// API format: { "<nodeId>": { class_type, inputs: { name: value | [srcId, outIndex] }, _meta: { title } } }

const isLink = (v) => Array.isArray(v) && v.length === 2 && (typeof v[0] === 'string' || typeof v[0] === 'number');
const title = (node, id) => node?._meta?.title || `${node?.class_type} #${id}`;

export const STRENGTH_INPUT_NAMES = ['weight', 'strength', 'ref_guidance', 'strength_model', 'denoise', 'scale'];

export function validateApiWorkflow(wf) {
  if (!wf || typeof wf !== 'object' || Array.isArray(wf)) throw new Error('That file is not a ComfyUI workflow.');
  if (Array.isArray(wf.nodes) && Array.isArray(wf.links)) {
    throw new Error('This is the regular workflow format. In ComfyUI use Workflow → Export (API) and load that file instead.');
  }
  const nodes = Object.entries(wf).filter(([, n]) => n && typeof n === 'object' && typeof n.class_type === 'string');
  if (!nodes.length) throw new Error('No nodes found. Export the workflow with Workflow → Export (API).');
}

// Follows links upstream from a node until a node with a string `text` input is found.
function findTextNode(wf, startId, seen = new Set()) {
  const queue = [String(startId)];
  while (queue.length) {
    const id = queue.shift();
    if (seen.has(id)) continue;
    seen.add(id);
    const node = wf[id];
    if (!node) continue;
    if (typeof node.inputs?.text === 'string') return id;
    // Prefer conditioning-like inputs, then anything else.
    const entries = Object.entries(node.inputs || {}).filter(([, v]) => isLink(v));
    entries.sort(([a], [b]) => Number(!/cond|positive|negative/i.test(a)) - Number(!/cond|positive|negative/i.test(b)));
    for (const [, v] of entries) queue.push(String(v[0]));
  }
  return null;
}

// Every node that consumes an output of `id`, transitively (downstream).
function downstream(wf, id) {
  const out = [];
  const seen = new Set([String(id)]);
  const queue = [String(id)];
  while (queue.length) {
    const cur = queue.shift();
    for (const [nid, node] of Object.entries(wf)) {
      if (seen.has(nid)) continue;
      if (Object.values(node.inputs || {}).some((v) => isLink(v) && String(v[0]) === cur)) {
        seen.add(nid);
        out.push(nid);
        queue.push(nid);
      }
    }
  }
  return out;
}

/** Summarises what the app can control in a workflow. */
export function analyzeWorkflow(wf) {
  validateApiWorkflow(wf);
  const entries = Object.entries(wf);
  const warnings = [];

  // Nodes that take positive/negative conditioning: KSampler, CFGGuider, custom guiders…
  const condNodes = entries.filter(([, n]) => isLink(n.inputs?.positive));
  let positiveId = null;
  let negativeId = null;
  for (const [, n] of condNodes) {
    positiveId ??= findTextNode(wf, n.inputs.positive[0]);
    if (isLink(n.inputs.negative)) negativeId ??= findTextNode(wf, n.inputs.negative[0]);
  }
  if (!positiveId) {
    const texts = entries.filter(([, n]) => typeof n.inputs?.text === 'string');
    positiveId = texts.find(([id, n]) => /pos/i.test(title(n, id)))?.[0] || texts[0]?.[0] || null;
    negativeId = texts.find(([id, n]) => /neg/i.test(title(n, id)))?.[0] || null;
  }
  if (negativeId === positiveId) negativeId = null;
  if (!positiveId) warnings.push('No prompt text node found (for example CLIP Text Encode). The prompt cannot be set.');

  const seedTargets = entries
    .filter(([, n]) => typeof n.inputs?.seed === 'number' || typeof n.inputs?.noise_seed === 'number')
    .map(([id, n]) => ({ nodeId: id, input: typeof n.inputs.seed === 'number' ? 'seed' : 'noise_seed' }));
  if (!seedTargets.length) warnings.push('No seed found. Every Generate may give the same picture.');

  const sizeNodes = entries
    .filter(([, n]) => typeof n.inputs?.width === 'number' && typeof n.inputs?.height === 'number' && !isLink(n.inputs?.width))
    .filter(([, n]) => /latent/i.test(n.class_type) || 'batch_size' in (n.inputs || {}))
    .map(([id]) => id);
  const size = sizeNodes[0] ? { width: wf[sizeNodes[0]].inputs.width, height: wf[sizeNodes[0]].inputs.height } : null;

  const latentTargets = entries.filter(([, n]) => isLink(n.inputs?.latent_image)).map(([id]) => id);
  const denoiseTargets = entries.filter(([, n]) => typeof n.inputs?.denoise === 'number').map(([id]) => id);
  const vaeDecode = entries.find(([, n]) => /VAEDecode/.test(n.class_type) && isLink(n.inputs?.vae));
  const vaeLink = vaeDecode ? vaeDecode[1].inputs.vae : null;
  const canImg2Img = latentTargets.length > 0 && denoiseTargets.length > 0 && Boolean(vaeLink);
  if (!canImg2Img) {
    warnings.push('More Like This needs a sampler with latent_image and denoise inputs (e.g. KSampler) and a VAE Decode node.');
  }

  const outputs = entries.filter(([, n]) => /SaveImage|PreviewImage/.test(n.class_type)).map(([id]) => id);
  if (!outputs.length) warnings.push('No Save Image or Preview Image node found, so results cannot be collected.');

  // Every numeric input, for picking which one a slot's strength controls.
  const numericInputs = [];
  for (const [id, n] of entries) {
    for (const [name, v] of Object.entries(n.inputs || {})) {
      if (typeof v === 'number') numericInputs.push({ nodeId: id, input: name, value: v, label: `${title(n, id)} → ${name}` });
    }
  }

  const slots = entries
    .filter(([, n]) => n.class_type === 'LoadImage')
    .map(([id, n]) => {
      // Suggest the nearest downstream node input that looks like a strength.
      let suggested = null;
      for (const did of downstream(wf, id)) {
        const name = STRENGTH_INPUT_NAMES.find((k) => typeof wf[did].inputs?.[k] === 'number' && k !== 'denoise');
        if (name) {
          suggested = { nodeId: did, input: name, value: wf[did].inputs[name], label: `${title(wf[did], did)} → ${name}` };
          break;
        }
      }
      return { nodeId: id, title: title(n, id), suggestedStrength: suggested };
    });

  return {
    positiveId,
    negativeId,
    positiveText: positiveId ? wf[positiveId].inputs.text : '',
    negativeText: negativeId ? wf[negativeId].inputs.text : '',
    seedTargets,
    sizeNodes,
    size,
    latentTargets,
    denoiseTargets,
    vaeLink,
    canImg2Img,
    outputs,
    slots,
    numericInputs,
    nodeCount: entries.length,
    warnings,
  };
}

/**
 * Returns a patched copy of the workflow.
 * @param {object} wf  API workflow
 * @param {object} p
 * @param {string} p.positive
 * @param {string} p.negative
 * @param {number} p.seed
 * @param {{width:number,height:number}|null} p.size
 * @param {Record<string,string>} p.slotImages   LoadImage nodeId → uploaded image name
 * @param {Array<{nodeId:string,input:string,value:number}>} p.numbers  numeric overrides
 * @param {{image:string, denoise:number}|null} p.img2img
 */
export function applyToWorkflow(wf, p) {
  const out = structuredClone(wf);
  const a = analyzeWorkflow(out);
  if (a.positiveId) out[a.positiveId].inputs.text = p.positive;
  if (a.negativeId && typeof p.negative === 'string') out[a.negativeId].inputs.text = p.negative;
  for (const t of a.seedTargets) out[t.nodeId].inputs[t.input] = p.seed;
  if (p.size) {
    for (const id of a.sizeNodes) {
      out[id].inputs.width = p.size.width;
      out[id].inputs.height = p.size.height;
    }
  }
  for (const [nodeId, image] of Object.entries(p.slotImages || {})) {
    if (out[nodeId]) out[nodeId].inputs.image = image;
  }
  for (const n of p.numbers || []) {
    if (out[n.nodeId] && typeof out[n.nodeId].inputs?.[n.input] === 'number') out[n.nodeId].inputs[n.input] = n.value;
  }
  if (p.img2img) {
    if (!a.canImg2Img) throw new Error('This workflow cannot do More Like This: ' + a.warnings.find((w) => w.startsWith('More Like This')));
    out.cf_stage_load = { class_type: 'LoadImage', inputs: { image: p.img2img.image }, _meta: { title: 'Character Forge: stage image' } };
    out.cf_stage_encode = {
      class_type: 'VAEEncode',
      inputs: { pixels: ['cf_stage_load', 0], vae: a.vaeLink },
      _meta: { title: 'Character Forge: encode stage image' },
    };
    for (const id of a.latentTargets) out[id].inputs.latent_image = ['cf_stage_encode', 0];
    for (const id of a.denoiseTargets) out[id].inputs.denoise = p.img2img.denoise;
  }
  return out;
}
