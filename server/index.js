import express from 'express';
import multer from 'multer';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as store from './store.js';
import { makeContactSheet } from './sheet.js';
import { buildPrompts, joinTags, DEFAULT_PREFIX, DEFAULT_NEGATIVE } from './tags.js';
import { analyzeWorkflow, applyToWorkflow, validateApiWorkflow } from './workflow.js';
import * as comfy from './comfy.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 5174);
const HOST = process.env.HOST || '127.0.0.1';

await store.init();
const db = store.getDb();

const SEED_CATEGORIES = [
  {
    name: 'Character Reference',
    useCase: 'Who the character is: face, hair, outfit. Assign this to the reference slot your adapter node reads from.',
    tags: '',
    color: '#4fa3c7',
    defaultStrength: 'balanced',
  },
  {
    name: 'Art Style',
    useCase: 'Overall look. Tags work on their own; images only matter if you give this category a slot.',
    tags: 'anime coloring, cel shading',
    color: '#c9a227',
    defaultStrength: 'subtle',
  },
  {
    name: 'Leather Armor',
    useCase: 'Example of a detail category driven by tags.',
    tags: 'leather armor, brown leather, stitching, buckles',
    color: '#d9813b',
    defaultStrength: 'balanced',
  },
];
if (!db.categories.length && !db.characters.length) {
  for (const c of SEED_CATEGORIES) {
    db.categories.push({ id: store.newId(), ...c, images: [], createdAt: Date.now() });
  }
  await store.save();
}

// Reference images live in a shared pool (data/refs/library). A category's
// `images` list links to pool images, so one upload can belong to several
// categories. Older data stored files per category; migrate those paths.
let migrated = false;
for (const c of db.categories) {
  for (const im of c.images) {
    if (!im.file.includes('/')) {
      im.file = `${c.id}/${im.file}`;
      migrated = true;
    }
  }
}
for (const c of db.categories) {
  if (typeof c.tags !== 'string') {
    c.tags = '';
    migrated = true;
  }
  if (typeof c.slot !== 'string') {
    c.slot = '';
    migrated = true;
  }
}
if (migrated) await store.save();

const LIB = 'library';
await fs.mkdir(path.join(store.REFS_DIR, LIB), { recursive: true });
const refPath = (im) => path.join(store.REFS_DIR, im.file);

// Delete image files that no category links to any more.
async function collectGarbage(files) {
  const used = new Set(db.categories.flatMap((c) => c.images.map((i) => i.file)));
  for (const f of files) if (!used.has(f)) await fs.rm(path.join(store.REFS_DIR, f), { force: true });
}

function findImage(imageId) {
  for (const c of db.categories) {
    const im = c.images.find((i) => i.id === imageId);
    if (im) return im;
  }
  return null;
}

function parseJson(v, fallback) {
  try {
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}

const app = express();
app.use(express.json({ limit: '20mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 50 },
  fileFilter: (_req, file, cb) => cb(null, /^image\/(png|jpeg|webp)$/.test(file.mimetype)),
});

const EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' };
const STRENGTHS = ['subtle', 'balanced', 'strong'];

const findCategory = (id) => db.categories.find((c) => c.id === id);
const clean = (s, max = 2000) => String(s ?? '').slice(0, max);

const STRENGTH_DEFAULTS = { subtle: 0.4, balanced: 0.7, strong: 1.0 };

function publicSettings(s) {
  let analysis = null;
  let workflowError = '';
  if (s.workflow) {
    try {
      analysis = analyzeWorkflow(s.workflow);
    } catch (e) {
      workflowError = e.message;
    }
  }
  return {
    comfyUrl: s.comfyUrl,
    workflowName: s.workflowName,
    hasWorkflow: Boolean(s.workflow),
    workflowError,
    analysis,
    slots: s.slots || {},
    prefix: s.prefix ?? DEFAULT_PREFIX,
    negative: s.negative ?? DEFAULT_NEGATIVE,
    moreLikeDenoise: s.moreLikeDenoise ?? 0.55,
  };
}

// ---------- settings ----------
app.get('/api/settings', async (_req, res) => res.json(publicSettings(await store.getSettings())));

app.put('/api/settings', async (req, res) => {
  const b = req.body || {};
  const patch = {};
  if (typeof b.comfyUrl === 'string') patch.comfyUrl = b.comfyUrl.trim().replace(/\/+$/, '');
  if (typeof b.prefix === 'string') patch.prefix = clean(b.prefix);
  if (typeof b.negative === 'string') patch.negative = clean(b.negative);
  if (typeof b.moreLikeDenoise === 'number') patch.moreLikeDenoise = Math.max(0.05, Math.min(1, b.moreLikeDenoise));
  if (b.workflow !== undefined) {
    if (b.workflow === null) {
      patch.workflow = null;
      patch.workflowName = '';
      patch.slots = {};
    } else {
      try {
        validateApiWorkflow(b.workflow);
        const a = analyzeWorkflow(b.workflow);
        patch.workflow = b.workflow;
        patch.workflowName = clean(b.workflowName || 'workflow.json', 200);
        // Fresh slot settings, pre-filled with the suggested strength inputs.
        patch.slots = {};
        for (const sl of a.slots) {
          patch.slots[sl.nodeId] = {
            label: sl.title,
            strength: sl.suggestedStrength ? { nodeId: sl.suggestedStrength.nodeId, input: sl.suggestedStrength.input, ...STRENGTH_DEFAULTS } : null,
          };
        }
      } catch (e) {
        return res.status(400).json({ error: e.message });
      }
    }
  }
  if (b.slots && typeof b.slots === 'object' && b.workflow === undefined) {
    const current = (await store.getSettings()).slots || {};
    const next = {};
    for (const [id, v] of Object.entries(b.slots)) {
      if (!current[id] || !v || typeof v !== 'object') continue;
      const st = v.strength;
      next[id] = {
        label: clean(v.label || current[id].label, 80),
        strength:
          st && typeof st.nodeId === 'string' && typeof st.input === 'string'
            ? {
                nodeId: st.nodeId,
                input: st.input,
                subtle: Number(st.subtle) || 0,
                balanced: Number(st.balanced) || 0,
                strong: Number(st.strong) || 0,
              }
            : null,
      };
    }
    patch.slots = { ...current, ...next };
  }
  res.json(publicSettings(await store.saveSettings(patch)));
});

app.post('/api/settings/test', async (_req, res) => {
  const s = await store.getSettings();
  try {
    const stats = await comfy.systemStats(s.comfyUrl);
    const dev = stats?.devices?.[0];
    const ver = stats?.system?.comfyui_version ? ` ${stats.system.comfyui_version}` : '';
    res.json({ ok: true, message: `Connected to ComfyUI${ver}${dev ? ` on ${dev.name}` : ''}.` });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------- categories ----------
app.get('/api/categories', (_req, res) => res.json(db.categories));

app.post('/api/categories', async (req, res) => {
  const name = clean(req.body.name, 80).trim();
  if (!name) return res.status(400).json({ error: 'Category needs a name.' });
  const cat = {
    id: store.newId(),
    name,
    useCase: clean(req.body.useCase).trim(),
    tags: clean(req.body.tags).trim(),
    slot: typeof req.body.slot === 'string' ? req.body.slot : '',
    color: /^#[0-9a-f]{6}$/i.test(req.body.color) ? req.body.color : '#8a7fd1',
    defaultStrength: STRENGTHS.includes(req.body.defaultStrength) ? req.body.defaultStrength : 'balanced',
    images: [],
    createdAt: Date.now(),
  };
  db.categories.push(cat);
  await store.save();
  res.status(201).json(cat);
});

app.put('/api/categories/:id', async (req, res) => {
  const cat = findCategory(req.params.id);
  if (!cat) return res.status(404).json({ error: 'Category not found.' });
  if (typeof req.body.name === 'string' && req.body.name.trim()) cat.name = clean(req.body.name, 80).trim();
  if (typeof req.body.useCase === 'string') cat.useCase = clean(req.body.useCase).trim();
  if (typeof req.body.tags === 'string') cat.tags = clean(req.body.tags).trim();
  if (typeof req.body.slot === 'string') cat.slot = clean(req.body.slot, 40);
  if (/^#[0-9a-f]{6}$/i.test(req.body.color)) cat.color = req.body.color;
  if (STRENGTHS.includes(req.body.defaultStrength)) cat.defaultStrength = req.body.defaultStrength;
  await store.save();
  res.json(cat);
});

app.delete('/api/categories/:id', async (req, res) => {
  const i = db.categories.findIndex((c) => c.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: 'Category not found.' });
  const [cat] = db.categories.splice(i, 1);
  await collectGarbage(cat.images.map((im) => im.file));
  await store.save();
  res.json({ ok: true });
});

// Upload images into one or more categories at once.
// multipart: images[], categoryIds (JSON array), source (JSON, for crops)
app.post('/api/images', upload.array('images', 50), async (req, res) => {
  const ids = parseJson(req.body?.categoryIds, []);
  const cats = (Array.isArray(ids) ? ids : []).map(findCategory).filter(Boolean);
  if (!cats.length) return res.status(400).json({ error: 'Choose at least one category.' });
  if (!req.files?.length) return res.status(400).json({ error: 'Upload PNG, JPEG or WebP images.' });
  const s = parseJson(req.body?.source, null);
  const source =
    s && typeof s.imageId === 'string' ? { imageId: s.imageId, crop: s.crop && typeof s.crop === 'object' ? s.crop : null } : null;
  const added = [];
  for (const f of req.files) {
    const id = store.newId();
    const file = `${LIB}/${id}${EXT[f.mimetype]}`;
    await fs.writeFile(path.join(store.REFS_DIR, file), f.buffer);
    const img = { id, file, originalName: clean(f.originalname, 200), addedAt: Date.now() };
    if (source) {
      img.source = source;
      if (findImage(source.imageId)?.bigGoon) img.bigGoon = true; // crops inherit the flag
    }
    for (const c of cats) c.images.push({ ...img });
    added.push(img);
  }
  await store.save();
  res.json({ categories: db.categories, added });
});

// Set exactly which categories an existing image belongs to.
app.put('/api/images/:imageId/categories', async (req, res) => {
  const img = findImage(req.params.imageId);
  if (!img) return res.status(404).json({ error: 'Image not found.' });
  const want = new Set(Array.isArray(req.body.categoryIds) ? req.body.categoryIds : []);
  for (const c of db.categories) {
    const has = c.images.some((i) => i.id === img.id);
    if (want.has(c.id) && !has) c.images.push({ ...img });
    if (!want.has(c.id) && has) c.images = c.images.filter((i) => i.id !== img.id);
  }
  await collectGarbage([img.file]);
  await store.save();
  res.json({ categories: db.categories });
});

// Image flags (currently: bigGoon, hidden while Goon Mode is off).
app.put('/api/images/:imageId', async (req, res) => {
  const img = findImage(req.params.imageId);
  if (!img) return res.status(404).json({ error: 'Image not found.' });
  if (typeof req.body.bigGoon === 'boolean') {
    for (const c of db.categories) for (const im of c.images) if (im.id === img.id) im.bigGoon = req.body.bigGoon;
  }
  await store.save();
  res.json({ categories: db.categories });
});

// Remove an image from one category (the file is kept while others use it).
app.delete('/api/categories/:id/images/:imageId', async (req, res) => {
  const cat = findCategory(req.params.id);
  if (!cat) return res.status(404).json({ error: 'Category not found.' });
  const img = cat.images.find((im) => im.id === req.params.imageId);
  if (!img) return res.status(404).json({ error: 'Image not found.' });
  cat.images = cat.images.filter((im) => im.id !== img.id);
  await collectGarbage([img.file]);
  await store.save();
  res.json({ categories: db.categories });
});

// ---------- characters ----------
app.get('/api/characters', (_req, res) => res.json([...db.characters].sort((a, b) => b.createdAt - a.createdAt)));

app.patch('/api/characters/:id', async (req, res) => {
  const ch = db.characters.find((c) => c.id === req.params.id);
  if (!ch) return res.status(404).json({ error: 'Character not found.' });
  if (typeof req.body.favorite === 'boolean') ch.favorite = req.body.favorite;
  await store.save();
  res.json(ch);
});

app.delete('/api/characters/:id', async (req, res) => {
  const i = db.characters.findIndex((c) => c.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: 'Character not found.' });
  const [ch] = db.characters.splice(i, 1);
  await fs.rm(path.join(store.CHARS_DIR, ch.file), { force: true });
  await store.save();
  res.json({ ok: true });
});

// Works out prompts and which images go into which LoadImage slot.
// Several images for one slot (from one or more categories) are tiled into
// a single sheet, since a LoadImage node takes one image.
async function planGeneration(body, settings, dryRun) {
  if (!settings.workflow) throw Object.assign(new Error('Load a ComfyUI workflow in Settings first.'), { status: 400 });
  const analysis = analyzeWorkflow(settings.workflow);
  const slotIds = new Set(analysis.slots.map((s) => s.nodeId));
  const attributes = body.attributes && typeof body.attributes === 'object' ? body.attributes : {};
  const categoryTags = [];
  const bySlot = {}; // nodeId -> { files: [], strength }
  const usedRefs = [];
  const rank = { subtle: 0, balanced: 1, strong: 2 };
  const goonMode = body.goonMode === true;
  let usedGoon = false;

  for (const r of Array.isArray(body.references) ? body.references : []) {
    const cat = findCategory(r.categoryId);
    if (!cat) continue;
    const ids = new Set(Array.isArray(r.imageIds) ? r.imageIds : []);
    const imgs = cat.images.filter((im) => ids.has(im.id) && (goonMode || !im.bigGoon));
    const strength = STRENGTHS.includes(r.strength) ? r.strength : cat.defaultStrength;
    if (imgs.some((im) => im.bigGoon)) usedGoon = true;
    if (cat.tags) categoryTags.push(cat.tags);
    const slot = cat.slot && slotIds.has(cat.slot) ? cat.slot : '';
    if (slot && imgs.length) {
      const b = (bySlot[slot] ||= { files: [], strength });
      for (const im of imgs) if (!b.files.includes(refPath(im))) b.files.push(refPath(im));
      if (rank[strength] > rank[b.strength]) b.strength = strength;
    }
    usedRefs.push({ categoryId: cat.id, categoryName: cat.name, strength, slot, imageIds: imgs.map((i) => i.id) });
  }

  const { positive, negative } = buildPrompts(attributes, categoryTags, settings);
  const slotPlan = [];
  const numbers = [];
  for (const sl of analysis.slots) {
    const cfg = settings.slots?.[sl.nodeId] || {};
    const b = bySlot[sl.nodeId];
    const st = cfg.strength;
    if (b) {
      const file = b.files.length > 1 ? await makeContactSheet(b.files, path.join(store.DATA_DIR, 'sheets'), dryRun) : b.files[0];
      if (st) numbers.push({ nodeId: st.nodeId, input: st.input, value: st[b.strength] });
      slotPlan.push({ nodeId: sl.nodeId, label: cfg.label || sl.title, file, count: b.files.length, strength: b.strength, value: st ? st[b.strength] : null });
    } else {
      // Nothing for this slot: switch its strength input off and feed a blank image.
      if (!st) {
        throw Object.assign(
          new Error(
            `Reference slot "${cfg.label || sl.title}" has no images. Turn on a category that feeds it, or pick its strength input in Settings so it can be switched off.`
          ),
          { status: 400 }
        );
      }
      numbers.push({ nodeId: st.nodeId, input: st.input, value: 0 });
      slotPlan.push({ nodeId: sl.nodeId, label: cfg.label || sl.title, file: null, count: 0, strength: 'off', value: 0 });
    }
  }
  return { analysis, attributes, positive, negative, slotPlan, numbers, usedRefs, usedGoon };
}

let blankImage = null;
async function getBlankImage() {
  if (blankImage) return blankImage;
  const sharp = (await import('sharp')).default;
  blankImage = path.join(store.DATA_DIR, 'blank.png');
  await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 128, g: 128, b: 128 } } }).png().toFile(blankImage);
  return blankImage;
}

app.post('/api/prompt-preview', async (req, res) => {
  try {
    const settings = await store.getSettings();
    const { positive, negative, slotPlan } = await planGeneration(req.body, settings, true);
    res.json({ positive, negative, slots: slotPlan.map(({ file, ...rest }) => rest) });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

const SIZES = { portrait: { width: 832, height: 1216 }, square: { width: 1024, height: 1024 }, landscape: { width: 1216, height: 832 } };

app.post('/api/generate', async (req, res) => {
  try {
    const settings = await store.getSettings();
    const plan = await planGeneration(req.body, settings, false);
    if (req.body.base?.characterId && req.body.base.instruction) {
      plan.positive = joinTags([plan.positive, clean(req.body.base.instruction, 500)]);
    }
    const url = settings.comfyUrl;
    const n = Math.max(1, Math.min(4, Number(req.body.n) || 1));
    const size = SIZES[req.body.size] || null;

    // Upload references (once per request).
    const slotImages = {};
    for (const sp of plan.slotPlan) {
      const file = sp.file || (await getBlankImage());
      slotImages[sp.nodeId] = await comfy.uploadImage(url, file);
    }

    // More Like This: the stage image becomes the starting point.
    let img2img = null;
    let base = null;
    let stageGoon = false;
    if (req.body.base?.characterId) {
      const ch = db.characters.find((c) => c.id === req.body.base.characterId);
      if (!ch) throw Object.assign(new Error('The picture on stage no longer exists.'), { status: 400 });
      const denoise = Math.max(0.05, Math.min(1, Number(req.body.base.denoise) || settings.moreLikeDenoise || 0.55));
      img2img = { image: await comfy.uploadImage(url, path.join(store.CHARS_DIR, ch.file), `stage-${ch.id}.png`), denoise };
      base = { characterId: ch.id, denoise, tags: clean(req.body.base.instruction, 500) };
      stageGoon = ch.bigGoon;
    }

    // Queue every variant first so ComfyUI can run them back to back.
    const jobs = [];
    for (let i = 0; i < n; i++) {
      const seed = Math.floor(Math.random() * 2 ** 48);
      const wf = applyToWorkflow(settings.workflow, {
        positive: plan.positive,
        negative: plan.negative,
        seed,
        size: img2img ? null : size,
        slotImages,
        numbers: plan.numbers,
        img2img,
      });
      jobs.push({ seed, promptId: await comfy.queuePrompt(url, wf) });
    }

    const created = [];
    for (const job of jobs) {
      const images = await comfy.waitForImages(url, job.promptId);
      for (const im of images) {
        const buf = await comfy.downloadImage(url, im);
        const id = store.newId();
        const file = id + (path.extname(im.filename) || '.png');
        await fs.writeFile(path.join(store.CHARS_DIR, file), buf);
        const ch = {
          id,
          file,
          name: clean(plan.attributes.name, 80),
          createdAt: Date.now(),
          prompt: plan.positive,
          negative: plan.negative,
          attributes: plan.attributes,
          references: plan.usedRefs,
          slots: plan.slotPlan.map(({ file: _f, ...rest }) => rest),
          base,
          settings: { seed: job.seed, workflow: settings.workflowName, size: req.body.size || 'workflow' },
          favorite: false,
          bigGoon: plan.usedGoon || Boolean(stageGoon),
        };
        db.characters.push(ch);
        created.push(ch);
      }
    }
    await store.save();
    res.json(created);
  } catch (e) {
    console.error('[generate]', e.message);
    res.status(e.status && e.status < 500 ? 400 : 500).json({ error: e.message });
  }
});

// ---------- static ----------
app.use('/files/refs', express.static(store.REFS_DIR, { maxAge: '1d' }));
app.use('/files/characters', express.static(store.CHARS_DIR, { maxAge: '1d' }));

const DIST = path.join(__dirname, '..', 'dist');
if (existsSync(DIST)) {
  app.use(express.static(DIST));
  app.get(/^\/(?!api|files).*/, (_req, res) => res.sendFile(path.join(DIST, 'index.html')));
}

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(400).json({ error: err.message || 'Request failed.' });
});

app.listen(PORT, HOST, () => {
  const s = existsSync(DIST) ? '' : ' (API only; run `npm run dev` for the UI)';
  console.log(`Character Forge running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}${s}`);
  console.log(`Data folder: ${store.DATA_DIR}`);
});
